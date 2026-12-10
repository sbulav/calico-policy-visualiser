import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { EffectiveDefault, PolicyNodeData } from '../../../types/graph';

type PolicyNodeComponentProps = NodeProps & { data: PolicyNodeData };

const DEFAULT_BADGES: Record<EffectiveDefault, { label: string; className: string }> = {
  allow: { label: 'Allow', className: 'bg-allow/10 text-allow-fg border-allow/30' },
  deny: { label: 'Deny', className: 'bg-deny/10 text-deny-fg border-deny/30' },
  pass: { label: 'Pass', className: 'bg-pass/10 text-pass-fg border-pass/30' },
};

function getScopeLabel(data: PolicyNodeData): string {
  if (data.policySource === 'clusterNetworkPolicy') return 'Cluster';
  return data.kind === 'GlobalNetworkPolicy' ? 'Global' : 'Namespaced';
}

function getMetaText(data: PolicyNodeData): string {
  switch (data.policySource) {
    case 'calico':
      return `tier: ${data.tier}${data.order !== undefined ? ` | order: ${data.order}` : ''}`;
    case 'clusterNetworkPolicy':
      return `tier: ${data.tier}${data.order !== undefined ? ` | priority: ${data.order}` : ''}`;
    default:
      return 'k8s networking.k8s.io/v1';
  }
}

function DefaultBadge({ direction, value }: { direction: string; value: EffectiveDefault }) {
  const badge = DEFAULT_BADGES[value];
  return (
    <div className={`flex-1 text-center text-[0.625rem] font-bold uppercase tracking-wider px-2 py-1.5 rounded-lg border ${badge.className}`}>
      {`${direction} Default ${badge.label}`}
    </div>
  );
}

function PolicyNodeComponent({ data }: PolicyNodeComponentProps) {
  const scopeLabel = getScopeLabel(data);
  const isClusterScoped = scopeLabel !== 'Namespaced';

  return (
    <div className="relative min-w-[280px] max-w-[360px]">
      <Handle
        type="target"
        position={Position.Left}
        id="left"
        className="!w-3 !h-3 !bg-accent-fg !border-2 !border-accent-strong"
      />

      <div className="rounded-xl border-2 border-accent/60 bg-surface/90 shadow-lg shadow-accent/10 backdrop-blur-sm overflow-hidden">
        {/* Header */}
        <div className="bg-accent/20 px-4 py-2 border-b border-accent/30">
          <div className="flex items-center gap-2">
            <span className={`text-[0.625rem] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
              isClusterScoped
                ? 'bg-log/20 text-log-fg-strong border border-log/30'
                : 'bg-accent/20 text-accent-fg-strong border border-accent/30'
            }`}>
              {scopeLabel}
            </span>
            <span className="text-[0.625rem] text-fg-muted font-mono">
              {getMetaText(data)}
            </span>
          </div>
        </div>

        {/* Body */}
        <div className="px-4 py-3 space-y-2">
          {/* Policy Name */}
          <div>
            <div className="text-[0.625rem] uppercase tracking-wider text-fg-muted font-semibold">Policy</div>
            <div className="text-sm font-semibold text-fg-strong break-all leading-tight mt-0.5">
              {data.name}
            </div>
          </div>

          {/* Namespace */}
          {data.namespace && (
            <div>
              <div className="text-[0.625rem] uppercase tracking-wider text-fg-muted font-semibold">Namespace</div>
              <div className="text-xs font-mono text-tone-cyan-fg-strong mt-0.5">{data.namespace}</div>
            </div>
          )}

          {/* Namespace Selector (for GNP) */}
          {data.namespaceSelector && (
            <div>
              <div className="text-[0.625rem] uppercase tracking-wider text-fg-muted font-semibold">Namespace Selector</div>
              <div className="text-[0.6875rem] font-mono text-log-fg-strong mt-0.5 break-all leading-snug bg-canvas/50 rounded px-2 py-1">
                {data.namespaceSelector.length > 80
                  ? data.namespaceSelector.substring(0, 80) + '...'
                  : data.namespaceSelector}
              </div>
            </div>
          )}

          {/* Selector */}
          <div>
            <div className="text-[0.625rem] uppercase tracking-wider text-fg-muted font-semibold">Selector</div>
            <div className="text-[0.6875rem] font-mono text-success-fg-strong mt-0.5 break-all leading-snug bg-canvas/50 rounded px-2 py-1">
              {data.selector}
            </div>
          </div>

          {/* Service Account Selector */}
          {data.serviceAccountSelector && (
            <div>
              <div className="text-[0.625rem] uppercase tracking-wider text-fg-muted font-semibold">Service Account Selector</div>
              <div className="text-[0.6875rem] font-mono text-tone-cyan-fg-strong mt-0.5 break-all leading-snug bg-canvas/50 rounded px-2 py-1">
                {data.serviceAccountSelector.length > 80
                  ? data.serviceAccountSelector.substring(0, 80) + '...'
                  : data.serviceAccountSelector}
              </div>
            </div>
          )}

          {/* Policy-level flags (preDNAT, applyOnForward, doNotTrack) */}
          {(data.preDNAT || data.applyOnForward || data.doNotTrack) && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {data.preDNAT && (
                <div className="flex items-center gap-1 text-[0.625rem] font-bold uppercase tracking-wider px-2 py-1 rounded-lg bg-tone-violet/10 text-tone-violet-fg-strong border border-tone-violet/30">
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  preDNAT
                </div>
              )}
              {data.applyOnForward && (
                <div className="flex items-center gap-1 text-[0.625rem] font-bold uppercase tracking-wider px-2 py-1 rounded-lg bg-tone-teal/10 text-tone-teal-fg-strong border border-tone-teal/30">
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                  </svg>
                  applyOnForward
                </div>
              )}
              {data.doNotTrack && (
                <div className="flex items-center gap-1 text-[0.625rem] font-bold uppercase tracking-wider px-2 py-1 rounded-lg bg-tone-rose/10 text-tone-rose-fg-strong border border-tone-rose/30">
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                  </svg>
                  doNotTrack
                </div>
              )}
            </div>
          )}

          {/* Defaults — show effective default (accounts for catch-all rules) */}
          <div className="flex gap-2 pt-1">
            <DefaultBadge direction="Ingress" value={data.effectiveIngressDefault} />
            <DefaultBadge direction="Egress" value={data.effectiveEgressDefault} />
          </div>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        id="right"
        className="!w-3 !h-3 !bg-accent-fg !border-2 !border-accent-strong"
      />
    </div>
  );
}

export default memo(PolicyNodeComponent);
