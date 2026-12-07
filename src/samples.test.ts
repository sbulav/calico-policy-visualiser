import { describe, it, expect } from 'vitest';
import { parseYaml } from './lib/parser/yamlParser';
import { SAMPLE_CATEGORIES, SAMPLE_POLICIES } from './samples';

describe('sample policies', () => {
  it('offers three ClusterNetworkPolicy examples under their own category', () => {
    expect(SAMPLE_CATEGORIES).toContain('Kubernetes ClusterNetworkPolicy');
    const ids = SAMPLE_POLICIES
      .filter(sample => sample.category === 'Kubernetes ClusterNetworkPolicy')
      .map(sample => sample.id);
    expect(ids).toEqual([
      'cnp-admin-cluster-guardrails',
      'cnp-admin-restrict-tenant-egress',
      'cnp-baseline-default-deny',
    ]);
  });

  it.each(SAMPLE_POLICIES.map(sample => [sample.id, sample] as const))(
    '%s parses without errors or warnings',
    (_id, sample) => {
      const result = parseYaml(sample.yaml);
      expect(result.error).toBeNull();
      expect(result.warnings).toEqual([]);
      expect(result.policy).not.toBeNull();
    },
  );

  it('reads the tier and priority of the Baseline example', () => {
    const sample = SAMPLE_POLICIES.find(candidate => candidate.id === 'cnp-baseline-default-deny');
    const { policy } = parseYaml(sample?.yaml ?? '');
    expect(policy?.policySource).toBe('clusterNetworkPolicy');
    expect(policy?.tier).toBe('Baseline');
    expect(policy?.order).toBe(100);
    expect(policy?.ingressRules.map(rule => rule.action)).toEqual(['Allow', 'Deny']);
  });
});
