export interface SamplePolicy {
  id: string;
  name: string;
  description: string;
  category: string;
  yaml: string;
}

/**
 * The policy the editor opens with. Kept apart from the example catalog
 * (`./index.ts`) so the first load does not download every example.
 */
export const DEFAULT_SAMPLE_POLICY: SamplePolicy = {
  id: 'default-deny-all',
  name: 'default-deny-all',
  description: 'Denies all ingress and egress traffic for pods in a namespace (zero-trust baseline).',
  category: 'Baseline / Zero Trust',
  yaml: `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: default-deny-all
  namespace: production
spec:
  selector: all()
  types:
    - Ingress
    - Egress`,
};
