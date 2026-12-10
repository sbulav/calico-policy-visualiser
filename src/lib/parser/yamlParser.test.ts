import { describe, it, expect } from 'vitest';
import { parseYaml } from './yamlParser';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MINIMAL_NP = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: default
spec:
  selector: all()
  types:
  - Ingress`;

const MINIMAL_GNP = `apiVersion: projectcalico.org/v3
kind: GlobalNetworkPolicy
metadata:
  name: test-global-policy
spec:
  selector: all()
  types:
  - Ingress
  - Egress`;

// ---------------------------------------------------------------------------
// Error cases
// ---------------------------------------------------------------------------

describe('parseYaml — error cases', () => {
  it('returns error for empty input', () => {
    const result = parseYaml('');
    expect(result.policy).toBeNull();
    expect(result.error).toBe('Empty YAML input');
  });

  it('returns error for whitespace-only input', () => {
    const result = parseYaml('   \n\n  ');
    expect(result.policy).toBeNull();
    expect(result.error).toBe('Empty YAML input');
  });

  it('returns error for invalid YAML syntax', () => {
    const result = parseYaml('{{invalid: yaml::');
    expect(result.policy).toBeNull();
    expect(result.error).toBeTruthy();
  });

  it('returns error when YAML parses to a scalar', () => {
    const result = parseYaml('just a string');
    expect(result.policy).toBeNull();
    expect(result.error).toBe('YAML did not parse to an object');
  });

  it('returns error for wrong apiVersion', () => {
    const yaml = `apiVersion: v1
kind: NetworkPolicy
metadata:
  name: test
spec:
  selector: all()`;
    const result = parseYaml(yaml);
    expect(result.policy).toBeNull();
    expect(result.error).toContain('Unsupported apiVersion');
  });

  it('returns error for unsupported kind', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: ClusterNetworkPolicy
metadata:
  name: test
spec:
  selector: all()`;
    const result = parseYaml(yaml);
    expect(result.policy).toBeNull();
    expect(result.error).toContain('Unsupported kind');
  });

  it('returns error when metadata.name is missing', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  namespace: default
spec:
  selector: all()`;
    const result = parseYaml(yaml);
    expect(result.policy).toBeNull();
    expect(result.error).toBe('Missing metadata.name');
  });

  it('returns error when spec is missing', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test`;
    const result = parseYaml(yaml);
    expect(result.policy).toBeNull();
    expect(result.error).toBe('Missing spec');
  });
});

// ---------------------------------------------------------------------------
// Successful parsing — NetworkPolicy
// ---------------------------------------------------------------------------

describe('parseYaml — NetworkPolicy', () => {
  it('parses a minimal NetworkPolicy', () => {
    const result = parseYaml(MINIMAL_NP);
    expect(result.error).toBeNull();
    expect(result.policy).toBeTruthy();
    const p = result.policy!;
    expect(p.kind).toBe('NetworkPolicy');
    expect(p.name).toBe('test-policy');
    expect(p.namespace).toBe('default');
    expect(p.selector).toBe('all()');
    expect(p.tier).toBe('default');
    expect(p.types).toEqual(['Ingress']);
    expect(p.ingressRules).toEqual([]);
    expect(p.egressRules).toEqual([]);
  });

  it('resolves ingress and egress rules', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: multi-rule
  namespace: prod
spec:
  selector: app == 'web'
  types:
  - Ingress
  - Egress
  ingress:
  - action: Allow
    protocol: TCP
    source:
      selector: app == 'api'
    destination:
      ports:
      - 80
      - 443
  - action: Deny
    source:
      nets:
      - 0.0.0.0/0
  egress:
  - action: Allow
    destination:
      nets:
      - 10.0.0.0/8
      ports:
      - 53
    protocol: UDP`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const p = result.policy!;

    expect(p.types).toEqual(['Ingress', 'Egress']);
    expect(p.ingressRules).toHaveLength(2);
    expect(p.egressRules).toHaveLength(1);

    // Ingress rule details
    expect(p.ingressRules[0].action).toBe('Allow');
    expect(p.ingressRules[0].protocol).toBe('TCP');
    expect(p.ingressRules[0].source?.selector).toBe("app == 'api'");
    expect(p.ingressRules[0].destination?.ports).toEqual([80, 443]);

    expect(p.ingressRules[1].action).toBe('Deny');
    expect(p.ingressRules[1].source?.nets).toEqual(['0.0.0.0/0']);

    // Egress rule details
    expect(p.egressRules[0].action).toBe('Allow');
    expect(p.egressRules[0].protocol).toBe('UDP');
    expect(p.egressRules[0].destination?.nets).toEqual(['10.0.0.0/8']);
    expect(p.egressRules[0].destination?.ports).toEqual([53]);
  });

  it('uses custom tier and order', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: tiered-policy
  namespace: default
spec:
  tier: security
  order: 100
  selector: all()
  types:
  - Ingress`;

    const result = parseYaml(yaml);
    const p = result.policy!;
    expect(p.tier).toBe('security');
    expect(p.order).toBe(100);
  });

  it('sets namespaceSelector and serviceAccountSelector', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: ns-sa-policy
  namespace: default
spec:
  selector: all()
  namespaceSelector: env == 'prod'
  serviceAccountSelector: role == 'admin'
  types:
  - Ingress`;

    const result = parseYaml(yaml);
    const p = result.policy!;
    expect(p.namespaceSelector).toBe("env == 'prod'");
    expect(p.serviceAccountSelector).toBe("role == 'admin'");
  });
});

// ---------------------------------------------------------------------------
// Successful parsing — GlobalNetworkPolicy
// ---------------------------------------------------------------------------

describe('parseYaml — GlobalNetworkPolicy', () => {
  it('parses a minimal GlobalNetworkPolicy', () => {
    const result = parseYaml(MINIMAL_GNP);
    expect(result.error).toBeNull();
    const p = result.policy!;
    expect(p.kind).toBe('GlobalNetworkPolicy');
    expect(p.name).toBe('test-global-policy');
    expect(p.namespace).toBeUndefined();
    expect(p.types).toEqual(['Ingress', 'Egress']);
  });
});

// ---------------------------------------------------------------------------
// Type inference
// ---------------------------------------------------------------------------

describe('parseYaml — type inference', () => {
  it('infers Ingress when only ingress rules are present and types is omitted', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: infer-ingress
  namespace: default
spec:
  selector: all()
  ingress:
  - action: Allow`;

    const result = parseYaml(yaml);
    expect(result.policy!.types).toEqual(['Ingress']);
  });

  it('infers Egress when only egress rules are present and types is omitted', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: infer-egress
  namespace: default
spec:
  selector: all()
  egress:
  - action: Allow`;

    const result = parseYaml(yaml);
    expect(result.policy!.types).toEqual(['Egress']);
  });

  it('infers both types when ingress and egress rules are present', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: infer-both
  namespace: default
spec:
  selector: all()
  ingress:
  - action: Allow
  egress:
  - action: Allow`;

    const result = parseYaml(yaml);
    expect(result.policy!.types).toEqual(['Ingress', 'Egress']);
  });

  it('defaults to Ingress when no rules and no types', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: no-rules
  namespace: default
spec:
  selector: all()`;

    const result = parseYaml(yaml);
    expect(result.policy!.types).toEqual(['Ingress']);
  });
});

// ---------------------------------------------------------------------------
// Default behavior
// ---------------------------------------------------------------------------

describe('parseYaml — default behavior', () => {
  it('sets deny default for managed direction with rules', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: with-ingress
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    source:
      selector: app == 'api'`;

    const result = parseYaml(yaml);
    const p = result.policy!;
    expect(p.ingressDefault).toBe('deny');
    expect(p.egressDefault).toBe('allow'); // Egress not in types
  });

  it('sets deny default for managed direction without rules', () => {
    const result = parseYaml(MINIMAL_NP);
    const p = result.policy!;
    // Ingress is in types but has no rules -> deny
    expect(p.ingressDefault).toBe('deny');
  });

  it('sets allow default for unmanaged direction', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: egress-only
  namespace: default
spec:
  selector: all()
  types:
  - Egress
  egress:
  - action: Allow`;

    const result = parseYaml(yaml);
    const p = result.policy!;
    expect(p.ingressDefault).toBe('allow'); // Ingress not in types
    expect(p.egressDefault).toBe('deny');
  });
});

// ---------------------------------------------------------------------------
// ruleLineRanges
// ---------------------------------------------------------------------------

describe('parseYaml — ruleLineRanges', () => {
  it('returns ruleLineRanges for successful parse', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: line-test
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    source:
      selector: app == 'api'
  - action: Deny`;

    const result = parseYaml(yaml);
    expect(result.ruleLineRanges).toBeTruthy();
    expect(result.ruleLineRanges!.ingress).toHaveLength(2);
  });

  it('returns null ruleLineRanges on error', () => {
    const result = parseYaml('');
    expect(result.ruleLineRanges).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Complex policy features
// ---------------------------------------------------------------------------

describe('parseYaml — complex features', () => {
  it('parses HTTP match rules', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: http-policy
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    http:
      methods:
      - GET
      - POST
      paths:
      - exact: /api/v1/health
      - prefix: /api/v2/`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const rule = result.policy!.ingressRules[0];
    expect(rule.http?.methods).toEqual(['GET', 'POST']);
    expect(rule.http?.paths).toEqual([
      { exact: '/api/v1/health' },
      { prefix: '/api/v2/' },
    ]);
  });

  it('parses ICMP rules', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: icmp-policy
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    protocol: ICMP
    icmp:
      type: 8
      code: 0`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const rule = result.policy!.ingressRules[0];
    expect(rule.protocol).toBe('ICMP');
    expect(rule.icmp).toEqual({ type: 8, code: 0 });
  });

  it('parses notNets, notPorts, notSelector', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: negation-policy
  namespace: default
spec:
  selector: all()
  types:
  - Egress
  egress:
  - action: Allow
    destination:
      nets:
      - 10.0.0.0/8
      notNets:
      - 10.0.1.0/24
      ports:
      - 80
      notPorts:
      - 8080
      notSelector: app == 'db'`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const rule = result.policy!.egressRules[0];
    expect(rule.destination?.nets).toEqual(['10.0.0.0/8']);
    expect(rule.destination?.notNets).toEqual(['10.0.1.0/24']);
    expect(rule.destination?.ports).toEqual([80]);
    expect(rule.destination?.notPorts).toEqual([8080]);
    expect(rule.destination?.notSelector).toBe("app == 'db'");
  });

  it('parses serviceAccounts in rules', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: sa-policy
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    source:
      serviceAccounts:
        names:
        - coredns
        - default
        selector: role == 'dns'`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const rule = result.policy!.ingressRules[0];
    expect(rule.source?.serviceAccounts?.names).toEqual(['coredns', 'default']);
    expect(rule.source?.serviceAccounts?.selector).toBe("role == 'dns'");
  });

  it('parses services in rules', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: svc-policy
  namespace: default
spec:
  selector: all()
  types:
  - Egress
  egress:
  - action: Allow
    destination:
      services:
        name: kube-dns
        namespace: kube-system`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const rule = result.policy!.egressRules[0];
    expect(rule.destination?.services).toEqual({ name: 'kube-dns', namespace: 'kube-system' });
  });

  it('parses doNotTrack, preDNAT, applyOnForward', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: GlobalNetworkPolicy
metadata:
  name: host-policy
spec:
  selector: has(node-role.kubernetes.io/control-plane)
  doNotTrack: true
  preDNAT: true
  applyOnForward: true
  types:
  - Ingress
  ingress:
  - action: Allow
    protocol: TCP
    destination:
      ports:
      - 6443`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const p = result.policy!;
    expect(p.policySource).toBe('calico');
    if (p.policySource === 'calico') {
      expect(p.raw.spec.doNotTrack).toBe(true);
      expect(p.raw.spec.preDNAT).toBe(true);
      expect(p.raw.spec.applyOnForward).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Sample YAML from the project
// ---------------------------------------------------------------------------

describe('parseYaml — sample YAML files', () => {
  it('parses the embedded NetworkPolicy sample', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: allow-tcp-6379
  namespace: production
spec:
  selector: color == 'red'
  ingress:
    - action: Allow
      protocol: TCP
      source:
        selector: color == 'blue'
        namespaceSelector: shape == 'circle'
      destination:
        ports:
          - 6379`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const p = result.policy!;
    expect(p.name).toBe('allow-tcp-6379');
    expect(p.namespace).toBe('production');
    expect(p.ingressRules).toHaveLength(1);
    expect(p.ingressRules[0].source?.selector).toBe("color == 'blue'");
    expect(p.ingressRules[0].destination?.ports).toEqual([6379]);
  });

  it('parses the embedded GlobalNetworkPolicy sample', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: GlobalNetworkPolicy
metadata:
  name: ingress-k8s-masters
spec:
  selector: has(node-role.kubernetes.io/control-plane)
  ingress:
  - action: Allow
    protocol: TCP
    destination:
      ports:
      - 6443
  - action: Allow
    destination:
      nets:
      - 127.0.0.0/8
  - action: Allow
    protocol: TCP
    source:
      selector: has(node-role.kubernetes.io/control-plane)
    destination:
      ports:
      - 2380
      - 10250`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const p = result.policy!;
    expect(p.name).toBe('ingress-k8s-masters');
    expect(p.kind).toBe('GlobalNetworkPolicy');
    expect(p.ingressRules).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// Warnings — invalid ports and CIDRs
// ---------------------------------------------------------------------------

describe('parseYaml — warnings for invalid ports', () => {
  it('returns no warnings for valid ports', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: valid-ports
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    destination:
      ports:
      - 80
      - 443
      - "8080:9090"`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.warnings).toEqual([]);
  });

  it('warns about out-of-range port numbers', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: bad-ports
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    destination:
      ports:
      - 80
      - 99999`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy).not.toBeNull();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('99999');
    expect(result.warnings[0]).toContain('Ingress rule 1');
    expect(result.warnings[0]).toContain('out of range');
  });

  it('warns about invalid port ranges', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: bad-range
  namespace: default
spec:
  selector: all()
  types:
  - Egress
  egress:
  - action: Allow
    destination:
      ports:
      - "443:80"`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy).not.toBeNull();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('443:80');
    expect(result.warnings[0]).toContain('Egress rule 1');
  });

  it('warns about invalid notPorts', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: bad-not-ports
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    source:
      notPorts:
      - 70000`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('source notPort');
    expect(result.warnings[0]).toContain('70000');
  });
});

describe('parseYaml — warnings for invalid CIDRs', () => {
  it('returns no warnings for valid CIDRs', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: valid-cidrs
  namespace: default
spec:
  selector: all()
  types:
  - Egress
  egress:
  - action: Allow
    destination:
      nets:
      - 10.0.0.0/8
      - 0.0.0.0/0`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.warnings).toEqual([]);
  });

  it('warns about invalid CIDR notation', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: bad-cidr
  namespace: default
spec:
  selector: all()
  types:
  - Egress
  egress:
  - action: Allow
    destination:
      nets:
      - 999.0.0.1/8`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy).not.toBeNull();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('999.0.0.1/8');
    expect(result.warnings[0]).toContain('Egress rule 1');
    expect(result.warnings[0]).toContain('not valid CIDR');
  });

  it('warns about invalid prefix length', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: bad-prefix
  namespace: default
spec:
  selector: all()
  types:
  - Egress
  egress:
  - action: Allow
    destination:
      nets:
      - 10.0.0.0/33`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('10.0.0.0/33');
  });

  it('warns about invalid notNets', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: bad-not-nets
  namespace: default
spec:
  selector: all()
  types:
  - Egress
  egress:
  - action: Allow
    destination:
      notNets:
      - 300.0.0.0/8`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('destination notNet');
    expect(result.warnings[0]).toContain('300.0.0.0/8');
  });

  it('accumulates multiple warnings across rules', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: multi-warnings
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  - Egress
  ingress:
  - action: Allow
    destination:
      ports:
      - 99999
  egress:
  - action: Allow
    destination:
      nets:
      - 999.0.0.0/8`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy).not.toBeNull();
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toContain('Ingress');
    expect(result.warnings[1]).toContain('Egress');
  });

  it('returns empty warnings on error', () => {
    const result = parseYaml('');
    expect(result.warnings).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Sanitization — null values from incomplete YAML list items
// ---------------------------------------------------------------------------

describe('parseYaml — sanitization of null array elements', () => {
  it('filters null from nets when an incomplete list item is present', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: production
spec:
  selector: app == 'web'
  types:
  - Egress
  egress:
  - action: Allow
    destination:
      nets:
      - 0.0.0.0/0
      - `;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy).not.toBeNull();
    const nets = result.policy!.egressRules[0].destination?.nets;
    expect(nets).toEqual(['0.0.0.0/0']);
  });

  it('filters null from notNets', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: default
spec:
  selector: all()
  types:
  - Egress
  egress:
  - action: Allow
    destination:
      notNets:
      - 10.0.0.0/8
      - `;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const notNets = result.policy!.egressRules[0].destination?.notNets;
    expect(notNets).toEqual(['10.0.0.0/8']);
  });

  it('filters null from ports', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    destination:
      ports:
      - 80
      - `;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const ports = result.policy!.ingressRules[0].destination?.ports;
    expect(ports).toEqual([80]);
  });

  it('filters null from serviceAccounts.names', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    source:
      serviceAccounts:
        names:
        - coredns
        - `;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const names = result.policy!.ingressRules[0].source?.serviceAccounts?.names;
    expect(names).toEqual(['coredns']);
  });

  it('does not crash policyToGraph when nets contains only a null item', () => {
    // This is the exact scenario from the bug: user types `- ` after the last net
    // and deletes the previous value, leaving nets: [null]
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: production
spec:
  selector: app == 'web'
  types:
  - Egress
  egress:
  - action: Allow
    destination:
      nets:
      - `;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const nets = result.policy!.egressRules[0].destination?.nets;
    expect(nets).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Sanitization — selector fields as objects (React error #31 fix)
// ---------------------------------------------------------------------------

describe('parseYaml — sanitization of selector fields', () => {
  it('sanitizes namespaceSelector when it is an object instead of string', () => {
    // This is the exact bug: namespaceSelector as {namespace: foo} instead of string
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    source:
      namespaceSelector:
        namespace: production`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy).not.toBeNull();
    // namespaceSelector should be sanitized to undefined
    expect(result.policy!.ingressRules[0].source?.namespaceSelector).toBeUndefined();
    // Should have a warning about the malformed selector
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain('namespaceSelector should be a string');
  });

  it('sanitizes selector when it is an object instead of string', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    source:
      selector:
        app: web`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.ingressRules[0].source?.selector).toBeUndefined();
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain('selector should be a string');
  });

  it('sanitizes notSelector when it is an object', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: default
spec:
  selector: all()
  types:
  - Egress
  egress:
  - action: Allow
    destination:
      nets:
      - 10.0.0.0/8
      notSelector:
        app: db`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.egressRules[0].destination?.notSelector).toBeUndefined();
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain('notSelector should be a string');
  });

  it('sanitizes serviceAccounts.selector when it is an object', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: default
spec:
  selector: all()
  types:
  - Ingress
  ingress:
  - action: Allow
    source:
      serviceAccounts:
        selector:
          role: admin`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.ingressRules[0].source?.serviceAccounts?.selector).toBeUndefined();
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain('serviceAccounts.selector should be a string');
  });

  it('sanitizes policy-level selector when it is an object', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: default
spec:
  selector:
    app: web
  types:
  - Ingress`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    // Should fall back to 'all()' when selector is invalid
    expect(result.policy!.selector).toBe('all()');
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain('Policy selector should be a string');
  });

  it('sanitizes policy-level namespaceSelector when it is an object', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: GlobalNetworkPolicy
metadata:
  name: test-policy
spec:
  selector: all()
  namespaceSelector:
    environment: production
  types:
  - Ingress`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.namespaceSelector).toBeUndefined();
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain('Policy namespaceSelector should be a string');
  });

  it('sanitizes policy-level serviceAccountSelector when it is an object', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: default
spec:
  selector: all()
  serviceAccountSelector:
    role: admin
  types:
  - Ingress`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.serviceAccountSelector).toBeUndefined();
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain('Policy serviceAccountSelector should be a string');
  });

  it('accepts valid string selectors without warnings', () => {
    const yaml = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: test-policy
  namespace: default
spec:
  selector: app == 'web'
  namespaceSelector: env == 'prod'
  serviceAccountSelector: role == 'admin'
  types:
  - Ingress
  ingress:
  - action: Allow
    source:
      selector: app == 'api'
      namespaceSelector: "kubernetes.io/metadata.name == 'production'"
      serviceAccounts:
        selector: role == 'dns'
    destination:
      notSelector: app == 'db'`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.selector).toBe("app == 'web'");
    expect(result.policy!.namespaceSelector).toBe("env == 'prod'");
    expect(result.policy!.serviceAccountSelector).toBe("role == 'admin'");
    expect(result.policy!.ingressRules[0].source?.selector).toBe("app == 'api'");
    expect(result.policy!.ingressRules[0].source?.namespaceSelector).toBe("kubernetes.io/metadata.name == 'production'");
    expect(result.policy!.ingressRules[0].source?.serviceAccounts?.selector).toBe("role == 'dns'");
    expect(result.policy!.ingressRules[0].destination?.notSelector).toBe("app == 'db'");
    // No selector-related warnings
    const selectorWarnings = result.warnings.filter(w => w.includes('selector'));
    expect(selectorWarnings).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Kubernetes NetworkPolicy support
// ---------------------------------------------------------------------------

describe('parseYaml — Kubernetes NetworkPolicy', () => {
  it('detects and parses a minimal Kubernetes NetworkPolicy', () => {
    const yaml = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: k8s-minimal
  namespace: default
spec:
  podSelector: {}`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy).not.toBeNull();
    expect(result.policy!.policySource).toBe('kubernetes');
    expect(result.policy!.apiVersion).toBe('networking.k8s.io/v1');
    expect(result.policy!.types).toEqual(['Ingress']);
    expect(result.policy!.selector).toBe('all()');
  });

  it('applies Kubernetes policyTypes defaulting (ingress + egress when egress section exists)', () => {
    const yaml = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: k8s-default-types
spec:
  podSelector:
    matchLabels:
      app: web
  egress: []`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.types).toEqual(['Ingress', 'Egress']);
  });

  it('normalizes ipBlock.except to nets/notNets', () => {
    const yaml = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: k8s-ipblock
spec:
  podSelector: {}
  policyTypes:
    - Egress
  egress:
    - to:
        - ipBlock:
            cidr: 10.0.0.0/24
            except:
              - 10.0.0.10/32`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.egressRules).toHaveLength(1);
    expect(result.policy!.egressRules[0].destination?.nets).toEqual(['10.0.0.0/24']);
    expect(result.policy!.egressRules[0].destination?.notNets).toEqual(['10.0.0.10/32']);
  });

  it('supports namespaceSelector + podSelector in the same peer', () => {
    const yaml = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: k8s-peer-and
spec:
  podSelector: {}
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              team: web
          podSelector:
            matchLabels:
              app: frontend`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    const rule = result.policy!.ingressRules[0];
    expect(rule.source?.namespaceSelector).toContain("team == 'web'");
    expect(rule.source?.selector).toContain("app == 'frontend'");
  });

  it('normalizes endPort as a range', () => {
    const yaml = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: k8s-endport
spec:
  podSelector: {}
  policyTypes:
    - Egress
  egress:
    - ports:
        - protocol: TCP
          port: 32000
          endPort: 32768`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.egressRules[0].protocol).toBe('TCP');
    expect(result.policy!.egressRules[0].destination?.ports).toEqual(['32000:32768']);
  });

  it('supports named ports', () => {
    const yaml = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: k8s-named-port
spec:
  podSelector: {}
  ingress:
    - ports:
        - protocol: TCP
          port: http`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.ingressRules[0].destination?.ports).toEqual(['http']);
  });

  it('multi-peer + multi-port ingress: one rule per peer, all ports on each rule (not a cross-product)', () => {
    // K8s semantics: peers are ORed, ports are ORed independently.
    // 2 peers × 2 ports must produce 2 rules (one per peer), each carrying both ports —
    // NOT 4 rules (which would be the wrong cross-product).
    const yaml = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: k8s-multi-peer-multi-port
spec:
  podSelector: {}
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: frontend
        - namespaceSelector:
            matchLabels:
              team: ops
      ports:
        - protocol: TCP
          port: 80
        - protocol: TCP
          port: 443`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    // Must produce exactly 2 rules — one per peer, NOT 4 (2×2 cross-product).
    expect(result.policy!.ingressRules).toHaveLength(2);

    for (const rule of result.policy!.ingressRules) {
      // Each rule must carry both ports.
      expect(rule.destination?.ports).toEqual([80, 443]);
      expect(rule.protocol).toBe('TCP');
    }

    // First rule: pod peer.
    expect(result.policy!.ingressRules[0].source?.selector).toContain("app == 'frontend'");
    // Second rule: namespace peer.
    expect(result.policy!.ingressRules[1].source?.namespaceSelector).toContain("team == 'ops'");
  });

  it('multi-peer + multi-port egress: one rule per peer, all ports on each rule (not a cross-product)', () => {
    const yaml = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: k8s-multi-peer-egress
spec:
  podSelector: {}
  policyTypes:
    - Egress
  egress:
    - to:
        - ipBlock:
            cidr: 10.0.0.0/8
        - podSelector:
            matchLabels:
              app: db
      ports:
        - protocol: TCP
          port: 5432
        - protocol: TCP
          port: 5433`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    // Must produce exactly 2 rules — one per peer.
    expect(result.policy!.egressRules).toHaveLength(2);

    for (const rule of result.policy!.egressRules) {
      expect(rule.destination?.ports).toEqual([5432, 5433]);
      expect(rule.protocol).toBe('TCP');
    }

    // First rule: ipBlock peer.
    expect(result.policy!.egressRules[0].destination?.nets).toEqual(['10.0.0.0/8']);
    // Second rule: pod selector peer.
    expect(result.policy!.egressRules[1].destination?.selector).toContain("app == 'db'");
  });

  it('allow-from-same-namespace: empty podSelector peer matches all pods in same namespace', () => {
    const yaml = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: k8s-same-ns
  namespace: production
spec:
  podSelector: {}
  ingress:
    - from:
        - podSelector: {}`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.ingressRules).toHaveLength(1);
    // Empty podSelector = all pods in the same namespace.
    expect(result.policy!.ingressRules[0].source?.selector).toBe('all()');
  });

  it('ruleLineRanges is non-null for a K8s policy with ingress and egress rules', () => {
    const yaml = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: k8s-line-ranges
spec:
  podSelector: {}
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: web
  egress:
    - to:
        - ipBlock:
            cidr: 10.0.0.0/8`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    // ruleLineRanges must be populated (not null) so editor highlighting is attempted.
    expect(result.ruleLineRanges).not.toBeNull();
  });
});

describe('parseYaml — ClusterNetworkPolicy', () => {
  it('detects and parses a minimal ClusterNetworkPolicy', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: cluster-wide-deny-example
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.policySource).toBe('clusterNetworkPolicy');
    expect(result.policy!.kind).toBe('ClusterNetworkPolicy');
    expect(result.policy!.name).toBe('cluster-wide-deny-example');
    expect(result.policy!.namespace).toBeUndefined();
    expect(result.policy!.tier).toBe('Admin');
    expect(result.policy!.order).toBe(10);
  });

  it('parses both the v1beta1 and v1alpha2 apiVersions and keeps the one given', () => {
    for (const apiVersion of ['policy.networking.k8s.io/v1beta1', 'policy.networking.k8s.io/v1alpha2']) {
      const yaml = `apiVersion: ${apiVersion}
kind: ClusterNetworkPolicy
metadata:
  name: baseline
spec:
  tier: Baseline
  priority: 5
  subject:
    namespaces: {}
  ingress:
  - name: deny-all
    action: Deny
    from:
    - namespaces: {}`;

      const result = parseYaml(yaml);
      expect(result.error).toBeNull();
      expect(result.policy!.policySource).toBe('clusterNetworkPolicy');
      expect(result.policy!.apiVersion).toBe(apiVersion);
      expect(result.policy!.tier).toBe('Baseline');
      expect(result.policy!.ingressRules).toHaveLength(1);
    }
  });

  it('rejects an unknown ClusterNetworkPolicy apiVersion and lists the supported ones', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1
kind: ClusterNetworkPolicy
metadata:
  name: future
spec:
  tier: Admin
  priority: 1
  subject:
    namespaces: {}`;

    const result = parseYaml(yaml);
    expect(result.policy).toBeNull();
    expect(result.error).toContain('Unsupported apiVersion: "policy.networking.k8s.io/v1"');
    expect(result.error).toContain('"policy.networking.k8s.io/v1beta1"');
    expect(result.error).toContain('"policy.networking.k8s.io/v1alpha2"');
  });

  it('maps a namespaces subject to all pods in the selected namespaces', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: subject-namespaces
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces:
      matchLabels:
        kubernetes.io/metadata.name: sensitive-ns`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.selector).toBe('all()');
    expect(result.policy!.namespaceSelector).toBe("kubernetes.io/metadata.name == 'sensitive-ns'");
  });

  it('maps a pods subject to the pod selector within the selected namespaces', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: subject-pods
spec:
  tier: Baseline
  priority: 20
  subject:
    pods:
      namespaceSelector:
        matchLabels:
          env: prod
      podSelector:
        matchLabels:
          app: db`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.tier).toBe('Baseline');
    expect(result.policy!.selector).toBe("app == 'db'");
    expect(result.policy!.namespaceSelector).toBe("env == 'prod'");
  });

  it('normalizes an ingress Deny rule from all namespaces', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: cluster-wide-deny-example
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces:
      matchLabels:
        kubernetes.io/metadata.name: sensitive-ns
  ingress:
    - name: select-all-deny-all
      action: Deny
      from:
        - namespaces: {}`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.types).toEqual(['Ingress']);
    expect(result.policy!.ingressRules).toEqual([
      { action: 'Deny', source: { namespaceSelector: 'all()' } },
    ]);
    expect(result.policy!.egressRules).toEqual([]);
  });

  it('normalizes an egress Pass rule to pods in selected namespaces', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: pub-svc-delegate-example
spec:
  tier: Admin
  priority: 20
  subject:
    namespaces: {}
  egress:
    - action: Pass
      to:
        - pods:
            namespaceSelector:
              matchLabels:
                kubernetes.io/metadata.name: bar-ns-1
            podSelector:
              matchLabels:
                app: svc-pub`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.types).toEqual(['Egress']);
    expect(result.policy!.ingressRules).toEqual([]);
    expect(result.policy!.egressRules).toEqual([
      {
        action: 'Pass',
        destination: {
          selector: "app == 'svc-pub'",
          namespaceSelector: "kubernetes.io/metadata.name == 'bar-ns-1'",
        },
      },
    ]);
  });

  it('splits egress protocols into one rule per protocol', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: egress-protocols
spec:
  tier: Admin
  priority: 20
  subject:
    namespaces: {}
  egress:
    - action: Accept
      to:
        - namespaces:
            matchLabels:
              team: dns
      protocols:
        - tcp:
            destinationPort:
              number: 8080
        - destinationNamedPort: web-alt
        - udp:
            destinationPort:
              number: 53
        - tcp:
            destinationPort:
              range:
                start: 9000
                end: 9100`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.egressRules).toEqual([
      {
        action: 'Allow',
        protocol: 'TCP',
        destination: { namespaceSelector: "team == 'dns'", ports: [8080, '9000:9100'] },
      },
      {
        action: 'Allow',
        destination: { namespaceSelector: "team == 'dns'", ports: ['web-alt'] },
      },
      {
        action: 'Allow',
        protocol: 'UDP',
        destination: { namespaceSelector: "team == 'dns'", ports: [53] },
      },
    ]);
  });

  it('applies ingress protocols to destination ports and treats a protocol without a port as all ports', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: ingress-protocols
spec:
  tier: Baseline
  priority: 5
  subject:
    namespaces: {}
  ingress:
    - action: Accept
      from:
        - namespaces:
            matchLabels:
              team: monitoring
      protocols:
        - tcp:
            destinationPort:
              number: 443
        - udp: {}
        - udp:
            destinationPort:
              number: 53`;

    const result = parseYaml(yaml);
    expect(result.error).toBeNull();
    expect(result.policy!.ingressRules).toEqual([
      {
        action: 'Allow',
        protocol: 'TCP',
        source: { namespaceSelector: "team == 'monitoring'" },
        destination: { ports: [443] },
      },
      {
        action: 'Allow',
        protocol: 'UDP',
        source: { namespaceSelector: "team == 'monitoring'" },
      },
    ]);
  });

  it('maps an egress networks peer to CIDR nets', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: deny-private-ranges
spec:
  tier: Baseline
  priority: 50
  subject:
    namespaces: {}
  egress:
    - action: Deny
      to:
        - networks:
            - 10.0.0.0/8
            - 192.168.0.0/16
`;
    const result = parseYaml(yaml);

    expect(result.error).toBeNull();
    expect(result.policy!.egressRules).toEqual([
      { action: 'Deny', destination: { nets: ['10.0.0.0/8', '192.168.0.0/16'] } },
    ]);
  });

  it('maps an egress domainNames peer to destination domains', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: allow-k8s-io
spec:
  tier: Admin
  priority: 20
  subject:
    namespaces: {}
  egress:
    - action: Accept
      to:
        - domainNames:
            - kubernetes.io
            - "*.kubernetes.io"
`;
    const result = parseYaml(yaml);

    expect(result.error).toBeNull();
    expect(result.policy!.egressRules).toEqual([
      { action: 'Allow', destination: { domains: ['kubernetes.io', '*.kubernetes.io'] } },
    ]);
  });

  it('maps an egress nodes peer to a node selector', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: allow-control-plane-nodes
spec:
  tier: Admin
  priority: 30
  subject:
    namespaces: {}
  egress:
    - action: Accept
      to:
        - nodes:
            matchExpressions:
              - key: node-role.kubernetes.io/control-plane
                operator: Exists
      protocols:
        - tcp:
            destinationPort:
              number: 6443
`;
    const result = parseYaml(yaml);

    expect(result.error).toBeNull();
    expect(result.policy!.egressRules).toEqual([
      {
        action: 'Allow',
        protocol: 'TCP',
        destination: { nodeSelector: 'has(node-role.kubernetes.io/control-plane)', ports: [6443] },
      },
    ]);
  });

  it('has no implicit deny: unmatched traffic passes on, a direction without rules is unaffected', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: ingress-only
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  ingress:
    - action: Deny
      from:
        - namespaces:
            matchLabels:
              tenant: untrusted
`;
    const result = parseYaml(yaml);

    expect(result.error).toBeNull();
    expect(result.policy!.ingressDefault).toBe('pass');
    // No egress rules: the policy makes no egress decision either
    expect(result.policy!.egressDefault).toBe('pass');
  });

  it('rejects other kinds under the ClusterNetworkPolicy apiVersion', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: AdminNetworkPolicy
metadata:
  name: legacy
spec:
  priority: 10
  subject:
    namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy).toBeNull();
    expect(result.error).toBe(
      'Unsupported kind: "AdminNetworkPolicy". policy.networking.k8s.io/v1alpha2 supports "ClusterNetworkPolicy" only',
    );
  });

  it('reports a missing metadata.name', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy).toBeNull();
    expect(result.error).toBe('Missing metadata.name');
  });

  it('reports a metadata.name that is not a string', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: {app: web}
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy).toBeNull();
    expect(result.error).toBe('metadata.name must be a string');
  });

  it('rejects a tier other than Admin or Baseline', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: bad-tier
spec:
  tier: Platform
  priority: 10
  subject:
    namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy).toBeNull();
    expect(result.error).toBe('Invalid spec.tier: "Platform". Expected "Admin" or "Baseline"');
  });

  it('requires spec.tier', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: no-tier
spec:
  priority: 10
  subject:
    namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy).toBeNull();
    expect(result.error).toBe('Missing spec.tier. Expected "Admin" or "Baseline"');
  });

  it('ignores a rule with an unknown action and warns about it', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: bad-action
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  ingress:
    - action: Allow
      from:
        - namespaces: {}
    - action: Deny
      from:
        - namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy?.ingressRules).toEqual([
      { action: 'Deny', source: { namespaceSelector: 'all()' }, destination: undefined },
    ]);
    expect(result.warnings).toEqual([
      'Ingress rule 1: unknown action "Allow" (expected "Accept", "Deny" or "Pass"); rule ignored',
    ]);
  });

  it('ignores an egress rule without an action and warns about it', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: no-action
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  egress:
    - action: Accept
      to:
        - namespaces: {}
    - to:
        - networks:
            - 0.0.0.0/0
`;
    const result = parseYaml(yaml);

    expect(result.policy?.egressRules).toEqual([
      { action: 'Allow', destination: { namespaceSelector: 'all()' } },
    ]);
    expect(result.warnings).toEqual([
      'Egress rule 2: missing action (expected "Accept", "Deny" or "Pass"); rule ignored',
    ]);
  });

  it('points every rule expanded from one YAML rule at that YAML rule\'s lines', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: ranges
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  ingress:
    - action: Accept
      from:
        - namespaces: {}
        - pods:
            namespaceSelector: {}
            podSelector: {}
      protocols:
        - tcp:
            destinationPort:
              number: 80
        - udp:
            destinationPort:
              number: 53
    - action: Deny
      from:
        - namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy?.ingressRules).toHaveLength(5);
    expect(result.ruleLineRanges?.ingress).toEqual([
      { startLine: 11, endLine: 23 },
      { startLine: 11, endLine: 23 },
      { startLine: 11, endLine: 23 },
      { startLine: 11, endLine: 23 },
      { startLine: 24, endLine: 26 },
    ]);
  });

  it('reports bad ports and CIDRs once, against the YAML rule they were written in', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: bad-values
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  egress:
    - action: Accept
      to:
        - namespaces: {}
        - pods:
            namespaceSelector: {}
            podSelector: {}
    - action: Deny
      to:
        - networks:
            - 10.0.0.0/33
      protocols:
        - tcp:
            destinationPort:
              number: 70000
        - udp:
            destinationPort:
              number: 53
`;
    const result = parseYaml(yaml);

    expect(result.policy?.egressRules).toHaveLength(4);
    expect(result.warnings).toEqual([
      'Egress rule 2: destination port 70000 is out of range (0–65535)',
      'Egress rule 2: destination net "10.0.0.0/33" is not valid CIDR notation (expected x.x.x.x/0-32)',
    ]);
  });

  it('ignores an egress-only peer type in an ingress rule and warns about it', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: ingress-networks
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  ingress:
    - action: Accept
      from:
        - networks:
            - 10.0.0.0/8
        - namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy?.ingressRules).toEqual([
      { action: 'Allow', source: { namespaceSelector: 'all()' }, destination: undefined },
    ]);
    expect(result.warnings).toEqual([
      'Ingress rule 1: peer 1 uses "networks", which is only valid in egress rules; peer ignored',
    ]);
  });

  it('skips unfinished rules and peers instead of failing while the policy is being typed', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: half-typed
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  egress:
    -
    - action: Accept
      to:
        -
        - namespaces:
        - namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.error).toBeNull();
    expect(result.policy?.egressRules).toEqual([
      { action: 'Allow', destination: { namespaceSelector: 'all()' } },
    ]);
    expect(result.warnings).toEqual([
      'Egress rule 1: missing action (expected "Accept", "Deny" or "Pass"); rule ignored',
      'Egress rule 2: peer 1 has no peer type (expected one of namespaces, pods, nodes, networks, domainNames); peer ignored',
      'Egress rule 2: peer 2 has no peer type (expected one of namespaces, pods, nodes, networks, domainNames); peer ignored',
    ]);
  });

  it('treats a selector omitted from a pods peer as matching everything', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: pods-defaults
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  ingress:
    - action: Accept
      from:
        - pods:
            podSelector:
              matchLabels:
                app: db
        - pods: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy?.ingressRules).toEqual([
      { action: 'Allow', source: { selector: "app == 'db'", namespaceSelector: 'all()' }, destination: undefined },
      { action: 'Allow', source: { selector: 'all()', namespaceSelector: 'all()' }, destination: undefined },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('warns when the required priority or subject is missing', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: bare
spec:
  tier: Baseline
`;
    const result = parseYaml(yaml);

    expect(result.error).toBeNull();
    expect(result.policy?.selector).toBe('all()');
    expect(result.warnings).toEqual([
      'Missing spec.priority (expected an integer from 0 to 1000)',
      'Missing spec.subject (expected "namespaces" or "pods"); shown as applying to every pod',
    ]);
  });

  it('warns when the priority is outside 0–1000', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: too-low-priority
spec:
  tier: Admin
  priority: 1001
  subject:
    pods:
      podSelector:
        matchLabels:
          app: web
`;
    const result = parseYaml(yaml);

    expect(result.policy?.order).toBe(1001);
    expect(result.policy?.selector).toBe("app == 'web'");
    expect(result.policy?.namespaceSelector).toBe('all()');
    expect(result.warnings).toEqual([
      'Invalid spec.priority: 1001 (expected an integer from 0 to 1000)',
    ]);
  });

  it('drops empty entries from networks and domainNames lists', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: half-typed-lists
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  egress:
    - action: Accept
      to:
        - networks:
            -
            - 10.0.0.0/8
        - domainNames:
            -
            - example.com
`;
    const result = parseYaml(yaml);

    expect(result.error).toBeNull();
    expect(result.policy?.egressRules).toEqual([
      { action: 'Allow', destination: { nets: ['10.0.0.0/8'] } },
      { action: 'Allow', destination: { domains: ['example.com'] } },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('ignores a networks or domainNames peer with no usable entries instead of matching everything', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: empty-lists
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  egress:
    - action: Accept
      to:
        - networks: []
        - domainNames: [null, ""]
        - networks: 10.0.0.0/8
        - namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.error).toBeNull();
    expect(result.policy?.egressRules).toEqual([
      { action: 'Allow', destination: { namespaceSelector: 'all()' } },
    ]);
    expect(result.warnings).toEqual([
      'Egress rule 1: peer 1 has an empty "networks" list; peer ignored',
      'Egress rule 1: peer 2 has an empty "domainNames" list; peer ignored',
      'Egress rule 1: peer 3 has a "networks" value that is not a list; peer ignored',
    ]);
  });

  it('warns about a rule with no peers', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: no-peers
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  ingress:
    - action: Deny
  egress:
    - action: Deny
      to: []
`;
    const result = parseYaml(yaml);

    expect(result.error).toBeNull();
    expect(result.policy?.ingressRules).toEqual([]);
    expect(result.policy?.egressRules).toEqual([]);
    expect(result.warnings).toEqual([
      'Ingress rule 1: missing "from" peers; rule ignored',
      'Egress rule 1: missing "to" peers; rule ignored',
    ]);
  });

  it('uses the first peer type and warns when a peer sets several', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: multi-field-peer
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  egress:
    - action: Deny
      to:
        - networks:
            - 10.0.0.0/8
          namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy?.egressRules).toEqual([
      { action: 'Deny', destination: { nets: ['10.0.0.0/8'] } },
    ]);
    expect(result.warnings).toEqual([
      'Egress rule 1: peer 1 sets several peer types (networks, namespaces); only one is allowed, showing "networks"',
    ]);
  });

  it('ignores a peer whose selector is not a label selector instead of matching everything', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: bad-selectors
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  egress:
    - action: Deny
      to:
        - pods: web
        - pods:
            podSelector: web
        - nodes: [worker]
        - namespaces: prod
        - namespaces: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy?.egressRules).toEqual([
      { action: 'Deny', destination: { namespaceSelector: 'all()' } },
    ]);
    expect(result.warnings).toEqual([
      'Egress rule 1: peer 1 "pods" is not a label selector; peer ignored',
      'Egress rule 1: peer 2 "pods.podSelector" is not a label selector; peer ignored',
      'Egress rule 1: peer 3 "nodes" is not a label selector; peer ignored',
      'Egress rule 1: peer 4 "namespaces" is not a label selector; peer ignored',
    ]);
  });

  it('warns about a subject that is not a label selector or sets both namespaces and pods', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: bad-subject
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: prod
    pods:
      podSelector:
        matchLabels:
          app: web
`;
    const result = parseYaml(yaml);

    expect(result.policy?.selector).toBe("app == 'web'");
    expect(result.warnings).toEqual([
      'spec.subject sets both "namespaces" and "pods"; only one is allowed, showing "pods"',
    ]);

    const badPods = parseYaml(yaml.replace(/ {4}pods:\n[\s\S]*$/, '').replace('namespaces: prod', 'pods: web'));
    expect(badPods.policy?.selector).toBe('all()');
    expect(badPods.warnings).toEqual([
      'spec.subject.pods is not a label selector; shown as applying to every pod',
    ]);
  });

  it('ignores malformed protocol entries with a warning instead of throwing or widening the rule', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: bad-protocols
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  egress:
    - action: Deny
      to:
        - namespaces: {}
      protocols:
        - destinationNamedPort: null
        - destinationNamedPort: {name: web}
        - TCP:
            destinationPort:
              number: 22
        - tcp:
            destinationPort:
              Number: 443
        - tcp:
            destinationPort:
              number: null
        - tcp:
            destinationPort:
              number: "abc"
        - tcp:
            destinationPort:
              range:
                start: 9000
        - tcp: 443
        - null
        - udp:
            destinationPort:
              number: 53
`;
    const result = parseYaml(yaml);

    expect(result.error).toBeNull();
    expect(result.policy?.egressRules).toEqual([
      { action: 'Deny', protocol: 'UDP', destination: { namespaceSelector: 'all()', ports: [53] } },
    ]);
    expect(result.warnings).toEqual([
      'Egress rule 1: protocols entry 1 has a "destinationNamedPort" that is not a port name; entry ignored',
      'Egress rule 1: protocols entry 2 has a "destinationNamedPort" that is not a port name; entry ignored',
      'Egress rule 1: protocols entry 3 has unknown field "TCP" (expected "tcp", "udp", "sctp" or "destinationNamedPort"); entry ignored',
      'Egress rule 1: protocols entry 4 "tcp.destinationPort" sets neither "number" nor "range"; entry ignored',
      'Egress rule 1: protocols entry 5 "tcp.destinationPort.number" is not a port number; entry ignored',
      'Egress rule 1: protocols entry 6 "tcp.destinationPort.number" is not a port number; entry ignored',
      'Egress rule 1: protocols entry 7 "tcp.destinationPort.range" needs numeric "start" and "end"; entry ignored',
      'Egress rule 1: protocols entry 8 "tcp" is not a mapping; entry ignored',
      'Egress rule 1: protocols entry 9 is empty; entry ignored',
    ]);
  });

  it('ignores a rule whose protocols are all unusable or not a list', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: no-protocols
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  egress:
    - action: Accept
      to:
        - namespaces: {}
      protocols: [{}]
    - action: Accept
      to:
        - namespaces: {}
      protocols:
        tcp: {}
`;
    const result = parseYaml(yaml);

    expect(result.policy?.egressRules).toEqual([]);
    expect(result.warnings).toEqual([
      'Egress rule 1: protocols entry 1 is empty; entry ignored',
      'Egress rule 1: no usable "protocols" entries; rule ignored',
      'Egress rule 2: "protocols" is not a list; rule ignored',
    ]);
  });

  it('warns about port values and combinations the API rejects', () => {
    const yaml = `apiVersion: policy.networking.k8s.io/v1alpha2
kind: ClusterNetworkPolicy
metadata:
  name: port-rules
spec:
  tier: Admin
  priority: 10
  subject:
    namespaces: {}
  egress:
    - action: Deny
      to:
        - networks: [10.0.0.0/8]
        - domainNames: [example.com]
      protocols:
        - tcp:
            destinationPort:
              number: 0
        - tcp:
            destinationPort:
              range:
                start: 9000
                end: 9000
        - destinationNamedPort: http
        - {udp: {}, sctp: {}}
`;
    const result = parseYaml(yaml);

    expect(result.policy?.egressRules).toHaveLength(8);
    expect(result.warnings).toEqual([
      'Egress rule 1: protocols entry 1 port 0 is not allowed (expected 1–65535)',
      'Egress rule 1: protocols entry 2 range start 9000 must be less than end 9000',
      'Egress rule 1: protocols entry 4 sets several protocols (udp, sctp); only one is allowed',
      'Egress rule 1: peer 1 uses "destinationNamedPort", which only applies to pod peers',
      'Egress rule 1: peer 2 uses "destinationNamedPort", which only applies to pod peers',
      'Egress rule 1: peer 2 "domainNames" is only allowed with action "Accept"',
    ]);
  });
});
