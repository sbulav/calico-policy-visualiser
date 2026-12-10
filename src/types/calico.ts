// Policy types for Calico and Kubernetes NetworkPolicy resources.

export type PolicyKind = 'NetworkPolicy' | 'GlobalNetworkPolicy' | 'ClusterNetworkPolicy';
export type RuleAction = 'Allow' | 'Deny' | 'Log' | 'Pass';
type PolicyType = 'Ingress' | 'Egress';
type ProtocolName = 'TCP' | 'UDP' | 'ICMP' | 'ICMPv6' | 'SCTP' | 'UDPLite';
type Protocol = ProtocolName | number;
export type Port = number | string; // number, "range:range", or named port

interface ICMPFields {
  type?: number;
  code?: number;
}

interface ServiceAccountMatch {
  names?: string[];
  selector?: string;
}

interface ServiceMatch {
  name: string;
  namespace: string;
}

export interface EntityRule {
  nets?: string[];
  notNets?: string[];
  selector?: string;
  notSelector?: string;
  namespaceSelector?: string;
  ports?: Port[];
  notPorts?: Port[];
  serviceAccounts?: ServiceAccountMatch;
  services?: ServiceMatch;
  // Destination domain names (ClusterNetworkPolicy `domainNames`; `*.` wildcard prefix).
  domains?: string[];
  // Cluster nodes selected by label (ClusterNetworkPolicy `nodes` peer).
  nodeSelector?: string;
}

export interface Rule {
  action: RuleAction;
  protocol?: Protocol;
  notProtocol?: Protocol;
  icmp?: ICMPFields;
  notICMP?: ICMPFields;
  ipVersion?: 4 | 6;
  source?: EntityRule;
  destination?: EntityRule;
  metadata?: {
    annotations?: Record<string, string>;
  };
  http?: {
    methods?: string[];
    paths?: Array<{ exact?: string; prefix?: string }>;
  };
}

interface PolicyMetadata {
  name: string;
  namespace?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
}

export interface KubernetesLabelSelectorRequirement {
  key: string;
  operator: 'In' | 'NotIn' | 'Exists' | 'DoesNotExist';
  values?: string[];
}

export interface KubernetesLabelSelector {
  matchLabels?: Record<string, string>;
  matchExpressions?: KubernetesLabelSelectorRequirement[];
}

export interface KubernetesIPBlock {
  cidr: string;
  except?: string[];
}

export interface KubernetesNetworkPolicyPeer {
  podSelector?: KubernetesLabelSelector;
  namespaceSelector?: KubernetesLabelSelector;
  ipBlock?: KubernetesIPBlock;
}

export interface KubernetesNetworkPolicyPort {
  protocol?: 'TCP' | 'UDP' | 'SCTP';
  port?: number | string;
  endPort?: number;
}

export interface KubernetesNetworkPolicyIngressRule {
  from?: KubernetesNetworkPolicyPeer[];
  ports?: KubernetesNetworkPolicyPort[];
}

export interface KubernetesNetworkPolicyEgressRule {
  to?: KubernetesNetworkPolicyPeer[];
  ports?: KubernetesNetworkPolicyPort[];
}

export interface KubernetesNetworkPolicySpec {
  podSelector?: KubernetesLabelSelector;
  policyTypes?: PolicyType[];
  ingress?: KubernetesNetworkPolicyIngressRule[];
  egress?: KubernetesNetworkPolicyEgressRule[];
}

interface PolicySpec {
  order?: number;
  tier?: string;
  selector?: string;
  namespaceSelector?: string;
  serviceAccountSelector?: string;
  types?: PolicyType[];
  ingress?: Rule[];
  egress?: Rule[];
  doNotTrack?: boolean;
  preDNAT?: boolean;
  applyOnForward?: boolean;
  performanceHints?: string[];
}

export interface CalicoPolicy {
  apiVersion: string;
  kind: PolicyKind;
  metadata: PolicyMetadata;
  spec: PolicySpec;
}

export interface KubernetesNetworkPolicy {
  apiVersion: string;
  kind: 'NetworkPolicy';
  metadata: PolicyMetadata;
  spec: KubernetesNetworkPolicySpec;
}

// ClusterNetworkPolicy (policy.networking.k8s.io/v1beta1, also v1alpha2) — the Kubernetes
// Network Policy API's cluster-scoped, tiered policy.
export type ClusterNetworkPolicyTier = 'Admin' | 'Baseline';

export type ClusterNetworkPolicyAction = 'Accept' | 'Deny' | 'Pass';

export interface ClusterNetworkPolicyPodSelector {
  namespaceSelector?: KubernetesLabelSelector;
  podSelector?: KubernetesLabelSelector;
}

// Exactly one of `namespaces` or `pods` is set.
export interface ClusterNetworkPolicySubject {
  namespaces?: KubernetesLabelSelector;
  pods?: ClusterNetworkPolicyPodSelector;
}

// Exactly one field is set. `nodes`, `networks` and `domainNames` are egress-only.
export interface ClusterNetworkPolicyPeer {
  namespaces?: KubernetesLabelSelector;
  pods?: ClusterNetworkPolicyPodSelector;
  nodes?: KubernetesLabelSelector;
  networks?: string[];
  domainNames?: string[];
}

// Exactly one of `number` or `range` is set.
export interface ClusterNetworkPolicyPort {
  number?: number;
  range?: { start: number; end: number };
}

interface ClusterNetworkPolicyPortProtocol {
  destinationPort?: ClusterNetworkPolicyPort;
}

// Exactly one field is set.
export interface ClusterNetworkPolicyProtocol {
  tcp?: ClusterNetworkPolicyPortProtocol;
  udp?: ClusterNetworkPolicyPortProtocol;
  sctp?: ClusterNetworkPolicyPortProtocol;
  destinationNamedPort?: string;
}

export interface ClusterNetworkPolicyIngressRule {
  name?: string;
  action?: ClusterNetworkPolicyAction;
  from?: ClusterNetworkPolicyPeer[];
  protocols?: ClusterNetworkPolicyProtocol[];
}

export interface ClusterNetworkPolicyEgressRule {
  name?: string;
  action?: ClusterNetworkPolicyAction;
  to?: ClusterNetworkPolicyPeer[];
  protocols?: ClusterNetworkPolicyProtocol[];
}

export interface ClusterNetworkPolicySpec {
  tier?: ClusterNetworkPolicyTier;
  priority?: number;
  subject?: ClusterNetworkPolicySubject;
  ingress?: ClusterNetworkPolicyIngressRule[];
  egress?: ClusterNetworkPolicyEgressRule[];
}

export interface ClusterNetworkPolicy {
  apiVersion: string;
  kind: 'ClusterNetworkPolicy';
  metadata: PolicyMetadata;
  spec: ClusterNetworkPolicySpec;
}

export type PolicySource = 'calico' | 'kubernetes' | 'clusterNetworkPolicy';

export type PolicyDefault = 'deny' | 'allow' | 'none' | 'pass';

export interface ResolvedPolicyBase {
  apiVersion: string;
  name: string;
  namespace?: string;
  kind: PolicyKind;
  tier: string;
  order?: number;
  selector: string;
  namespaceSelector?: string;
  serviceAccountSelector?: string;
  types: PolicyType[];
  ingressRules: Rule[];
  egressRules: Rule[];
  // What happens to traffic no rule matched. `pass` (ClusterNetworkPolicy) means
  // there is no implicit deny: evaluation falls through to later policies/tiers.
  ingressDefault: PolicyDefault;
  egressDefault: PolicyDefault;
}

export interface ResolvedCalicoPolicy extends ResolvedPolicyBase {
  raw: CalicoPolicy;
  policySource: 'calico';
}

export interface ResolvedKubernetesPolicy extends ResolvedPolicyBase {
  raw: KubernetesNetworkPolicy;
  policySource: 'kubernetes';
}

export interface ResolvedClusterNetworkPolicy extends ResolvedPolicyBase {
  raw: ClusterNetworkPolicy;
  policySource: 'clusterNetworkPolicy';
}

// Resolved policy info for visualization
export type ResolvedPolicy = ResolvedCalicoPolicy | ResolvedKubernetesPolicy | ResolvedClusterNetworkPolicy;
