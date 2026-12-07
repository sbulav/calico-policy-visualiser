import type { RuleAction, PolicySource } from './calico';

// Categories for grouping rules in the visualization
export type RuleCategory = 'outsideCluster' | 'inNamespace' | 'inCluster';

// Line range in the YAML source (1-based, inclusive)
export interface SourceRange {
  startLine: number;
  endLine: number;
}

export interface RuleDetail {
  action: RuleAction;
  protocol?: string;
  ports?: string[];
  nets?: string[];
  notNets?: string[];
  selector?: string;
  notSelector?: string;
  namespaceSelector?: string;
  notPorts?: string[];
  services?: { name: string; namespace: string };
  serviceAccounts?: { names?: string[]; selector?: string };
  // Destination domain names (ClusterNetworkPolicy)
  domains?: string[];
  // Cluster nodes selected by label (ClusterNetworkPolicy)
  nodeSelector?: string;
  description: string;
  // Opposite-side entity data (destination for ingress, source for egress)
  dstPorts?: string[];
  dstSelector?: string;
  dstNets?: string[];
  srcPorts?: string[];
  srcSelector?: string;
  srcNets?: string[];
  // YAML source line range for this rule (for editor highlighting)
  sourceRange?: SourceRange;
}

// `passed` — no rule decides; the traffic is left to later policies and tiers
export type InferredState = 'allowed' | 'denied' | 'uncertain' | 'passed';

export interface InferredStatus {
  label: string;
  state: InferredState;
  reason: string;
}

export interface CategoryGroup {
  category: RuleCategory;
  label: string;
  rules: RuleDetail[];
  hasAllow: boolean;
  hasDeny: boolean;
  hasLog: boolean;
  hasPass: boolean;
  inferredStatuses?: InferredStatus[];
}

// What happens to traffic that no rule decides. `pass` means the policy leaves
// it to later policies and tiers (ClusterNetworkPolicy has no implicit deny).
export type EffectiveDefault = 'allow' | 'deny' | 'pass';

export interface PolicyNodeData {
  policySource: PolicySource;
  name: string;
  namespace?: string;
  kind: string;
  selector: string;
  tier: string;
  order?: number;
  namespaceSelector?: string;
  serviceAccountSelector?: string;
  ingressDefault: string;
  egressDefault: string;
  effectiveIngressDefault: EffectiveDefault;
  effectiveEgressDefault: EffectiveDefault;
  // Policy-level flags
  applyOnForward?: boolean;
  preDNAT?: boolean;
  doNotTrack?: boolean;
  // Index signature for React Flow compatibility
  [key: string]: unknown;
}

export interface RuleNodeData {
  category: RuleCategory;
  label: string;
  direction: 'ingress' | 'egress';
  groups: CategoryGroup;
  unmanaged?: boolean;
  // The policy has no rules for this direction and leaves its traffic to
  // later policies and tiers instead of allowing it
  unmanagedPassesOn?: boolean;
  // Index signature for React Flow compatibility
  [key: string]: unknown;
}

export interface PolicyEdgeData {
  action: RuleAction;
  rules: RuleDetail[];
  category: RuleCategory;
  // Index signature for React Flow compatibility
  [key: string]: unknown;
}
