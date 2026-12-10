import yaml from 'js-yaml';
import type {
  CalicoPolicy,
  KubernetesNetworkPolicy,
  KubernetesNetworkPolicySpec,
  KubernetesNetworkPolicyPeer,
  KubernetesNetworkPolicyPort,
  KubernetesNetworkPolicyIngressRule,
  KubernetesNetworkPolicyEgressRule,
  KubernetesLabelSelector,
  ClusterNetworkPolicy,
  ClusterNetworkPolicySpec,
  ClusterNetworkPolicyAction,
  ClusterNetworkPolicyTier,
  ClusterNetworkPolicyIngressRule,
  ClusterNetworkPolicyEgressRule,
  ClusterNetworkPolicyPeer,
  ClusterNetworkPolicyProtocol,
  ClusterNetworkPolicyPort,
  PolicyKind,
  ResolvedPolicy,
  Rule,
  RuleAction,
  EntityRule,
  Port,
} from '../../types/calico';
import { mapRuleLineRanges, type RuleLineRanges } from './yamlLineMapper';
import { isValidPort, isValidCidr } from '../ipUtils';
import { labelSelectorToExpression } from './k8sSelector';

interface ParseResult {
  policy: ResolvedPolicy | null;
  error: string | null;
  warnings: string[];
  ruleLineRanges: RuleLineRanges | null;
}

const CALICO_API_VERSION = 'projectcalico.org/v3';
const K8S_API_VERSION = 'networking.k8s.io/v1';
// network-policy-api v0.3.0 graduated ClusterNetworkPolicy to v1beta1 (the storage
// version) and still serves v1alpha2; the two schemas are identical.
const CNP_API_VERSIONS = ['policy.networking.k8s.io/v1beta1', 'policy.networking.k8s.io/v1alpha2'];
const CALICO_KINDS: PolicyKind[] = ['NetworkPolicy', 'GlobalNetworkPolicy'];
const CNP_TIERS: ClusterNetworkPolicyTier[] = ['Admin', 'Baseline'];
export const K8S_TIER_SENTINEL = 'kubernetes';

// Filter null/undefined values that js-yaml produces from incomplete YAML list
// items (e.g. `- ` with no value). Without this, downstream code like ipUtils
// will crash when calling string methods on null array elements.
// Also sanitizes selector fields to ensure they are strings (not objects).
function sanitizeEntityRule(entity: EntityRule | undefined): EntityRule | undefined {
  if (!entity) return entity;
  const result = { ...entity };
  if (result.nets) {
    result.nets = result.nets.filter((n): n is string => typeof n === 'string');
  }
  if (result.notNets) {
    result.notNets = result.notNets.filter((n): n is string => typeof n === 'string');
  }
  if (result.ports) {
    result.ports = result.ports.filter((p): p is Port => p != null);
  }
  if (result.notPorts) {
    result.notPorts = result.notPorts.filter((p): p is Port => p != null);
  }
  if (result.serviceAccounts?.names) {
    result.serviceAccounts = {
      ...result.serviceAccounts,
      names: result.serviceAccounts.names.filter((n): n is string => typeof n === 'string'),
    };
  }
  // Sanitize selector fields - must be strings, not objects
  // This prevents React errors when rendering selectors in JSX
  const selectorFields = ['selector', 'notSelector', 'namespaceSelector'] as const;
  for (const field of selectorFields) {
    if (result[field] !== undefined && typeof result[field] !== 'string') {
      // Convert to undefined - the field will be ignored
      // Warnings are collected separately in collectSelectorWarnings()
      result[field] = undefined as unknown as string;
    }
  }
  // Sanitize serviceAccounts.selector
  if (result.serviceAccounts?.selector !== undefined && typeof result.serviceAccounts.selector !== 'string') {
    result.serviceAccounts = {
      ...result.serviceAccounts,
      selector: undefined,
    };
  }
  return result;
}

function sanitizeRules(rules: Rule[]): Rule[] {
  return rules.map(rule => ({
    ...rule,
    source: sanitizeEntityRule(rule.source),
    destination: sanitizeEntityRule(rule.destination),
  }));
}

/** Check if a value is a valid selector string (not an object or other type).
 *  Returns true if the value is undefined, null, or a string.
 */
function isValidSelectorType(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string';
}

/** Validate selector fields in all rules, returning human-readable warnings.
 *  This catches cases where users mistakenly use object syntax instead of string selectors.
 */
function collectSelectorWarnings(rules: Rule[], direction: 'Ingress' | 'Egress'): string[] {
  const warnings: string[] = [];

  rules.forEach((rule, idx) => {
    const ruleLabel = `${direction} rule ${idx + 1}`;

    for (const side of ['source', 'destination'] as const) {
      const entity = rule[side];
      if (!entity) continue;
      const sideLabel = side === 'source' ? 'source' : 'destination';

      if (!isValidSelectorType(entity.selector)) {
        warnings.push(`${ruleLabel}: ${sideLabel} selector should be a string, got object. Use selector: "app == 'foo'" syntax.`);
      }
      if (!isValidSelectorType(entity.notSelector)) {
        warnings.push(`${ruleLabel}: ${sideLabel} notSelector should be a string, got object.`);
      }
      if (!isValidSelectorType(entity.namespaceSelector)) {
        warnings.push(`${ruleLabel}: ${sideLabel} namespaceSelector should be a string, got object. Use namespaceSelector: "kubernetes.io/metadata.name == 'foo'" syntax.`);
      }
      if (entity.serviceAccounts && !isValidSelectorType(entity.serviceAccounts.selector)) {
        warnings.push(`${ruleLabel}: ${sideLabel} serviceAccounts.selector should be a string, got object.`);
      }
    }
  });

  return warnings;
}

/** Sanitize a policy-level selector field, returning undefined if not a string. */
function sanitizePolicySelector(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value;
  return undefined;
}

/** Validate ports and CIDRs in all rules, returning human-readable warnings.
 *  This is non-blocking — the policy is still returned even if there are warnings.
 *
 *  `sourceIndexes` gives, per rule, the index of the YAML rule it was expanded
 *  from; warnings are then labelled with that rule and reported once each.
 */
function collectWarnings(rules: Rule[], direction: 'Ingress' | 'Egress', sourceIndexes?: number[]): string[] {
  const warnings: string[] = [];

  rules.forEach((rule, idx) => {
    const ruleLabel = `${direction} rule ${(sourceIndexes?.[idx] ?? idx) + 1}`;

    const checkPorts = (ports: Port[] | undefined, fieldName: string) => {
      if (!ports) return;
      for (const port of ports) {
        if (!isValidPort(port)) {
          if (typeof port === 'number') {
            warnings.push(`${ruleLabel}: ${fieldName} ${port} is out of range (0–65535)`);
          } else {
            warnings.push(`${ruleLabel}: ${fieldName} "${port}" is not a valid port range`);
          }
        }
      }
    };

    const checkNets = (nets: string[] | undefined, fieldName: string) => {
      if (!nets) return;
      for (const net of nets) {
        if (!isValidCidr(net)) {
          warnings.push(`${ruleLabel}: ${fieldName} "${net}" is not valid CIDR notation (expected x.x.x.x/0-32)`);
        }
      }
    };

    for (const side of ['source', 'destination'] as const) {
      const entity = rule[side];
      if (!entity) continue;
      const sideLabel = side === 'source' ? 'source' : 'destination';
      checkPorts(entity.ports, `${sideLabel} port`);
      checkPorts(entity.notPorts, `${sideLabel} notPort`);
      checkNets(entity.nets, `${sideLabel} net`);
      checkNets(entity.notNets, `${sideLabel} notNet`);
    }
  });

  return sourceIndexes ? [...new Set(warnings)] : warnings;
}

export function parseYaml(yamlStr: string): ParseResult {
  if (!yamlStr.trim()) {
    return { policy: null, error: 'Empty YAML input', warnings: [], ruleLineRanges: null };
  }

  let parsed: unknown;
  try {
    parsed = yaml.load(yamlStr);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Invalid YAML syntax';
    return { policy: null, error: msg, warnings: [], ruleLineRanges: null };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { policy: null, error: 'YAML did not parse to an object', warnings: [], ruleLineRanges: null };
  }

  const doc = parsed as Record<string, unknown>;

  let parsedResult: PolicyParse;

  try {
    if (doc.apiVersion === CALICO_API_VERSION) {
      parsedResult = parseCalicoPolicy(doc);
    } else if (doc.apiVersion === K8S_API_VERSION) {
      parsedResult = parseKubernetesPolicy(doc);
    } else if (typeof doc.apiVersion === 'string' && CNP_API_VERSIONS.includes(doc.apiVersion)) {
      parsedResult = parseClusterNetworkPolicy(doc, doc.apiVersion);
    } else {
      return {
        policy: null,
        error: `Unsupported apiVersion: "${doc.apiVersion}". Expected "${CALICO_API_VERSION}", "${K8S_API_VERSION}", ${CNP_API_VERSIONS.map((v) => `"${v}"`).join(' or ')}`,
        warnings: [],
        ruleLineRanges: null,
      };
    }
  } catch (error) {
    return {
      policy: null,
      error: error instanceof Error ? error.message : 'Failed to parse policy',
      warnings: [],
      ruleLineRanges: null,
    };
  }

  const yamlRanges = mapRuleLineRanges(yamlStr);
  const sourceIndexes = parsedResult.ruleSourceIndexes;
  // One YAML rule can expand into several normalized rules (or none); point each
  // normalized rule back at the lines of the YAML rule it came from.
  const ruleLineRanges = sourceIndexes
    ? {
      ingress: sourceIndexes.ingress.map((idx) => yamlRanges.ingress[idx]),
      egress: sourceIndexes.egress.map((idx) => yamlRanges.egress[idx]),
    }
    : yamlRanges;
  return {
    policy: parsedResult.policy,
    error: null,
    warnings: parsedResult.warnings,
    ruleLineRanges,
  };
}

interface PolicyParse {
  policy: ResolvedPolicy;
  warnings: string[];
  // For each normalized rule, the index of the YAML rule it was expanded from.
  // Omitted when normalized rules map one-to-one onto YAML rules.
  ruleSourceIndexes?: { ingress: number[]; egress: number[] };
}

function parseCalicoPolicy(doc: Record<string, unknown>): { policy: ResolvedPolicy; warnings: string[] } {
  if (!CALICO_KINDS.includes(doc.kind as PolicyKind)) {
    throw new Error(`Unsupported kind: "${doc.kind}". Expected "NetworkPolicy" or "GlobalNetworkPolicy"`);
  }

  const raw = doc as unknown as CalicoPolicy;

  if (!raw.metadata?.name) {
    throw new Error('Missing metadata.name');
  }
  if (!raw.spec) {
    throw new Error('Missing spec');
  }

  const hasIngress = Array.isArray(raw.spec.ingress) && raw.spec.ingress.length > 0;
  const hasEgress = Array.isArray(raw.spec.egress) && raw.spec.egress.length > 0;

  let types = raw.spec.types;
  if (!types || types.length === 0) {
    if (hasIngress && hasEgress) {
      types = ['Ingress', 'Egress'];
    } else if (hasEgress) {
      types = ['Egress'];
    } else {
      types = ['Ingress'];
    }
  }

  const ingressDefault = types.includes('Ingress') ? 'deny' : 'allow';
  const egressDefault = types.includes('Egress') ? 'deny' : 'allow';

  const resolved: ResolvedPolicy = {
    raw,
    policySource: 'calico',
    apiVersion: raw.apiVersion,
    name: raw.metadata.name,
    namespace: raw.metadata.namespace,
    kind: raw.kind,
    tier: raw.spec.tier || 'default',
    order: raw.spec.order,
    selector: sanitizePolicySelector(raw.spec.selector) || 'all()',
    namespaceSelector: sanitizePolicySelector(raw.spec.namespaceSelector),
    serviceAccountSelector: sanitizePolicySelector(raw.spec.serviceAccountSelector),
    types,
    ingressRules: sanitizeRules(raw.spec.ingress || []),
    egressRules: sanitizeRules(raw.spec.egress || []),
    ingressDefault,
    egressDefault,
  };

  const warnings = [
    ...collectWarnings(resolved.ingressRules, 'Ingress'),
    ...collectWarnings(resolved.egressRules, 'Egress'),
    ...collectSelectorWarnings(raw.spec.ingress || [], 'Ingress'),
    ...collectSelectorWarnings(raw.spec.egress || [], 'Egress'),
  ];

  if (!isValidSelectorType(raw.spec.selector)) {
    warnings.push('Policy selector should be a string, got object. Use selector: "app == \'foo\'" syntax.');
  }
  if (!isValidSelectorType(raw.spec.namespaceSelector)) {
    warnings.push('Policy namespaceSelector should be a string, got object. Use namespaceSelector: "kubernetes.io/metadata.name == \'foo\'" syntax.');
  }
  if (!isValidSelectorType(raw.spec.serviceAccountSelector)) {
    warnings.push('Policy serviceAccountSelector should be a string, got object.');
  }

  return { policy: resolved, warnings };
}

function parseKubernetesPolicy(doc: Record<string, unknown>): { policy: ResolvedPolicy; warnings: string[] } {
  if (doc.kind !== 'NetworkPolicy') {
    throw new Error(`Unsupported kind: "${doc.kind}". Kubernetes networking.k8s.io/v1 supports "NetworkPolicy" only`);
  }

  const rawDoc = doc as unknown as KubernetesNetworkPolicy;
  if (!rawDoc.metadata?.name) {
    throw new Error('Missing metadata.name');
  }

  const spec = (doc.spec ?? {}) as KubernetesNetworkPolicySpec;
  const warnings: string[] = [];

  const hasEgressSection = Array.isArray(spec.egress);
  let types = spec.policyTypes;
  if (!types || types.length === 0) {
    types = hasEgressSection ? ['Ingress', 'Egress'] : ['Ingress'];
  }

  const normalizedIngress = normalizeK8sIngressRules(spec.ingress, warnings);
  const normalizedEgress = normalizeK8sEgressRules(spec.egress, warnings);

  const selector = labelSelectorToExpression(spec.podSelector) || 'all()';

  const resolved: ResolvedPolicy = {
    raw: rawDoc,
    policySource: 'kubernetes',
    apiVersion: K8S_API_VERSION,
    name: rawDoc.metadata.name,
    namespace: rawDoc.metadata.namespace,
    kind: 'NetworkPolicy',
    tier: K8S_TIER_SENTINEL,
    order: undefined,
    selector,
    namespaceSelector: undefined,
    serviceAccountSelector: undefined,
    types,
    ingressRules: sanitizeRules(normalizedIngress),
    egressRules: sanitizeRules(normalizedEgress),
    ingressDefault: types.includes('Ingress') ? 'deny' : 'allow',
    egressDefault: types.includes('Egress') ? 'deny' : 'allow',
  };

  warnings.push(
    ...collectWarnings(resolved.ingressRules, 'Ingress'),
    ...collectWarnings(resolved.egressRules, 'Egress'),
  );

  return { policy: resolved, warnings };
}

function parseClusterNetworkPolicy(doc: Record<string, unknown>, apiVersion: string): PolicyParse {
  if (doc.kind !== 'ClusterNetworkPolicy') {
    throw new Error(`Unsupported kind: "${doc.kind}". ${apiVersion} supports "ClusterNetworkPolicy" only`);
  }

  const rawDoc = doc as unknown as ClusterNetworkPolicy;
  if (!rawDoc.metadata?.name) {
    throw new Error('Missing metadata.name');
  }
  if (typeof rawDoc.metadata.name !== 'string') {
    throw new Error('metadata.name must be a string');
  }

  const spec = (doc.spec ?? {}) as ClusterNetworkPolicySpec;
  if (spec.tier === undefined || spec.tier === null) {
    throw new Error('Missing spec.tier. Expected "Admin" or "Baseline"');
  }
  if (!CNP_TIERS.includes(spec.tier)) {
    throw new Error(`Invalid spec.tier: "${spec.tier}". Expected "Admin" or "Baseline"`);
  }
  const warnings: string[] = [];

  const priority = spec.priority;
  if (priority === undefined || priority === null) {
    warnings.push('Missing spec.priority (expected an integer from 0 to 1000)');
  } else if (!Number.isInteger(priority) || priority < 0 || priority > 1000) {
    warnings.push(`Invalid spec.priority: ${priority} (expected an integer from 0 to 1000)`);
  }

  // Subject: either whole namespaces, or pods (pod selector within selected namespaces).
  // Selectors omitted from `pods` are empty selectors, which match everything.
  const subject = spec.subject;
  let selector = 'all()';
  let namespaceSelector: string | undefined;
  if (subject?.pods != null && subject?.namespaces != null) {
    warnings.push('spec.subject sets both "namespaces" and "pods"; only one is allowed, showing "pods"');
  }
  if (subject?.pods != null) {
    const { podSelector = {}, namespaceSelector: podNamespaces = {} } = isLabelSelector(subject.pods) ? subject.pods : {};
    if (!isLabelSelector(subject.pods) || !isLabelSelector(podSelector) || !isLabelSelector(podNamespaces)) {
      warnings.push('spec.subject.pods is not a label selector; shown as applying to every pod');
    } else {
      selector = labelSelectorToExpression(podSelector) ?? 'all()';
      namespaceSelector = labelSelectorToExpression(podNamespaces);
    }
  } else if (subject?.namespaces != null) {
    if (isLabelSelector(subject.namespaces)) {
      namespaceSelector = labelSelectorToExpression(subject.namespaces);
    } else {
      warnings.push('spec.subject.namespaces is not a label selector; shown as applying to every pod');
    }
  } else {
    warnings.push('Missing spec.subject (expected "namespaces" or "pods"); shown as applying to every pod');
  }

  const ruleSourceIndexes = { ingress: [] as number[], egress: [] as number[] };
  const ingressRules = normalizeCnpIngressRules(spec.ingress, warnings, ruleSourceIndexes.ingress);
  const egressRules = normalizeCnpEgressRules(spec.egress, warnings, ruleSourceIndexes.egress);
  const types: ResolvedPolicy['types'] = [];
  if (ingressRules.length > 0) types.push('Ingress');
  if (egressRules.length > 0) types.push('Egress');

  const resolved: ResolvedPolicy = {
    raw: rawDoc,
    policySource: 'clusterNetworkPolicy',
    apiVersion,
    name: rawDoc.metadata.name,
    namespace: undefined,
    kind: 'ClusterNetworkPolicy',
    tier: spec.tier,
    order: typeof priority === 'number' ? priority : undefined,
    selector,
    namespaceSelector,
    serviceAccountSelector: undefined,
    types,
    ingressRules,
    egressRules,
    // No implicit deny in either direction: traffic this policy does not
    // match, including every packet of a direction without rules, is left to
    // later policies and tiers.
    ingressDefault: 'pass',
    egressDefault: 'pass',
  };

  warnings.push(
    ...collectWarnings(ingressRules, 'Ingress', ruleSourceIndexes.ingress),
    ...collectWarnings(egressRules, 'Egress', ruleSourceIndexes.egress),
  );

  return { policy: resolved, warnings, ruleSourceIndexes };
}

const CNP_ACTIONS: Record<ClusterNetworkPolicyAction, RuleAction> = {
  Accept: 'Allow',
  Deny: 'Deny',
  Pass: 'Pass',
};

// Translate a rule's action, or warn and return undefined so the rule is skipped.
function resolveCnpAction(action: unknown, ruleLabel: string, warnings: string[]): RuleAction | undefined {
  const resolved = typeof action === 'string' ? CNP_ACTIONS[action as ClusterNetworkPolicyAction] : undefined;
  if (!resolved) {
    const problem = action === undefined || action === null ? 'missing action' : `unknown action "${action}"`;
    warnings.push(`${ruleLabel}: ${problem} (expected "Accept", "Deny" or "Pass"); rule ignored`);
  }
  return resolved;
}

function normalizeCnpIngressRules(
  rules: ClusterNetworkPolicyIngressRule[] | undefined,
  warnings: string[],
  sourceIndexes: number[],
): Rule[] {
  if (!Array.isArray(rules)) return [];

  const result: Rule[] = [];
  for (const [idx, rule] of rules.entries()) {
    const action = resolveCnpAction(rule?.action, `Ingress rule ${idx + 1}`, warnings);
    if (!action) continue;
    if (!Array.isArray(rule.from) || rule.from.length === 0) {
      warnings.push(`Ingress rule ${idx + 1}: missing "from" peers; rule ignored`);
      continue;
    }
    const portGroups = groupCnpProtocols(rule.protocols, `Ingress rule ${idx + 1}`, warnings);
    for (const [peerIdx, peer] of rule.from.entries()) {
      const source = normalizeCnpPeer(peer, 'ingress', `Ingress rule ${idx + 1}: peer ${peerIdx + 1}`, warnings);
      if (!source) continue;
      for (const group of portGroups) {
        const nextRule: Rule = {
          action,
          source,
          destination: group.ports.length > 0 ? { ports: group.ports } : undefined,
        };
        if (group.protocol) nextRule.protocol = group.protocol;
        result.push(nextRule);
        sourceIndexes.push(idx);
      }
    }
  }
  return result;
}

function normalizeCnpEgressRules(
  rules: ClusterNetworkPolicyEgressRule[] | undefined,
  warnings: string[],
  sourceIndexes: number[],
): Rule[] {
  if (!Array.isArray(rules)) return [];

  const result: Rule[] = [];
  for (const [idx, rule] of rules.entries()) {
    const action = resolveCnpAction(rule?.action, `Egress rule ${idx + 1}`, warnings);
    if (!action) continue;
    if (!Array.isArray(rule.to) || rule.to.length === 0) {
      warnings.push(`Egress rule ${idx + 1}: missing "to" peers; rule ignored`);
      continue;
    }
    const portGroups = groupCnpProtocols(rule.protocols, `Egress rule ${idx + 1}`, warnings);
    const hasNamedPort = portGroups.some(group => group.protocol === undefined && group.ports.length > 0);
    for (const [peerIdx, peer] of rule.to.entries()) {
      const peerLabel = `Egress rule ${idx + 1}: peer ${peerIdx + 1}`;
      const peerEntity = normalizeCnpPeer(peer, 'egress', peerLabel, warnings);
      if (!peerEntity) continue;
      // The API rejects these combinations; the rule is still shown as written.
      if (hasNamedPort && (peerEntity.nets || peerEntity.domains || peerEntity.nodeSelector)) {
        warnings.push(`${peerLabel} uses "destinationNamedPort", which only applies to pod peers`);
      }
      if (peerEntity.domains && action !== 'Allow') {
        warnings.push(`${peerLabel} "domainNames" is only allowed with action "Accept"`);
      }
      for (const group of portGroups) {
        const nextRule: Rule = {
          action,
          destination: group.ports.length > 0 ? { ...peerEntity, ports: group.ports } : peerEntity,
        };
        if (group.protocol) nextRule.protocol = group.protocol;
        result.push(nextRule);
        sourceIndexes.push(idx);
      }
    }
  }
  return result;
}

interface CnpPortGroup {
  protocol?: 'TCP' | 'UDP' | 'SCTP';
  ports: Port[];
}

const CNP_PROTOCOL_FIELDS = [
  ['tcp', 'TCP'],
  ['udp', 'UDP'],
  ['sctp', 'SCTP'],
] as const;

const CNP_PROTOCOL_KEYS: readonly string[] = ['tcp', 'udp', 'sctp', 'destinationNamedPort'];

// Read one protocol's `destinationPort`. Returns 'all' when no port is given,
// or undefined (after a warning) when the value cannot be read as a port.
function readCnpPort(value: unknown, path: string, entryLabel: string, warnings: string[]): Port | 'all' | undefined {
  const ignore = (problem: string) => {
    warnings.push(`${entryLabel} ${problem}; entry ignored`);
    return undefined;
  };
  if (value === undefined || value === null) return 'all';
  if (!isMapping(value)) return ignore(`"${path}" is not a mapping`);
  const port = value as ClusterNetworkPolicyPort;
  if (port.range != null) {
    const { start, end } = isMapping(port.range) ? port.range : { start: undefined, end: undefined };
    if (!Number.isInteger(start) || !Number.isInteger(end)) {
      return ignore(`"${path}.range" needs numeric "start" and "end"`);
    }
    // start > end is reported later by the shared port-range check.
    if (start === end) warnings.push(`${entryLabel} range start ${start} must be less than end ${end}`);
    return `${start}:${end}`;
  }
  if (port.number !== undefined) {
    if (!Number.isInteger(port.number)) return ignore(`"${path}.number" is not a port number`);
    // Ports above 65535 are reported later by the shared port-range check.
    if (port.number === 0) warnings.push(`${entryLabel} port 0 is not allowed (expected 1–65535)`);
    return port.number;
  }
  return ignore(`"${path}" sets neither "number" nor "range"`);
}

// Group a rule's `protocols` entries by protocol, in order of first appearance.
// Entries are ORed, so each group becomes its own Calico-shaped rule: a rule
// carries at most one protocol. Named ports carry no protocol of their own.
// No `protocols` at all means a single group matching every protocol and port;
// an empty result means the rule has no usable entries and is skipped.
function groupCnpProtocols(protocols: unknown, ruleLabel: string, warnings: string[]): CnpPortGroup[] {
  if (protocols === undefined || protocols === null) return [{ ports: [] }];
  if (!Array.isArray(protocols)) {
    warnings.push(`${ruleLabel}: "protocols" is not a list; rule ignored`);
    return [];
  }
  if (protocols.length === 0) return [{ ports: [] }];

  // `allPorts` marks a protocol listed without a destinationPort: it matches
  // every port of that protocol, so any specific ports alongside it are moot.
  const groups: Array<CnpPortGroup & { allPorts: boolean }> = [];
  const groupFor = (protocol: CnpPortGroup['protocol']) => {
    let group = groups.find(g => g.protocol === protocol);
    if (!group) {
      group = { protocol, ports: [], allPorts: false };
      groups.push(group);
    }
    return group;
  };

  for (const [entryIdx, entry] of protocols.entries()) {
    const entryLabel = `${ruleLabel}: protocols entry ${entryIdx + 1}`;
    const ignore = (problem: string) => warnings.push(`${entryLabel} ${problem}; entry ignored`);
    if (entry === null || entry === undefined || (isMapping(entry) && Object.keys(entry).length === 0)) {
      ignore('is empty');
      continue;
    }
    if (!isMapping(entry)) {
      ignore('is not a mapping');
      continue;
    }
    const unknownField = Object.keys(entry).find(key => !CNP_PROTOCOL_KEYS.includes(key));
    if (unknownField !== undefined) {
      ignore(`has unknown field "${unknownField}" (expected "tcp", "udp", "sctp" or "destinationNamedPort")`);
      continue;
    }
    const setFields = Object.keys(entry);
    if (setFields.length > 1) {
      warnings.push(`${entryLabel} sets several protocols (${setFields.join(', ')}); only one is allowed`);
    }
    const protocol = entry as ClusterNetworkPolicyProtocol;
    if (protocol.destinationNamedPort !== undefined) {
      const name = protocol.destinationNamedPort;
      if (typeof name !== 'string' || name.trim() === '') {
        ignore('has a "destinationNamedPort" that is not a port name');
        continue;
      }
      groupFor(undefined).ports.push(name);
      continue;
    }
    for (const [field, protocolName] of CNP_PROTOCOL_FIELDS) {
      const value: unknown = protocol[field];
      if (value === undefined) continue;
      if (value !== null && !isMapping(value)) {
        ignore(`"${field}" is not a mapping`);
        continue;
      }
      const port = readCnpPort(value?.destinationPort, `${field}.destinationPort`, entryLabel, warnings);
      if (port === undefined) continue;
      const group = groupFor(protocolName);
      if (port === 'all') group.allPorts = true;
      else group.ports.push(port);
    }
  }

  if (groups.length === 0) {
    warnings.push(`${ruleLabel}: no usable "protocols" entries; rule ignored`);
  }
  return groups.map(({ protocol, ports, allPorts }) => ({ protocol, ports: allPorts ? [] : ports }));
}

const CNP_EGRESS_ONLY_PEER_FIELDS = ['networks', 'domainNames', 'nodes'] as const;

// Keep the non-blank string entries of a YAML list; a half-typed list has null entries.
function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
    : [];
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A label selector is a mapping; a string or list in its place is a typo, not an empty selector.
function isLabelSelector(value: unknown): value is KubernetesLabelSelector {
  return isMapping(value);
}

// Peer fields in the order they are checked: the first one set wins.
const CNP_PEER_FIELDS = ['pods', 'networks', 'domainNames', 'nodes', 'namespaces'] as const;

const CNP_PEER_TYPES = {
  ingress: 'namespaces, pods',
  egress: 'namespaces, pods, nodes, networks, domainNames',
};

// Translate one peer, or warn and return undefined so the peer is skipped.
// A field left empty in the YAML (`namespaces:` with no value) counts as not set.
function normalizeCnpPeer(
  peer: ClusterNetworkPolicyPeer | null | undefined,
  direction: 'ingress' | 'egress',
  peerLabel: string,
  warnings: string[],
): EntityRule | undefined {
  if (direction === 'ingress') {
    const egressOnly = CNP_EGRESS_ONLY_PEER_FIELDS.find(field => peer?.[field] != null);
    if (egressOnly) {
      warnings.push(`${peerLabel} uses "${egressOnly}", which is only valid in egress rules; peer ignored`);
      return undefined;
    }
  }
  const setFields = CNP_PEER_FIELDS.filter(field => peer?.[field] != null);
  if (setFields.length > 1) {
    warnings.push(
      `${peerLabel} sets several peer types (${setFields.join(', ')}); only one is allowed, showing "${setFields[0]}"`,
    );
  }
  // A selector of the wrong type would otherwise read as empty, which matches everything.
  const notASelector = (field: string) => {
    warnings.push(`${peerLabel} "${field}" is not a label selector; peer ignored`);
    return undefined;
  };
  if (peer?.pods != null) {
    if (!isLabelSelector(peer.pods)) return notASelector('pods');
    // Both selectors are plain (non-optional) label selectors: omitted means empty, which matches everything.
    const { podSelector = {}, namespaceSelector = {} } = peer.pods;
    if (!isLabelSelector(podSelector)) return notASelector('pods.podSelector');
    if (!isLabelSelector(namespaceSelector)) return notASelector('pods.namespaceSelector');
    return {
      selector: labelSelectorToExpression(podSelector),
      namespaceSelector: labelSelectorToExpression(namespaceSelector),
    };
  }
  // An empty list would leave the rule without a peer constraint, so it would match everything.
  for (const field of ['networks', 'domainNames'] as const) {
    const value = peer?.[field];
    if (value == null) continue;
    if (!Array.isArray(value)) {
      warnings.push(`${peerLabel} has a "${field}" value that is not a list; peer ignored`);
      return undefined;
    }
    const entries = stringList(value);
    if (entries.length === 0) {
      warnings.push(`${peerLabel} has an empty "${field}" list; peer ignored`);
      return undefined;
    }
    return field === 'networks' ? { nets: entries } : { domains: entries };
  }
  if (peer?.nodes != null) {
    if (!isLabelSelector(peer.nodes)) return notASelector('nodes');
    return { nodeSelector: labelSelectorToExpression(peer.nodes) };
  }
  if (peer?.namespaces != null) {
    if (!isLabelSelector(peer.namespaces)) return notASelector('namespaces');
    return { namespaceSelector: labelSelectorToExpression(peer.namespaces) };
  }
  warnings.push(`${peerLabel} has no peer type (expected one of ${CNP_PEER_TYPES[direction]}); peer ignored`);
  return undefined;
}

// Collect all port specs from a K8s rule into a single resolved port/protocol list.
// K8s semantics: ports within a rule are ORed — any port can match.
// We carry all ports on every peer-derived rule so the graph reflects the full rule intent.
function collectK8sPorts(
  portSpecs: KubernetesNetworkPolicyPort[] | undefined,
  ruleLabel: string,
  warnings: string[],
): { protocols: Array<'TCP' | 'UDP' | 'SCTP' | undefined>; ports: Port[] } {
  if (!portSpecs || portSpecs.length === 0) {
    return { protocols: [undefined], ports: [] };
  }

  // When all ports share one protocol we can set it at the rule level.
  // When ports have mixed or absent protocols we fall back to per-rule splitting
  // (one Calico rule per port spec) to keep protocol correct per port.
  const normalized = portSpecs.map(p => normalizeK8sPort(p, ruleLabel, warnings));
  const uniqueProtocols = [...new Set(normalized.map(n => n.protocol))];

  if (uniqueProtocols.length === 1) {
    // All ports share a single protocol (or all have none) — emit one rule.
    return {
      protocols: uniqueProtocols,
      ports: normalized.map(n => n.port).filter((p): p is Port => p !== undefined),
    };
  }

  // Mixed protocols: return each port as its own entry so the caller emits
  // one rule per port spec (still one rule per peer, not cross-product).
  return {
    protocols: normalized.map(n => n.protocol),
    ports: normalized.map(n => n.port).filter((p): p is Port => p !== undefined),
  };
}

function normalizeK8sIngressRules(
  rules: KubernetesNetworkPolicyIngressRule[] | undefined,
  warnings: string[],
): Rule[] {
  if (!Array.isArray(rules)) return [];

  const result: Rule[] = [];

  for (const [idx, rule] of rules.entries()) {
    const ruleLabel = `Ingress rule ${idx + 1}`;
    const peers = !rule.from || rule.from.length === 0 ? [undefined] : rule.from;
    const { protocols, ports } = collectK8sPorts(rule.ports, ruleLabel, warnings);

    // One Calico rule per peer; all ports are applied to each peer rule.
    // This correctly reflects K8s semantics: peer OR peer, and port OR port,
    // independently — not a cross-product of peer × port.
    for (const peer of peers) {
      const source = normalizeK8sPeer(peer, ruleLabel, warnings);
      const destination: EntityRule | undefined = ports.length > 0 ? { ports } : undefined;
      const nextRule: Rule = {
        action: 'Allow',
        source,
        destination,
      };
      // Use the single shared protocol when there is exactly one.
      if (protocols.length === 1 && protocols[0] !== undefined) {
        nextRule.protocol = protocols[0];
      }
      result.push(nextRule);
    }
  }

  return result;
}

function normalizeK8sEgressRules(
  rules: KubernetesNetworkPolicyEgressRule[] | undefined,
  warnings: string[],
): Rule[] {
  if (!Array.isArray(rules)) return [];

  const result: Rule[] = [];

  for (const [idx, rule] of rules.entries()) {
    const ruleLabel = `Egress rule ${idx + 1}`;
    const peers = !rule.to || rule.to.length === 0 ? [undefined] : rule.to;
    const { protocols, ports } = collectK8sPorts(rule.ports, ruleLabel, warnings);

    // One Calico rule per peer; all ports are applied to each peer rule.
    for (const peer of peers) {
      const peerEntity = normalizeK8sPeer(peer, ruleLabel, warnings);
      const destination: EntityRule | undefined =
        peerEntity || ports.length > 0
          ? { ...peerEntity, ...(ports.length > 0 ? { ports } : {}) }
          : undefined;
      const nextRule: Rule = {
        action: 'Allow',
        destination,
      };
      if (protocols.length === 1 && protocols[0] !== undefined) {
        nextRule.protocol = protocols[0];
      }
      result.push(nextRule);
    }
  }

  return result;
}

function normalizeK8sPeer(peer: KubernetesNetworkPolicyPeer | undefined, ruleLabel: string, warnings: string[]): EntityRule | undefined {
  if (!peer) return undefined;

  const hasIpBlock = !!peer.ipBlock;
  const hasSelector = !!peer.podSelector || !!peer.namespaceSelector;
  if (hasIpBlock && hasSelector) {
    warnings.push(`${ruleLabel}: ipBlock cannot be combined with podSelector/namespaceSelector in one peer`);
  }

  const selector = labelSelectorToExpression(peer.podSelector);
  const namespaceSelector = labelSelectorToExpression(peer.namespaceSelector);

  return {
    selector,
    namespaceSelector,
    nets: peer.ipBlock?.cidr ? [peer.ipBlock.cidr] : undefined,
    notNets: peer.ipBlock?.except,
  };
}

function normalizeK8sPort(
  portSpec: KubernetesNetworkPolicyPort | undefined,
  ruleLabel: string,
  warnings: string[],
): { protocol?: 'TCP' | 'UDP' | 'SCTP'; port?: Port } {
  if (!portSpec) {
    return {};
  }

  const protocol = portSpec.protocol ?? (portSpec.port !== undefined ? 'TCP' : undefined);

  if (portSpec.endPort !== undefined) {
    if (typeof portSpec.port !== 'number') {
      warnings.push(`${ruleLabel}: endPort requires numeric port; ignoring endPort`);
      return {
        protocol,
        port: portSpec.port,
      };
    }

    if (portSpec.endPort < portSpec.port) {
      warnings.push(`${ruleLabel}: endPort ${portSpec.endPort} must be >= port ${portSpec.port}`);
    }

    return {
      protocol,
      port: `${portSpec.port}:${portSpec.endPort}`,
    };
  }

  return {
    protocol,
    port: portSpec.port,
  };
}
