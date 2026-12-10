import { memo, useCallback } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { InferredState, RuleDetail, RuleNodeData, SourceRange } from '../../../types/graph';
import type { RuleAction } from '../../../types/calico';
import { usePolicyDispatch } from '../../../context/usePolicyContext';
import { isValidPort, isValidCidr } from '../../../lib/ipUtils';

type RuleNodeComponentProps = NodeProps & { data: RuleNodeData };

const MAX_VISIBLE_PORTS = 3;
const MAX_VISIBLE_DOMAINS = 4;

// Card colours, icon and wording for each inferred state
const INFERRED_STATE_STYLES: Record<InferredState, { card: string; label: string; icon: string; text: string }> = {
  allowed: { card: 'bg-allow/5 border-allow/15 text-allow-fg/80', label: 'text-allow-fg/70', icon: '✅', text: 'allowed' },
  denied: { card: 'bg-deny/5 border-deny/15 text-deny-fg/80', label: 'text-deny-fg/70', icon: '❌', text: 'denied' },
  uncertain: { card: 'bg-tone-orange/5 border-tone-orange/15 text-tone-orange-fg/80', label: 'text-tone-orange-fg/70', icon: '\u{1F7E0}', text: 'likely' },
  passed: { card: 'bg-pass/5 border-pass/15 text-pass-fg/80', label: 'text-pass-fg/70', icon: '\u{1F535}', text: 'passed' },
};

function getCategoryIcon(category: string): string {
  switch (category) {
    case 'outsideCluster': return '\u{1F310}'; // globe
    case 'inNamespace': return '\u{1F4E6}'; // package
    case 'inCluster': return '\u{2601}'; // cloud
    default: return '\u{1F50C}'; // plug
  }
}

function getCategoryColors(category: string): { border: string; bg: string; headerBg: string; iconBg: string } {
  switch (category) {
    case 'outsideCluster':
      return {
        border: 'border-tone-orange/50',
        bg: 'bg-surface/90',
        headerBg: 'bg-tone-orange/15',
        iconBg: 'bg-tone-orange/20',
      };
    case 'inNamespace':
      return {
        border: 'border-tone-cyan/50',
        bg: 'bg-surface/90',
        headerBg: 'bg-tone-cyan/15',
        iconBg: 'bg-tone-cyan/20',
      };
    case 'inCluster':
      return {
        border: 'border-tone-purple/50',
        bg: 'bg-surface/90',
        headerBg: 'bg-tone-purple/15',
        iconBg: 'bg-tone-purple/20',
      };
    default:
      return {
        border: 'border-neutral/50',
        bg: 'bg-surface/90',
        headerBg: 'bg-neutral/15',
        iconBg: 'bg-neutral/20',
      };
  }
}

function getActionColors(action: RuleAction): { card: string; dot: string } {
  switch (action) {
    case 'Allow':
      return { card: 'bg-allow/8 border-allow/20 text-allow-fg-strong', dot: 'bg-allow-fg' };
    case 'Deny':
      return { card: 'bg-deny/8 border-deny/20 text-deny-fg-strong', dot: 'bg-deny-fg' };
    case 'Log':
      return { card: 'bg-log/8 border-log/20 text-log-fg-strong', dot: 'bg-log-fg' };
    case 'Pass':
      return { card: 'bg-pass/8 border-pass/20 text-pass-fg-strong', dot: 'bg-pass-fg' };
    default:
      return { card: 'bg-neutral/8 border-neutral/20 text-fg-soft', dot: 'bg-fg-muted' };
  }
}

/** Check whether a port string (as formatted by formatPort) represents a valid port. */
function isPortStringValid(portStr: string): boolean {
  // formatPort() converts numbers to strings, so try parsing back
  const asNum = Number(portStr);
  if (!Number.isNaN(asNum) && String(asNum) === portStr) {
    return isValidPort(asNum);
  }
  // String port — range "start:end" or named port
  return isValidPort(portStr);
}

/** Render a single port value, highlighted red if invalid. */
function PortValue({ port, baseClass }: { port: string; baseClass: string }) {
  const valid = isPortStringValid(port);
  if (valid) {
    return <span className={baseClass}>{port}</span>;
  }
  return (
    <span
      className="text-deny-fg font-semibold underline decoration-wavy decoration-deny-fg/60"
      title={`Invalid port: ${port}`}
    >
      {port}
    </span>
  );
}

/** Render ports with overflow hint. Shows up to MAX_VISIBLE_PORTS, then * with tooltip. */
function PortsDisplay({ ports, highlight }: { ports: string[]; highlight?: boolean }) {
  if (ports.length === 0) return null;

  const baseClass = highlight ? 'text-tone-orange-fg font-semibold' : 'opacity-75';

  if (ports.length <= MAX_VISIBLE_PORTS) {
    return (
      <span className="font-mono text-[0.625rem]">
        <span className={baseClass}>:</span>
        {ports.map((p, i) => (
          <span key={i}>
            {i > 0 && <span className={baseClass}>, </span>}
            <PortValue port={p} baseClass={baseClass} />
          </span>
        ))}
      </span>
    );
  }

  const visible = ports.slice(0, MAX_VISIBLE_PORTS);
  const allPortsText = ports.join('\n');

  return (
    <span className="font-mono text-[0.625rem]">
      <span className={baseClass}>:</span>
      {visible.map((p, i) => (
        <span key={i}>
          {i > 0 && <span className={baseClass}>, </span>}
          <PortValue port={p} baseClass={baseClass} />
        </span>
      ))}{' '}
      <span
        className="ports-hint text-[0.625rem]"
        data-tooltip={allPortsText}
        tabIndex={0}
        role="img"
        aria-label={`All ports: ${ports.join(', ')}`}
      >
        *
      </span>
    </span>
  );
}

/** Render a list of CIDRs inline, highlighting invalid ones in red. */
function CidrList({ cidrs, max }: { cidrs: string[]; max?: number }) {
  const limit = max ?? cidrs.length;
  const visible = cidrs.slice(0, limit);
  const overflow = cidrs.length - limit;
  return (
    <>
      {visible.map((cidr, i) => (
        <span key={i}>
          {i > 0 && ', '}
          {isValidCidr(cidr) ? (
            cidr
          ) : (
            <span
              className="text-deny-fg font-semibold underline decoration-wavy decoration-deny-fg/60"
              title={`Invalid CIDR: ${cidr}`}
            >
              {cidr}
            </span>
          )}
        </span>
      ))}
      {overflow > 0 && ` +${overflow} more`}
    </>
  );
}

/** A single CIDR entry card for Outside Cluster rules */
function CidrEntryCard({ cidr, action, protocol, ports, notNets, notPorts, oppositeLabel, oppositePorts, oppositeSelector, oppositeNets, sourceRange, onHover }: {
  cidr: string;
  action: RuleAction;
  protocol?: string;
  ports?: string[];
  notNets?: string[];
  notPorts?: string[];
  oppositeLabel?: string | null;
  oppositePorts?: string[];
  oppositeSelector?: string;
  oppositeNets?: string[];
  sourceRange?: SourceRange;
  onHover?: (range: SourceRange | null) => void;
}) {
  const colors = getActionColors(action);
  return (
    <div
      className={`text-[0.6875rem] px-2.5 py-1.5 rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-fg ${colors.card}`}
      tabIndex={sourceRange && onHover ? 0 : undefined}
      onMouseEnter={sourceRange && onHover ? () => onHover(sourceRange) : undefined}
      onMouseLeave={onHover ? () => onHover(null) : undefined}
      onFocus={sourceRange && onHover ? () => onHover(sourceRange) : undefined}
      onBlur={onHover ? () => onHover(null) : undefined}
    >
      {/* Top row: action dot + action label + CIDR ... protocol */}
      <div className="flex items-center gap-1.5">
        <span className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${colors.dot}`} />
        <span className="font-bold uppercase text-[0.625rem]">{action}</span>
        {isValidCidr(cidr) ? (
          <span className="font-mono text-[0.625rem] opacity-90 flex-1 truncate">{cidr}</span>
        ) : (
          <span
            className="font-mono text-[0.625rem] text-deny-fg font-semibold underline decoration-wavy decoration-deny-fg/60 flex-1 truncate"
            title={`Invalid CIDR: ${cidr}`}
          >
            {cidr}
          </span>
        )}
        {protocol && (
          <span className="font-mono text-[0.625rem] text-tone-orange-fg font-semibold shrink-0 ml-1">{protocol}</span>
        )}
      </div>

      {/* Bottom row: ports right-aligned, highlighted in orange */}
      {ports && ports.length > 0 && (
        <div className="flex justify-end mt-0.5">
          <PortsDisplay ports={ports} highlight />
        </div>
      )}

      {/* Opposite-side match criteria (dst: for ingress, src: for egress) */}
      {oppositeLabel && (oppositeNets || oppositeSelector || (oppositePorts && oppositePorts.length > 0)) && (
        <div className="font-mono text-[0.625rem] text-log-fg/70 pl-3 leading-snug mt-0.5">
          {oppositeNets && oppositeNets.length > 0 && (
            <div className="truncate">
              {oppositeLabel}: <CidrList cidrs={oppositeNets} max={3} />
            </div>
          )}
          {oppositeSelector && (
            <div className="truncate">{oppositeLabel}: {oppositeSelector}</div>
          )}
          {oppositePorts && oppositePorts.length > 0 && (
            <div className="flex items-center gap-1">
              <span>{oppositeLabel}:</span>
              <PortsDisplay ports={oppositePorts} highlight />
            </div>
          )}
        </div>
      )}

      {/* Negative matches */}
      {notNets && notNets.length > 0 && (
        <div className="font-mono text-[0.625rem] text-deny-fg/70 pl-3 leading-snug">
          NOT: <CidrList cidrs={notNets} />
        </div>
      )}
      {notPorts && notPorts.length > 0 && (
        <div className="font-mono text-[0.625rem] text-deny-fg/70 pl-3 leading-snug">
          NOT ports: {notPorts.join(', ')}
        </div>
      )}
    </div>
  );
}

/** Default rule card used for non-CIDR rules and non-outsideCluster categories */
function DefaultRuleCard({ rule, onHover }: { rule: RuleDetail; onHover?: (range: SourceRange | null) => void }) {
  const colors = getActionColors(rule.action);

  // Determine opposite-side ports, selector, and nets
  const oppositePorts = rule.dstPorts ?? rule.srcPorts;
  const oppositeSelector = rule.dstSelector ?? rule.srcSelector;
  const oppositeNets = rule.dstNets ?? rule.srcNets;
  const oppositeLabel = rule.dstPorts || rule.dstSelector || rule.dstNets ? 'dst' : rule.srcPorts || rule.srcSelector || rule.srcNets ? 'src' : null;

  return (
    <div
      className={`text-[0.6875rem] px-2.5 py-1.5 rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-fg ${colors.card}`}
      tabIndex={rule.sourceRange && onHover ? 0 : undefined}
      onMouseEnter={rule.sourceRange && onHover ? () => onHover(rule.sourceRange!) : undefined}
      onMouseLeave={onHover ? () => onHover(null) : undefined}
      onFocus={rule.sourceRange && onHover ? () => onHover(rule.sourceRange!) : undefined}
      onBlur={onHover ? () => onHover(null) : undefined}
    >
      {/* Top row: action dot + action label ... protocol (right-aligned, orange) */}
      <div className="flex items-center gap-1.5">
        <span className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${colors.dot}`} />
        <span className="font-bold uppercase text-[0.625rem]">{rule.action}</span>
        <span className="flex-1" />
        {rule.protocol && (
          <span className="font-mono text-[0.625rem] text-tone-orange-fg font-semibold shrink-0">{rule.protocol}</span>
        )}
      </div>

      {/* Ports row (right-aligned, highlighted orange) */}
      {rule.ports && rule.ports.length > 0 && (
        <div className="flex justify-end mt-0.5">
          <PortsDisplay ports={rule.ports} highlight />
        </div>
      )}

      {/* CIDRs (fallback for outsideCluster rules without nets — e.g., open entity) */}
      {rule.nets && rule.nets.length > 0 && (
        <div className="font-mono text-[0.625rem] opacity-70 pl-3 leading-snug">
          <CidrList cidrs={rule.nets} max={3} />
        </div>
      )}

      {/* Services */}
      {rule.services && (
        <div className="font-mono text-[0.625rem] text-fg-soft pl-3 leading-snug">
          svc: {rule.services.name} <span className="text-fg-muted">({rule.services.namespace})</span>
        </div>
      )}

      {/* Service Accounts */}
      {rule.serviceAccounts && (
        <div className="font-mono text-[0.625rem] text-tone-cyan-fg/70 pl-3 leading-snug">
          {rule.serviceAccounts.names && rule.serviceAccounts.names.map((name, j) => (
            <div key={j}>sa: {name}</div>
          ))}
          {rule.serviceAccounts.selector && (
            <div>sa selector: {rule.serviceAccounts.selector}</div>
          )}
        </div>
      )}

      {/* Domain names (ClusterNetworkPolicy) */}
      {rule.domains && rule.domains.length > 0 && (
        <div className="font-mono text-[0.625rem] opacity-70 pl-3 leading-snug break-all">
          {rule.domains.slice(0, MAX_VISIBLE_DOMAINS).map((domain, j) => (
            <div key={j}>{domain}</div>
          ))}
          {rule.domains.length > MAX_VISIBLE_DOMAINS && (
            <div title={rule.domains.join('\n')}>+{rule.domains.length - MAX_VISIBLE_DOMAINS} more</div>
          )}
        </div>
      )}

      {/* Node selector (ClusterNetworkPolicy) */}
      {rule.nodeSelector && (
        <div className="font-mono text-[0.625rem] opacity-70 pl-3 leading-snug truncate">
          nodes: {rule.nodeSelector}
        </div>
      )}

      {/* Selector */}
      {rule.selector && (
        <div className="font-mono text-[0.625rem] opacity-70 pl-3 leading-snug truncate">
          {rule.selector}
        </div>
      )}

      {/* Namespace selector */}
      {rule.namespaceSelector && (
        <div className="font-mono text-[0.625rem] opacity-70 pl-3 leading-snug truncate">
          ns: {rule.namespaceSelector}
        </div>
      )}

      {/* Opposite-side match criteria (dst: for ingress, src: for egress) */}
      {oppositeLabel && (oppositeNets || oppositeSelector || (oppositePorts && oppositePorts.length > 0)) && (
        <div className="font-mono text-[0.625rem] text-log-fg/70 pl-3 leading-snug mt-0.5">
          {oppositeNets && oppositeNets.length > 0 && (
            <div className="truncate">
              {oppositeLabel}: <CidrList cidrs={oppositeNets} max={3} />
            </div>
          )}
          {oppositeSelector && (
            <div className="truncate">{oppositeLabel}: {oppositeSelector}</div>
          )}
          {oppositePorts && oppositePorts.length > 0 && (
            <div className="flex items-center gap-1">
              <span>{oppositeLabel}:</span>
              <PortsDisplay ports={oppositePorts} highlight />
            </div>
          )}
        </div>
      )}

      {/* Negative matches */}
      {rule.notNets && rule.notNets.length > 0 && (
        <div className="font-mono text-[0.625rem] text-deny-fg/70 pl-3 leading-snug">
          NOT: <CidrList cidrs={rule.notNets} />
        </div>
      )}
      {rule.notPorts && rule.notPorts.length > 0 && (
        <div className="font-mono text-[0.625rem] text-deny-fg/70 pl-3 leading-snug">
          NOT ports: {rule.notPorts.join(', ')}
        </div>
      )}
    </div>
  );
}

/** Expand outsideCluster rules: each CIDR in a rule.nets becomes its own card */
function renderOutsideClusterRules(rules: RuleDetail[], onHover?: (range: SourceRange | null) => void) {
  const entries: { key: string; cidr: string; rule: RuleDetail }[] = [];
  const nonCidrRules: { key: string; rule: RuleDetail }[] = [];

  rules.forEach((rule, ruleIdx) => {
    if (rule.nets && rule.nets.length > 0) {
      rule.nets.forEach((cidr, cidrIdx) => {
        entries.push({
          key: `${ruleIdx}-cidr-${cidrIdx}`,
          cidr,
          rule,
        });
      });
    } else {
      // Rule classified as outsideCluster but has no nets (e.g., open entity)
      nonCidrRules.push({ key: `${ruleIdx}-nonet`, rule });
    }
  });

  return (
    <>
      {entries.map(({ key, cidr, rule }) => {
        const oppositePorts = rule.dstPorts ?? rule.srcPorts;
        const oppositeSelector = rule.dstSelector ?? rule.srcSelector;
        const oppositeNets = rule.dstNets ?? rule.srcNets;
        const oppositeLabel = rule.dstPorts || rule.dstSelector || rule.dstNets ? 'dst' : rule.srcPorts || rule.srcSelector || rule.srcNets ? 'src' : null;
        return (
          <CidrEntryCard
            key={key}
            cidr={cidr}
            action={rule.action}
            protocol={rule.protocol}
            ports={rule.ports}
            notNets={rule.notNets}
            notPorts={rule.notPorts}
            oppositeLabel={oppositeLabel}
            oppositePorts={oppositePorts}
            oppositeSelector={oppositeSelector}
            oppositeNets={oppositeNets}
            sourceRange={rule.sourceRange}
            onHover={onHover}
          />
        );
      })}
      {nonCidrRules.map(({ key, rule }) => (
        <DefaultRuleCard key={key} rule={rule} onHover={onHover} />
      ))}
    </>
  );
}

function getUnmanagedPlaceholder(category: string): string {
  switch (category) {
    case 'outsideCluster': return 'Any Endpoint';
    case 'inNamespace': return 'Any pod';
    case 'inCluster': return 'Everything in the cluster';
    default: return 'All traffic';
  }
}

function RuleNodeComponent({ data }: RuleNodeComponentProps) {
  const dispatch = usePolicyDispatch();
  const colors = getCategoryColors(data.category);
  const icon = getCategoryIcon(data.category);
  const isIngress = data.direction === 'ingress';
  const { groups } = data;
  const isOutsideCluster = data.category === 'outsideCluster';

  const handleRuleHover = useCallback((range: SourceRange | null) => {
    dispatch({ type: 'HIGHLIGHT_LINES', payload: range });
  }, [dispatch]);

  return (
    <div className={`min-w-[240px] max-w-[320px]`}>
      {isIngress && (
        <Handle
          type="source"
          position={Position.Right}
          id="right"
          className="!w-3 !h-3 !bg-fg-muted !border-2 !border-line-strong"
        />
      )}
      {!isIngress && (
        <Handle
          type="target"
          position={Position.Left}
          id="left"
          className="!w-3 !h-3 !bg-fg-muted !border-2 !border-line-strong"
        />
      )}

      {/* No overflow-hidden here: it would clip the ports tooltip. The header rounds its own corners. */}
      <div className={`rounded-xl border-2 ${colors.border} ${colors.bg} shadow-lg backdrop-blur-sm`}>
        {/* Header */}
        <div className={`${colors.headerBg} rounded-t-[0.625rem] px-4 py-2 border-b ${colors.border}`}>
          <div className="flex items-center gap-2">
            <span className={`text-lg ${colors.iconBg} rounded-lg p-1 leading-none`}>{icon}</span>
            <div>
              <div className="text-sm font-semibold text-fg-strong">{data.label}</div>
              <div className="text-[0.625rem] uppercase tracking-wider text-fg-muted font-semibold">
                {isIngress ? 'Ingress Source' : 'Egress Destination'}
              </div>
            </div>
          </div>
        </div>

        {/* Rules */}
        <div className="px-3 py-2 space-y-1.5">
          {groups.rules.length === 0 && data.unmanaged && (
            <div className={`text-[0.6875rem] px-2.5 py-2 text-center font-semibold ${data.unmanagedPassesOn ? 'text-pass-fg/80' : 'text-allow-fg/80'}`}>
              {getUnmanagedPlaceholder(data.category)}
            </div>
          )}
          {groups.rules.length === 0 && !data.unmanaged && (
            <div className="text-[0.6875rem] px-2.5 py-2 text-center text-fg-muted italic">
              No rules
            </div>
          )}

          {/* Outside Cluster: expand each CIDR into its own card */}
          {isOutsideCluster && groups.rules.length > 0 && renderOutsideClusterRules(groups.rules, handleRuleHover)}

          {/* Other categories: render default cards */}
          {!isOutsideCluster && groups.rules.map((rule, i) => (
            <DefaultRuleCard key={i} rule={rule} onHover={handleRuleHover} />
          ))}

          {/* Inferred statuses (Any pod, DNS, Cluster-wide) */}
          {groups.inferredStatuses && groups.inferredStatuses.length > 0 && (
            <>
              <div className="border-t border-line-strong/40 my-1.5" />
              {groups.inferredStatuses.map((status, i) => {
                const stateStyle = INFERRED_STATE_STYLES[status.state];

                return (
                  <div
                    key={i}
                    className={`text-[0.6875rem] px-2.5 py-1.5 rounded-lg border ${stateStyle.card}`}
                    title={status.reason}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-[0.625rem]">{stateStyle.icon}</span>
                      <span className="font-semibold text-[0.625rem]">{status.label}</span>
                      <span className={`text-[0.625rem] font-mono ${stateStyle.label}`}>
                        {stateStyle.text}
                      </span>
                    </div>
                    <div className="text-[0.5625rem] opacity-60 pl-5 leading-snug mt-0.5">
                      {status.reason}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default memo(RuleNodeComponent);
