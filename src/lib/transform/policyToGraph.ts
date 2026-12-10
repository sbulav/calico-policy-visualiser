import { MarkerType, type Node, type Edge } from '@xyflow/react';
import type { ResolvedPolicy, Rule, EntityRule, PolicyDefault } from '../../types/calico';
import type { RuleCategory, RuleDetail, SourceRange, InferredState, InferredStatus, CategoryGroup, EffectiveDefault, PolicyNodeData, RuleNodeData, PolicyEdgeData } from '../../types/graph';
import type { RuleLineRanges } from '../parser/yamlLineMapper';
import { getRuleEntities, formatPorts, summarizeNets, type RuleDirection } from '../ruleDescription';
import { cidrContainsIp, coversAllPrivateRanges } from '../ipUtils';

// Determine the category of a rule based on its source/destination
function classifyRule(entity: EntityRule | undefined, policyNamespace?: string): RuleCategory {
  if (!entity) {
    // No source/destination specified = matches everything
    return 'outsideCluster';
  }

  // CIDRs (nets) are always network-level targets → outside cluster
  if (entity.nets && entity.nets.length > 0) {
    return 'outsideCluster';
  }

  // Services are K8s-native cluster resources → in cluster
  if (entity.services) {
    return 'inCluster';
  }

  // Cluster nodes selected by label → in cluster
  if (entity.nodeSelector) {
    return 'inCluster';
  }

  // Service accounts: if no explicit namespace indication, target same namespace
  if (entity.serviceAccounts) {
    // If there's a namespaceSelector, it crosses namespaces → in cluster
    if (entity.namespaceSelector) {
      return 'inCluster';
    }
    // Otherwise, targets the policy's own namespace → in namespace (for namespaced policies)
    if (policyNamespace) {
      return 'inNamespace';
    }
    return 'inCluster';
  }

  // Selector with a namespace selector = cross-namespace → in cluster
  if (entity.namespaceSelector) {
    return 'inCluster';
  }

  // Selector without namespace selector in a namespaced policy → in namespace
  if (entity.selector) {
    if (policyNamespace) {
      return 'inNamespace';
    }
    return 'inCluster';
  }

  return 'outsideCluster';
}

function describeRule(rule: Rule, direction: RuleDirection, sourceRange?: SourceRange): RuleDetail {
  const { entity, opposite } = getRuleEntities(rule, direction);
  const parts: string[] = [];

  parts.push(`${rule.action}`);

  if (rule.protocol) {
    parts.push(`${rule.protocol}`);
  }

  if (entity?.ports && entity.ports.length > 0) {
    parts.push(`port${entity.ports.length > 1 ? 's' : ''} ${formatPorts(entity.ports).join(', ')}`);
  }

  if (entity?.nets && entity.nets.length > 0) {
    parts.push(`to ${summarizeNets(entity.nets, 'CIDRs')}`);
  }

  if (entity?.domains && entity.domains.length > 0) {
    parts.push(`domains: ${entity.domains.join(', ')}`);
  }

  if (entity?.nodeSelector) {
    parts.push(`nodes: ${entity.nodeSelector}`);
  }

  if (entity?.selector) {
    parts.push(`selector: ${entity.selector}`);
  }

  if (entity?.namespaceSelector) {
    parts.push(`ns: ${entity.namespaceSelector}`);
  }

  if (entity?.services) {
    parts.push(`svc: ${entity.services.name}/${entity.services.namespace}`);
  }

  if (entity?.serviceAccounts) {
    if (entity.serviceAccounts.names && entity.serviceAccounts.names.length > 0) {
      parts.push(`sa: ${entity.serviceAccounts.names.join(', ')}`);
    }
    if (entity.serviceAccounts.selector) {
      parts.push(`sa selector: ${entity.serviceAccounts.selector}`);
    }
  }

  if (entity?.notNets && entity.notNets.length > 0) {
    parts.push(`NOT nets: ${entity.notNets.join(', ')}`);
  }

  if (entity?.notPorts && entity.notPorts.length > 0) {
    parts.push(`NOT ports: ${formatPorts(entity.notPorts).join(', ')}`);
  }

  // Include opposite-side info in description
  if (opposite?.ports && opposite.ports.length > 0) {
    const label = direction === 'ingress' ? 'dst' : 'src';
    parts.push(`${label} port${opposite.ports.length > 1 ? 's' : ''} ${formatPorts(opposite.ports).join(', ')}`);
  }
  if (opposite?.selector) {
    const label = direction === 'ingress' ? 'dst' : 'src';
    parts.push(`${label}: ${opposite.selector}`);
  }

  return {
    action: rule.action,
    protocol: rule.protocol ? String(rule.protocol) : undefined,
    ports: entity?.ports ? formatPorts(entity.ports) : undefined,
    nets: entity?.nets,
    notNets: entity?.notNets,
    selector: entity?.selector,
    notSelector: entity?.notSelector,
    namespaceSelector: entity?.namespaceSelector,
    notPorts: entity?.notPorts ? formatPorts(entity.notPorts) : undefined,
    services: entity?.services,
    serviceAccounts: entity?.serviceAccounts,
    domains: entity?.domains,
    nodeSelector: entity?.nodeSelector,
    description: parts.join(' '),
    // Opposite-side data
    dstPorts: direction === 'ingress' && opposite?.ports ? formatPorts(opposite.ports) : undefined,
    dstSelector: direction === 'ingress' ? opposite?.selector : undefined,
    dstNets: direction === 'ingress' ? opposite?.nets : undefined,
    srcPorts: direction === 'egress' && opposite?.ports ? formatPorts(opposite.ports) : undefined,
    srcSelector: direction === 'egress' ? opposite?.selector : undefined,
    srcNets: direction === 'egress' ? opposite?.nets : undefined,
    // YAML source line range
    sourceRange,
  };
}

// --- IP utilities imported from ../ipUtils ---

// Edge strokes reference the theme tokens in src/index.css, so edges recolour
// with the active theme. SVG `stroke` accepts CSS variables.
const EDGE_COLORS = {
  allow: 'var(--theme-edge-allow)',
  deny: 'var(--theme-edge-deny)',
  log: 'var(--theme-edge-log)',
  pass: 'var(--theme-edge-pass)',
  empty: 'var(--theme-line-strong)',
} as const;

// Well-known DNS-related IPs
const DNS_IPS = ['169.254.25.10'];

// Well-known DNS service account names
const DNS_SA_NAMES = ['coredns', 'nodelocaldns', 'node-local-dns'];

// Well-known DNS service names
const DNS_SVC_NAMES = ['kube-dns'];

// Check if a rule explicitly targets DNS
function ruleMatchesDns(rule: Rule, direction: RuleDirection): boolean {
  const { entity } = getRuleEntities(rule, direction);
  if (!entity) return false;

  // Service named kube-dns
  if (entity.services) {
    if (DNS_SVC_NAMES.includes(entity.services.name)) return true;
  }

  // Service account named coredns/nodelocaldns
  if (entity.serviceAccounts?.names) {
    if (entity.serviceAccounts.names.some(n => DNS_SA_NAMES.includes(n))) return true;
  }

  // IP 169.254.25.10 in nets
  if (entity.nets) {
    if (DNS_IPS.some(dnsIp => entity.nets!.some(cidr => cidrContainsIp(cidr, dnsIp)))) return true;
  }

  // Port 53 (UDP or TCP)
  if (entity.ports && (rule.protocol === undefined || DNS_PROTOCOLS.includes(rule.protocol))) {
    if (entity.ports.some(p => p === 53 || p === '53')) return true;
  }

  return false;
}

// DNS runs over UDP and TCP (by name or IANA number).
const DNS_PROTOCOLS: Array<Rule['protocol']> = ['TCP', 'UDP', 6, 17];

// Check if an entity selects every pod in every namespace and nothing narrower,
// e.g. a ClusterNetworkPolicy `namespaces: {}` peer (namespaceSelector all()).
function entityCoversAllPods(entity: EntityRule): boolean {
  if (entity.namespaceSelector !== 'all()') return false;
  if (entity.selector !== undefined && entity.selector !== 'all()') return false;
  if (entity.nets?.length || entity.notNets?.length) return false;
  if (entity.ports?.length || entity.notPorts?.length) return false;
  if (entity.notSelector || entity.services || entity.serviceAccounts) return false;
  if (entity.domains?.length || entity.nodeSelector) return false;
  return true;
}

// Check if an entity has any constraint that narrows matching traffic.
// Used to detect opposite-side restrictions (e.g. destination nets/ports/selector
// on an ingress rule) that prevent a rule from being a true catch-all.
function entityHasConstraints(entity: EntityRule | undefined): boolean {
  if (!entity) return false;
  if (entity.nets && entity.nets.length > 0) return true;
  if (entity.ports && entity.ports.length > 0) return true;
  if (entity.selector) return true;
  if (entity.namespaceSelector) return true;
  if (entity.services) return true;
  if (entity.serviceAccounts) return true;
  if (entity.notNets && entity.notNets.length > 0) return true;
  if (entity.notPorts && entity.notPorts.length > 0) return true;
  if (entity.notSelector) return true;
  return false;
}

// Check if a rule broadly allows/denies all cluster traffic.
// A rule that restricts by protocol or has any opposite-side constraint (e.g.
// destination nets/ports/selector on an ingress rule) does not broadly cover
// the cluster — it only matches a specific traffic class.
function ruleCoversBroadCluster(rule: Rule, direction: RuleDirection): boolean {
  // Protocol restriction narrows the traffic class
  if (rule.protocol) return false;

  const { entity, opposite } = getRuleEntities(rule, direction);

  // Any opposite-side constraint narrows which traffic matches
  if (entityHasConstraints(opposite)) return false;

  // No entity = matches everything
  if (!entity) return true;

  // Nets that cover all private ranges
  if (entity.nets && coversAllPrivateRanges(entity.nets)) return true;

  // Every pod in every namespace
  if (entityCoversAllPods(entity)) return true;

  return false;
}

// Check if a rule is a true catch-all (matches all traffic regardless of port/protocol).
// A rule is unrestricted only when:
//  - The same-side entity (source for ingress, destination for egress) is absent or 0.0.0.0/0
//  - No protocol restriction
//  - No opposite-side constraints (nets, ports, selectors, etc.)
function ruleIsUnrestricted(rule: Rule, direction: RuleDirection): boolean {
  // Protocol restriction narrows the traffic class — not a catch-all
  if (rule.protocol) return false;

  const { entity, opposite } = getRuleEntities(rule, direction);

  // Any opposite-side constraint narrows which traffic matches (e.g. dst nets/ports
  // on ingress, src nets/ports on egress). A rule with such constraints is not a catch-all.
  if (entityHasConstraints(opposite)) return false;

  if (!entity) return true;
  if (entity.nets && entity.nets.length === 1 && entity.nets[0] === '0.0.0.0/0' && !entity.ports) return true;
  return false;
}

/**
 * Compute the effective default action for a direction by walking rules in order.
 *
 * Calico evaluates rules top-to-bottom. If a catch-all (unrestricted) Allow or Deny
 * rule exists, it determines what happens to traffic that isn't matched by any
 * earlier, more-specific rule. This "effective default" supersedes the Calico
 * implicit deny because no traffic can ever reach the implicit default.
 *
 * However, if a restricted Deny rule appears *before* a catch-all Allow, the policy
 * is selectively blocking traffic (e.g. deny all LAN, then allow internet). In this
 * case the effective default is reported as 'deny' because some traffic classes are
 * explicitly denied even though a catch-all Allow exists.
 *
 * Log/Pass rules are transparent — they don't resolve the verdict and are skipped.
 */
export function computeEffectiveDefault(
  rules: Rule[],
  direction: RuleDirection,
  baseDefault: PolicyDefault,
): EffectiveDefault {
  let seenRestrictedDeny = false;

  // Walk rules in Calico evaluation order
  for (const rule of rules) {
    if (!ruleIsUnrestricted(rule, direction)) {
      // Track restricted Deny rules (e.g. deny 10.0.0.0/8)
      if (rule.action === 'Deny') seenRestrictedDeny = true;
      continue;
    }

    // Where unmatched traffic already falls through (ClusterNetworkPolicy), a
    // catch-all Pass hands everything left to the next tier: later rules never apply.
    if (rule.action === 'Pass' && baseDefault === 'pass') return 'pass';

    // Log and Pass are transparent — don't resolve
    if (rule.action === 'Log' || rule.action === 'Pass') continue;

    // A catch-all Allow after a restricted Deny means the policy selectively
    // blocks traffic — report as 'deny' rather than 'allow'.
    if (rule.action === 'Allow') return seenRestrictedDeny ? 'deny' : 'allow';
    if (rule.action === 'Deny') return 'deny';
  }

  // No catch-all found — fall back to the policy's own default
  // ('none' is treated as the implicit deny).
  return baseDefault === 'none' ? 'deny' : baseDefault;
}

/**
 * Check whether a restricted Deny rule appears before a catch-all Allow rule.
 *
 * This is used by the explainer to produce a more informative message when the
 * effective default is 'deny' because of intermediate deny rules rather than the
 * Calico implicit default or a catch-all Deny.
 */
export function hasDenyBeforeCatchAll(
  rules: Rule[],
  direction: RuleDirection,
): boolean {
  let seenRestrictedDeny = false;

  for (const rule of rules) {
    if (!ruleIsUnrestricted(rule, direction)) {
      if (rule.action === 'Deny') seenRestrictedDeny = true;
      continue;
    }
    if (rule.action === 'Log' || rule.action === 'Pass') continue;
    if (rule.action === 'Allow') return seenRestrictedDeny;
    // Unrestricted Deny — no catch-all Allow follows, so irrelevant
    return false;
  }

  return false;
}

/**
 * Infer DNS and cluster-wide access status by walking rules in order.
 * Returns inferred statuses for the "In Cluster" category block.
 */
export function inferClusterStatuses(
  rules: Rule[],
  direction: RuleDirection,
  baseDefault: PolicyDefault = 'deny',
): InferredStatus[] {
  const statuses: InferredStatus[] = [];
  const loggedSuffix = ' (traffic is also logged)';
  // Where the policy has no implicit deny (ClusterNetworkPolicy), traffic that
  // no rule decides is handed to later policies and tiers.
  const fallsThrough = baseDefault === 'pass';
  const unresolvedReason = fallsThrough
    ? 'No matching rule; left to later policies and tiers'
    : 'No matching rule found; depends on policy default';
  const passedDnsReason = 'Pass rule leaves DNS to later policies and tiers';

  // --- DNS inference ---
  let dnsResolved = false;
  let dnsState: InferredState = 'denied';
  let dnsReason = '';
  let dnsLogged = false;

  for (const rule of rules) {
    if (dnsResolved) break;

    // Check if this rule explicitly targets DNS
    if (ruleMatchesDns(rule, direction)) {
      // Log rules are transparent — they log but don't decide allow/deny
      if (rule.action === 'Log') {
        dnsLogged = true;
        continue;
      }
      if (rule.action === 'Allow') {
        dnsResolved = true;
        dnsState = 'allowed';
        dnsReason = 'Explicit allow rule matches DNS';
      } else if (rule.action === 'Deny') {
        dnsResolved = true;
        dnsState = 'denied';
        dnsReason = 'Explicit deny rule matches DNS';
      } else if (rule.action === 'Pass' && fallsThrough) {
        dnsResolved = true;
        dnsState = 'passed';
        dnsReason = passedDnsReason;
      }
      continue;
    }

    // Check if this rule broadly covers cluster (and thus DNS)
    if (ruleCoversBroadCluster(rule, direction)) {
      if (rule.action === 'Log') {
        dnsLogged = true;
        continue;
      }
      if (rule.action === 'Deny') {
        const { entity } = getRuleEntities(rule, direction);
        dnsResolved = true;
        dnsState = 'denied';
        dnsReason = entity && entityCoversAllPods(entity)
          ? 'Denied by a rule covering every pod in the cluster'
          : 'Denied by broad private-range deny rule';
      } else if (rule.action === 'Allow' && ruleIsUnrestricted(rule, direction)) {
        dnsResolved = true;
        dnsState = 'allowed';
        dnsReason = 'Allowed by unrestricted allow rule';
      } else if (rule.action === 'Pass' && fallsThrough) {
        dnsResolved = true;
        dnsState = 'passed';
        dnsReason = passedDnsReason;
      }
    }
  }

  if (!dnsResolved) {
    if (fallsThrough) dnsState = 'passed';
    dnsReason = unresolvedReason;
  }
  if (dnsLogged) {
    dnsReason += loggedSuffix;
  }

  statuses.push({
    label: 'Kubernetes DNS',
    state: dnsState,
    reason: dnsReason,
  });

  // --- Cluster-wide inference ---
  let clusterResolved = false;
  let clusterState: InferredState = 'denied';
  let clusterReason = '';
  let clusterLogged = false;

  for (const rule of rules) {
    if (clusterResolved) break;

    if (ruleCoversBroadCluster(rule, direction)) {
      if (rule.action === 'Log') {
        clusterLogged = true;
        continue;
      }
      if (rule.action === 'Allow') {
        clusterResolved = true;
        clusterState = 'allowed';
        clusterReason = 'Broad allow covers all cluster traffic';
      } else if (rule.action === 'Deny') {
        clusterResolved = true;
        clusterState = 'denied';
        clusterReason = 'Broad deny blocks all cluster traffic';
      } else if (rule.action === 'Pass' && fallsThrough) {
        clusterResolved = true;
        clusterState = 'passed';
        clusterReason = 'Pass rule leaves cluster traffic to later policies and tiers';
      }
    }

    if (!clusterResolved && ruleIsUnrestricted(rule, direction)) {
      if (rule.action === 'Log') {
        clusterLogged = true;
        continue;
      }
      if (rule.action === 'Allow') {
        clusterResolved = true;
        clusterState = 'allowed';
        clusterReason = 'Unrestricted allow rule covers everything';
      } else if (rule.action === 'Deny') {
        clusterResolved = true;
        clusterState = 'denied';
        clusterReason = 'Unrestricted deny rule blocks everything';
      }
    }
  }

  if (!clusterResolved) {
    if (fallsThrough) clusterState = 'passed';
    clusterReason = unresolvedReason;
  }
  if (clusterLogged) {
    clusterReason += loggedSuffix;
  }

  statuses.push({
    label: 'Everything in the cluster',
    state: clusterState,
    reason: clusterReason,
  });

  return statuses;
}

/**
 * Check if a rule effectively targets "any pod" in the namespace.
 *
 * Returns:
 *  - 'direct'    – rule explicitly selects all pods in-namespace (selector all(),
 *                  empty selector, unrestricted serviceAccount, etc.)
 *  - 'implicit'  – rule covers namespace pods indirectly via broad CIDRs
 *                  (e.g. 10.0.0.0/8). The CIDRs *may* include pod IPs but
 *                  that is network-topology dependent, so we flag it as uncertain.
 *  - false       – rule does not match "any pod"
 */
function ruleMatchesAnyNamespacePod(
  rule: Rule,
  direction: RuleDirection,
  policyNamespace: string,
): 'direct' | 'implicit' | false {
  const { entity } = getRuleEntities(rule, direction);

  // No entity at all → matches everything, including every pod in namespace
  if (!entity) return 'direct';

  const category = classifyRule(entity, policyNamespace);

  // If the rule is classified as inNamespace, check whether it narrows the target
  if (category === 'inNamespace') {
    // selector: all() means all endpoints
    if (entity.selector === 'all()') return 'direct';

    // serviceAccounts with no specific names and no selector → default SA, most pods use it
    if (entity.serviceAccounts) {
      const hasSpecificNames = entity.serviceAccounts.names && entity.serviceAccounts.names.length > 0;
      const hasSelector = !!entity.serviceAccounts.selector;
      if (!hasSpecificNames && !hasSelector) return 'direct';
    }

    // No selector, no serviceAccounts, no services, no nets → unrestricted within namespace
    if (!entity.selector && !entity.serviceAccounts && !entity.services && !entity.nets) {
      return 'direct';
    }

    // Has a specific selector or specific SA names → targets specific pods, not "any"
    return false;
  }

  // Cross-category: broad CIDRs covering all private ranges implicitly cover namespace pods
  if (entity.nets && coversAllPrivateRanges(entity.nets)) {
    return 'implicit';
  }

  // Unrestricted rule (0.0.0.0/0 no ports/protocol) covers everything including namespace pods
  if (ruleIsUnrestricted(rule, direction)) {
    return 'implicit';
  }

  return false;
}

/**
 * Infer "Any pod" access status for the "In Namespace" block.
 * Walks rules in order (first match wins).
 * Only applicable for namespaced policies; returns empty array for global policies.
 */
export function inferNamespaceStatuses(
  rules: Rule[],
  direction: RuleDirection,
  policyNamespace?: string,
): InferredStatus[] {
  // Not meaningful for cluster-scoped policies
  if (!policyNamespace) return [];

  const statuses: InferredStatus[] = [];
  const loggedSuffix = ' (traffic is also logged)';

  let resolved = false;
  let state: InferredState = 'denied';
  let reason = '';
  let logged = false;

  for (const rule of rules) {
    if (resolved) break;

    const match = ruleMatchesAnyNamespacePod(rule, direction, policyNamespace);
    if (!match) continue;

    // Log rules are transparent — they log but don't decide allow/deny
    if (rule.action === 'Log') {
      logged = true;
      continue;
    }

    if (match === 'direct') {
      if (rule.action === 'Allow') {
        resolved = true;
        state = 'allowed';
        reason = 'Explicit allow rule targets all pods in namespace';
      } else if (rule.action === 'Deny') {
        resolved = true;
        state = 'denied';
        reason = 'Explicit deny rule targets all pods in namespace';
      }
    } else if (match === 'implicit') {
      if (rule.action === 'Allow') {
        resolved = true;
        state = 'uncertain';
        reason = 'Broad CIDR allow may cover pod IPs (network-topology dependent)';
      } else if (rule.action === 'Deny') {
        resolved = true;
        state = 'uncertain';
        reason = 'Broad CIDR deny may block pod IPs (network-topology dependent)';
      }
    }
  }

  if (!resolved) {
    reason = 'No matching rule found; depends on policy default';
  }
  if (logged) {
    reason += loggedSuffix;
  }

  statuses.push({
    label: 'Any pod',
    state,
    reason,
  });

  return statuses;
}

function getCategoryLabel(category: RuleCategory): string {
  switch (category) {
    case 'outsideCluster': return 'Outside Cluster';
    case 'inNamespace': return 'In Namespace';
    case 'inCluster': return 'In Cluster';
  }
}

interface DirectionGroup {
  rules: RuleDetail[];
  hasAllow: boolean;
  hasDeny: boolean;
  hasLog: boolean;
  hasPass: boolean;
}

type DirectionGroups = Map<RuleCategory, DirectionGroup>;

// Group a direction's rules by category, tracking which actions appear in each group.
function groupRulesByCategory(
  rules: Rule[],
  direction: RuleDirection,
  ranges: RuleLineRanges['ingress'],
  policyNamespace?: string,
): DirectionGroups {
  const groups: DirectionGroups = new Map();

  for (let ruleIdx = 0; ruleIdx < rules.length; ruleIdx++) {
    const rule = rules[ruleIdx];
    const { entity } = getRuleEntities(rule, direction);
    const category = classifyRule(entity, policyNamespace);
    const range = ruleIdx < ranges.length ? ranges[ruleIdx] : undefined;
    const detail = describeRule(rule, direction, range);

    if (!groups.has(category)) {
      groups.set(category, { rules: [], hasAllow: false, hasDeny: false, hasLog: false, hasPass: false });
    }
    const group = groups.get(category)!;
    group.rules.push(detail);
    if (rule.action === 'Allow') group.hasAllow = true;
    if (rule.action === 'Deny') group.hasDeny = true;
    if (rule.action === 'Log') group.hasLog = true;
    if (rule.action === 'Pass') group.hasPass = true;
  }

  return groups;
}

export interface GraphOptions {
  /** The user prefers reduced motion (`prefers-reduced-motion: reduce`): no edge dash animation. */
  reducedMotion?: boolean;
}

export function policyToGraph(
  policy: ResolvedPolicy,
  ruleLineRanges?: RuleLineRanges | null,
  { reducedMotion = false }: GraphOptions = {},
): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = [];
  const edges: Edge[] = [];

  // Central policy node
  const effectiveIngress = computeEffectiveDefault(policy.ingressRules, 'ingress', policy.ingressDefault);
  const effectiveEgress = computeEffectiveDefault(policy.egressRules, 'egress', policy.egressDefault);

  const policyNodeData: PolicyNodeData = {
    policySource: policy.policySource,
    name: policy.name,
    namespace: policy.namespace,
    kind: policy.kind,
    selector: policy.selector,
    tier: policy.tier,
    order: policy.order,
    namespaceSelector: policy.namespaceSelector,
    serviceAccountSelector: policy.serviceAccountSelector,
    ingressDefault: policy.ingressDefault,
    egressDefault: policy.egressDefault,
    effectiveIngressDefault: effectiveIngress,
    effectiveEgressDefault: effectiveEgress,
    // Policy-level flags from spec
    applyOnForward: policy.policySource === 'calico' ? policy.raw.spec.applyOnForward || undefined : undefined,
    preDNAT: policy.policySource === 'calico' ? policy.raw.spec.preDNAT || undefined : undefined,
    doNotTrack: policy.policySource === 'calico' ? policy.raw.spec.doNotTrack || undefined : undefined,
  };

  nodes.push({
    id: 'policy-center',
    type: 'policyNode',
    position: { x: 500, y: 200 },
    data: policyNodeData,
    draggable: true,
  });

  // Group rules by category for each direction
  const ingressGroups = groupRulesByCategory(policy.ingressRules, 'ingress', ruleLineRanges?.ingress ?? [], policy.namespace);
  const egressGroups = groupRulesByCategory(policy.egressRules, 'egress', ruleLineRanges?.egress ?? [], policy.namespace);

  // Helper: create nodes and edges for a direction, always showing all 3 categories
  const categoryOrder: RuleCategory[] = ['outsideCluster', 'inNamespace', 'inCluster'];
  const SPACING = 220;

  function createDirectionNodes(
    direction: RuleDirection,
    groups: DirectionGroups,
    xPos: number,
    allRules: Rule[],
    policyNamespace?: string,
    isManaged?: boolean,
  ) {
    const managed = isManaged !== false;

    // Compute inferred statuses only for managed directions (unmanaged has no rules to infer from)
    const baseDefault = direction === 'ingress' ? policy.ingressDefault : policy.egressDefault;
    const clusterInferred = managed ? inferClusterStatuses(allRules, direction, baseDefault) : undefined;
    const namespaceInferred = managed ? inferNamespaceStatuses(allRules, direction, policyNamespace) : undefined;

    let y = 50;

    for (const category of categoryOrder) {
      const group = groups.get(category);
      const isEmpty = !group || group.rules.length === 0;
      const nodeId = `${direction}-${category}`;

      const inferredForCategory = managed
        ? (category === 'inCluster'
            ? clusterInferred
            : category === 'inNamespace' && namespaceInferred && namespaceInferred.length > 0
              ? namespaceInferred
              : undefined)
        : undefined;

      const groupData: CategoryGroup = {
        category,
        label: getCategoryLabel(category),
        rules: group?.rules ?? [],
        hasAllow: group?.hasAllow ?? false,
        hasDeny: group?.hasDeny ?? false,
        hasLog: group?.hasLog ?? false,
        hasPass: group?.hasPass ?? false,
        inferredStatuses: inferredForCategory,
      };

      const ruleNodeData: RuleNodeData = {
        category,
        label: getCategoryLabel(category),
        direction,
        groups: groupData,
        unmanaged: !managed || undefined,
        unmanagedPassesOn: (!managed && baseDefault === 'pass') || undefined,
      };

      nodes.push({
        id: nodeId,
        type: 'ruleNode',
        position: { x: xPos, y },
        data: ruleNodeData,
        draggable: true,
      });

      // Determine edge appearance for this category:
      //  - Unmanaged direction: green solid edge (traffic is allowed through),
      //    or blue when the policy passes it on (a ClusterNetworkPolicy
      //    direction without rules leaves the decision to later policies)
      //  - Managed but empty category: dimmed dashed edge
      //  - Active category: color reflects the actual verdict. Log rules are
      //    transparent (don't allow/deny):
      //      Allow only / Allow+Log → green    Deny only / Deny+Log → red
      //      Allow+Deny / All three → amber    Log only → amber (diagnostic, no verdict)
      //    Pass with no Allow/Deny → blue (the decision is deferred to later policies)
      let edgeColor: string;
      let edgeStyle: Edge['style'];
      let edgeAnimated: boolean;
      let edgeData: PolicyEdgeData;

      if (!managed) {
        const passesOn = baseDefault === 'pass';
        edgeColor = passesOn ? EDGE_COLORS.pass : EDGE_COLORS.allow;
        edgeStyle = { stroke: edgeColor, strokeWidth: 2 };
        edgeAnimated = true;
        edgeData = { action: passesOn ? 'Pass' : 'Allow', rules: [], category };
      } else if (isEmpty) {
        edgeColor = EDGE_COLORS.empty;
        edgeStyle = { stroke: edgeColor, strokeWidth: 1, strokeDasharray: '6 4', opacity: 0.4 };
        edgeAnimated = false;
        edgeData = { action: 'Allow', rules: [], category };
      } else {
        const { hasAllow, hasDeny, hasLog, hasPass, rules } = group!;
        const passOnly = hasPass && !hasAllow && !hasDeny;
        const logOnly = hasLog && !hasAllow && !hasDeny && !hasPass;

        edgeColor = passOnly
          ? EDGE_COLORS.pass // decision deferred to later policies
          : logOnly
            ? EDGE_COLORS.log // log-only: no traffic decision
            : hasDeny && hasAllow
              ? EDGE_COLORS.log // mixed allow+deny
              : hasDeny
                ? EDGE_COLORS.deny
                : EDGE_COLORS.allow;
        edgeStyle = { stroke: edgeColor, strokeWidth: 2 };
        edgeAnimated = true;
        edgeData = { action: passOnly ? 'Pass' : logOnly ? 'Log' : hasDeny ? 'Deny' : 'Allow', rules, category };
      }

      const edgeBase = {
        id: `edge-${nodeId}`,
        type: 'policyEdge',
        data: edgeData,
        style: edgeStyle,
        animated: edgeAnimated && !reducedMotion,
        markerEnd: { type: MarkerType.ArrowClosed, color: edgeColor, width: 16, height: 16 },
      };

      // Ingress edges flow into the policy node; egress edges flow out of it.
      edges.push(direction === 'ingress'
        ? { ...edgeBase, source: nodeId, target: 'policy-center', sourceHandle: 'right', targetHandle: 'left' }
        : { ...edgeBase, source: 'policy-center', target: nodeId, sourceHandle: 'right', targetHandle: 'left' });

      y += SPACING;
    }
  }

  // Create ingress nodes (left side) — always shown
  const ingressManaged = policy.types.includes('Ingress');
  createDirectionNodes('ingress', ingressGroups, 0, policy.ingressRules, policy.namespace, ingressManaged);

  // Create egress nodes (right side) — always shown
  const egressManaged = policy.types.includes('Egress');
  createDirectionNodes('egress', egressGroups, 1000, policy.egressRules, policy.namespace, egressManaged);

  // Vertically center the policy node between all rule nodes
  const allYPositions = nodes.filter(n => n.id !== 'policy-center').map(n => n.position.y);
  if (allYPositions.length > 0) {
    const minY = Math.min(...allYPositions);
    const maxY = Math.max(...allYPositions);
    const centerY = (minY + maxY) / 2;
    const policyNode = nodes.find(n => n.id === 'policy-center');
    if (policyNode) {
      policyNode.position.y = centerY;
    }
  }

  return { nodes, edges };
}
