import type { PolicyDefault, PolicySource, ResolvedPolicy, Rule } from '../../types/calico';
import { inferClusterStatuses, inferNamespaceStatuses, computeEffectiveDefault, hasDenyBeforeCatchAll } from '../transform/policyToGraph';
import { getRuleEntities, summarizeNets, formatPortWithWellKnown, type RuleDirection } from '../ruleDescription';
import { formatPort } from '../formatPort';

const SOURCE_LABELS: Record<PolicySource, string> = {
  calico: 'Calico projectcalico.org/v3',
  kubernetes: 'Kubernetes networking.k8s.io/v1',
  clusterNetworkPolicy: 'Kubernetes policy.networking.k8s.io/v1alpha2',
};

// Where each ClusterNetworkPolicy tier sits relative to NetworkPolicy, and the
// Calico tier it is implemented in.
const CLUSTER_POLICY_TIER_NOTES: Record<string, string | undefined> = {
  Admin: 'evaluated before NetworkPolicy; Calico tier kube-admin',
  Baseline: 'evaluated after NetworkPolicy; Calico tier kube-baseline',
};

function describeProtocol(protocol?: string | number): string {
  if (!protocol) return 'any protocol';
  return String(protocol);
}

function describeRule(rule: Rule, direction: RuleDirection): string {
  const { entity, opposite } = getRuleEntities(rule, direction);
  const parts: string[] = [];

  // Action
  const actionEmoji = rule.action === 'Allow' ? '+' : rule.action === 'Deny' ? 'x' : rule.action === 'Log' ? '!' : '~';
  parts.push(`[${actionEmoji}] ${rule.action}`);

  // Direction context
  parts.push(direction === 'ingress' ? 'incoming' : 'outgoing');

  // Protocol
  if (rule.protocol) {
    parts.push(`${describeProtocol(rule.protocol)} traffic`);
  } else {
    parts.push('traffic');
  }

  // Ports
  if (entity?.ports && entity.ports.length > 0) {
    const portDescs = entity.ports.map(formatPortWithWellKnown);
    parts.push(`on port${entity.ports.length > 1 ? 's' : ''} ${portDescs.join(', ')}`);
  }

  // Source/Destination
  if (entity?.nets && entity.nets.length > 0) {
    const dir = direction === 'ingress' ? 'from' : 'to';
    parts.push(`${dir} ${summarizeNets(entity.nets, 'CIDR ranges')}`);
  }

  if (entity?.domains && entity.domains.length > 0) {
    const dir = direction === 'ingress' ? 'from' : 'to';
    parts.push(`${dir} domains: ${entity.domains.join(', ')}`);
  }

  if (entity?.nodeSelector) {
    const dir = direction === 'ingress' ? 'from' : 'to';
    parts.push(`${dir} nodes matching: ${entity.nodeSelector}`);
  }

  if (entity?.selector) {
    const dir = direction === 'ingress' ? 'from' : 'to';
    parts.push(`${dir} pods matching: ${entity.selector}`);
  }

  // A namespace selector on its own selects every pod in those namespaces.
  const namespacesOnly = !!entity?.namespaceSelector && !entity.selector && !entity.serviceAccounts;
  if (namespacesOnly) {
    const dir = direction === 'ingress' ? 'from' : 'to';
    parts.push(`${dir} all pods in namespaces matching: ${entity.namespaceSelector}`);
  } else if (entity?.namespaceSelector) {
    parts.push(`in namespaces matching: ${entity.namespaceSelector}`);
  }

  if (entity?.services) {
    const dir = direction === 'ingress' ? 'from' : 'to';
    parts.push(`${dir} service: ${entity.services.namespace}/${entity.services.name}`);
  }

  if (entity?.serviceAccounts) {
    const dir = direction === 'ingress' ? 'from' : 'to';
    if (entity.serviceAccounts.names && entity.serviceAccounts.names.length > 0) {
      parts.push(`${dir} service account${entity.serviceAccounts.names.length > 1 ? 's' : ''}: ${entity.serviceAccounts.names.join(', ')}`);
    } else if (entity.serviceAccounts.selector) {
      parts.push(`${dir} service accounts matching: ${entity.serviceAccounts.selector}`);
    }
  }

  // Negative matches
  if (entity?.notNets && entity.notNets.length > 0) {
    parts.push(`(excluding ${entity.notNets.join(', ')})`);
  }

  if (entity?.notPorts && entity.notPorts.length > 0) {
    parts.push(`(excluding ports ${entity.notPorts.map(formatPort).join(', ')})`);
  }

  if (entity?.notSelector) {
    parts.push(`(excluding pods matching: ${entity.notSelector})`);
  }

  // If no source/dest specified at all
  if (!entity || (!entity.nets && !entity.selector && !entity.services && !entity.serviceAccounts && !entity.domains && !entity.nodeSelector && !namespacesOnly)) {
    const dir = direction === 'ingress' ? 'from any source' : 'to any destination';
    parts.push(dir);
  }

  // Opposite-side match criteria (destination for ingress, source for egress)
  if (opposite) {
    const oppDir = direction === 'ingress' ? 'destined for' : 'originating from';
    if (opposite.nets && opposite.nets.length > 0) {
      parts.push(`${oppDir} ${summarizeNets(opposite.nets, 'CIDR ranges')}`);
    }
    if (opposite.selector) {
      parts.push(`${oppDir} pods matching: ${opposite.selector}`);
    }
    if (opposite.ports && opposite.ports.length > 0) {
      const portDescs = opposite.ports.map(formatPortWithWellKnown);
      const label = direction === 'ingress' ? 'dst' : 'src';
      parts.push(`(${label} port${opposite.ports.length > 1 ? 's' : ''} ${portDescs.join(', ')})`);
    }
  }

  return parts.join(' ');
}

// What happens to traffic in a managed direction that no rule decides.
function describeDefault(rules: Rule[], direction: RuleDirection, baseDefault: PolicyDefault): string {
  const label = direction === 'ingress' ? 'Ingress' : 'Egress';
  const effective = computeEffectiveDefault(rules, direction, baseDefault);

  if (effective === 'pass') {
    return `${label} default: PASS (${direction} traffic not matched by a rule is left to later policies and tiers)`;
  }
  if (effective === 'allow' && baseDefault === 'deny') {
    return `${label} effective default: ALLOW (catch-all allow rule overrides the implicit deny)`;
  }
  if (effective === 'deny' && hasDenyBeforeCatchAll(rules, direction)) {
    return `${label} default: DENY (deny rules restrict traffic before the catch-all allow)`;
  }
  if (baseDefault === 'pass') {
    // No implicit deny to fall back on: only a catch-all rule gets here.
    const verdict = effective === 'allow' ? 'ALLOW' : 'DENY';
    return `${label} effective default: ${verdict} (catch-all ${effective} rule decides all remaining ${direction} traffic)`;
  }
  return `${label} default: DENY (all ${direction} traffic not matched by a rule is denied)`;
}

// What happens to traffic in a direction the policy has no rules for.
// A Calico or Kubernetes policy does not select that traffic at all; a
// ClusterNetworkPolicy (pass default) makes no decision and leaves it to
// later policies and tiers.
function describeUnmanaged(direction: RuleDirection, baseDefault: PolicyDefault): { defaultText: string; section: ExplanationSection } {
  const label = direction === 'ingress' ? 'Ingress' : 'Egress';
  if (baseDefault === 'pass') {
    return {
      defaultText: `${label}: No rules — this policy leaves all ${direction} traffic to later policies and tiers`,
      section: {
        title: `${label} (no rules)`,
        items: [`[~] No decision — this policy leaves all ${direction} traffic to later policies and tiers`],
        type: direction,
      },
    };
  }
  return {
    defaultText: `${label}: Not managed by this policy`,
    section: {
      title: `${label} (not managed)`,
      items: [`[+] All traffic allowed — this policy does not restrict ${direction}`],
      type: direction,
    },
  };
}

type InferredStatus = ReturnType<typeof inferClusterStatuses>[number];

const INFERRED_STATE_TEXT: Record<InferredStatus['state'], { icon: string; label: string }> = {
  allowed: { icon: '[+]', label: 'Allowed' },
  denied: { icon: '[x]', label: 'Denied' },
  uncertain: { icon: '[?]', label: 'Likely' },
  passed: { icon: '[~]', label: 'Passed' },
};

function describeInferredStatus(status: InferredStatus): string {
  const { icon, label } = INFERRED_STATE_TEXT[status.state];
  return `${icon} ${status.label}: ${label} — ${status.reason}`;
}

export interface ExplanationSection {
  title: string;
  items: string[];
  type: 'info' | 'ingress' | 'egress' | 'warning';
}

export function explainPolicy(policy: ResolvedPolicy): ExplanationSection[] {
  const sections: ExplanationSection[] = [];

  // Policy overview
  const overviewItems: string[] = [];
  overviewItems.push(`Kind: ${policy.kind}`);
  overviewItems.push(`Name: ${policy.name}`);
  if (policy.namespace) {
    overviewItems.push(`Namespace: ${policy.namespace}`);
  }
  overviewItems.push(`Source: ${SOURCE_LABELS[policy.policySource]}`);
  if (policy.policySource === 'calico') {
    overviewItems.push(`Tier: ${policy.tier}`);
  }
  if (policy.policySource === 'clusterNetworkPolicy') {
    const tierNote = CLUSTER_POLICY_TIER_NOTES[policy.tier];
    overviewItems.push(tierNote ? `Tier: ${policy.tier} (${tierNote})` : `Tier: ${policy.tier}`);
    if (policy.order !== undefined) {
      overviewItems.push(`Priority: ${policy.order} (lower values are evaluated first within the tier)`);
    }
  }
  if (policy.policySource === 'calico' && policy.order !== undefined) {
    overviewItems.push(`Order: ${policy.order} (${policy.order < 100 ? 'high priority' : policy.order > 5000 ? 'low priority' : 'medium priority'})`);
  }
  overviewItems.push(`Applies to: ${policy.selector}`);
  if (policy.namespaceSelector) {
    overviewItems.push(`Namespace selector: ${policy.namespaceSelector}`);
  }
  overviewItems.push(`Policy types: ${policy.types.join(', ')}`);

  sections.push({
    title: 'Policy Overview',
    items: overviewItems,
    type: 'info',
  });

  // Policy-level flags (preDNAT, applyOnForward, doNotTrack) — Calico only
  if (policy.policySource === 'calico') {
    const spec = policy.raw.spec;
    const hasFlags = spec.preDNAT || spec.applyOnForward || spec.doNotTrack;
    if (hasFlags) {
    const flagItems: string[] = [];
    if (spec.preDNAT) {
      flagItems.push(
        'preDNAT: ENABLED -- Rules are applied before DNAT (destination NAT). ' +
        'This means the policy sees the original destination IP before kube-proxy rewrites it to a pod IP. ' +
        'Required when you want to control access to Kubernetes Service ClusterIPs or NodePorts at the host level.',
      );
    }
    if (spec.applyOnForward) {
      flagItems.push(
        'applyOnForward: ENABLED -- Rules are applied to forwarded traffic (traffic that arrives on the host ' +
        'and is forwarded to a local pod or another host). Without this flag, host endpoint policies only affect ' +
        'traffic that is destined for or originates from the host itself. Required together with preDNAT for ' +
        'controlling access to services via ClusterIPs/NodePorts.',
      );
    }
    if (spec.doNotTrack) {
      flagItems.push(
        'doNotTrack: ENABLED -- Rules are applied before Linux conntrack. Traffic matching these rules is not ' +
        'tracked by conntrack, which improves performance for high-throughput, stateless traffic (e.g., memcached, ' +
        'load balancers). Both request and response traffic must be explicitly allowed since there is no connection tracking.',
      );
    }
    if (spec.preDNAT && spec.applyOnForward) {
      flagItems.push('---');
      flagItems.push(
        'Combined effect: This policy acts as a host-level firewall that controls access to ClusterIPs and ' +
        'NodePorts before NAT translation occurs. It applies to traffic arriving on the host and being forwarded ' +
        'to backend pods. This is the standard pattern for restricting external access to specific Kubernetes services.',
      );
    }
    sections.push({
      title: 'Policy Flags',
      items: flagItems,
      type: 'warning',
    });
    } // end if (hasFlags)
  } // end if (policy.policySource === 'calico')

  // Defaults — show implicit deny behavior for managed directions.
  const unmanagedIngress = describeUnmanaged('ingress', policy.ingressDefault);
  const unmanagedEgress = describeUnmanaged('egress', policy.egressDefault);
  const defaultItems: string[] = [
    policy.types.includes('Ingress')
      ? describeDefault(policy.ingressRules, 'ingress', policy.ingressDefault)
      : unmanagedIngress.defaultText,
    policy.types.includes('Egress')
      ? describeDefault(policy.egressRules, 'egress', policy.egressDefault)
      : unmanagedEgress.defaultText,
  ];
  sections.push({
    title: 'Default Behavior',
    items: defaultItems,
    type: 'warning',
  });

  // Ingress rules — always shown
  if (policy.types.includes('Ingress')) {
    const ingressItems = policy.ingressRules.map((rule) => describeRule(rule, 'ingress'));

    // Append inferred statuses
    const nsStatuses = inferNamespaceStatuses(policy.ingressRules, 'ingress', policy.namespace);
    const clusterStatuses = inferClusterStatuses(policy.ingressRules, 'ingress', policy.ingressDefault);
    ingressItems.push('---');
    for (const status of [...nsStatuses, ...clusterStatuses]) {
      ingressItems.push(describeInferredStatus(status));
    }

    sections.push({
      title: `Ingress Rules (${policy.ingressRules.length})`,
      items: ingressItems,
      type: 'ingress',
    });
  } else {
    sections.push(unmanagedIngress.section);
  }

  // Egress rules — always shown
  if (policy.types.includes('Egress')) {
    const egressItems = policy.egressRules.map((rule) => describeRule(rule, 'egress'));

    // Append inferred statuses
    const nsStatuses = inferNamespaceStatuses(policy.egressRules, 'egress', policy.namespace);
    const clusterStatuses = inferClusterStatuses(policy.egressRules, 'egress', policy.egressDefault);
    egressItems.push('---');
    for (const status of [...nsStatuses, ...clusterStatuses]) {
      egressItems.push(describeInferredStatus(status));
    }

    sections.push({
      title: `Egress Rules (${policy.egressRules.length})`,
      items: egressItems,
      type: 'egress',
    });
  } else {
    sections.push(unmanagedEgress.section);
  }

  return sections;
}
