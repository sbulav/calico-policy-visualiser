import { useId } from 'react';

import { useModalDialog } from '../../hooks/useModalDialog';
import { SAMPLE_CATEGORIES, SAMPLE_POLICIES, type SamplePolicy } from '../../samples';

const CATEGORY_ICONS: Record<string, string> = {
  'Baseline / Zero Trust': '\u{1F6E1}\uFE0F',
  'Pod & Namespace Scoping': '\u{1F4E6}',
  'Database & Stateful Workloads': '\u{1F5C4}\uFE0F',
  'Gateway API & Ingress Controller': '\u{1F6AA}',
  'Egress Control & Internet Access': '\u{1F310}',
  'Port & Protocol Restrictions': '\u{1F50C}',
  'ServiceAccount-Aware Policies (Calico-Specific)': '\u{1F464}',
  'GlobalNetworkPolicy & Cluster Protection': '\u{1F512}',
  'Production Reference Architectures': '\u{1F3D7}\uFE0F',
  'Kubernetes NetworkPolicy': '\u2388\uFE0F',
  'Kubernetes ClusterNetworkPolicy': '\u{1F3DB}\uFE0F',
};

type ExamplesModalProps = {
  onClose: () => void;
  onSelect: (policy: SamplePolicy) => void;
};

/** Mount only while open; unmounting closes the dialog and restores focus. */
export default function ExamplesModal({ onClose, onSelect }: ExamplesModalProps) {
  const { dialogProps } = useModalDialog(onClose);
  const titleId = useId();

  // Group policies by category (preserving SAMPLE_CATEGORIES order)
  const grouped = SAMPLE_CATEGORIES.map((cat) => ({
    category: cat,
    icon: CATEGORY_ICONS[cat] ?? '',
    policies: SAMPLE_POLICIES.filter((p) => p.category === cat),
  }));

  return (
    <dialog
      {...dialogProps}
      aria-labelledby={titleId}
      className="fixed inset-0 m-auto w-[56rem] max-w-[90vw] max-h-[80dvh] rounded-xl border border-line-strong/80 bg-surface text-fg-strong shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm p-0 overflow-hidden"
    >
      {/* Fills the dialog box so only backdrop clicks target the dialog itself */}
      <div className="flex flex-col max-h-[80dvh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line/80 bg-surface/95 shrink-0">
          <h2 id={titleId} className="text-base font-bold text-fg-strong tracking-tight">
            Policy Examples
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-fg-muted hover:text-fg-strong transition-colors cursor-pointer p-1 rounded-lg hover:bg-raised/50"
            aria-label="Close"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto px-6 py-4 min-h-0">
          {grouped.map(({ category, icon, policies }) => (
            <div key={category} className="mb-6 last:mb-2">
              {/* Category header */}
              <h3 className="text-sm font-semibold text-accent-fg-strong mb-2 flex items-center gap-2">
                <span>{icon}</span>
                <span>{category}</span>
              </h3>

              {/* Policy table */}
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-line/60">
                    <th className="text-[0.625rem] uppercase tracking-wider text-fg-muted font-semibold pb-1.5 pr-4 w-[38%]">
                      Policy name
                    </th>
                    <th className="text-[0.625rem] uppercase tracking-wider text-fg-muted font-semibold pb-1.5">
                      Description
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {policies.map((policy) => (
                    <tr
                      key={policy.id}
                      onClick={() => onSelect(policy)}
                      className="border-b border-line/30 hover:bg-raised/40 cursor-pointer transition-colors group"
                    >
                      <td className="py-2 pr-4">
                        {/* The button makes each example reachable by keyboard; the row stays clickable for the mouse. */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelect(policy);
                          }}
                          className="text-left cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg"
                        >
                          <code className="text-xs text-success-fg group-hover:text-success-fg-strong font-mono">
                            {policy.name}
                          </code>
                        </button>
                      </td>
                      <td className="py-2 text-xs text-fg-muted group-hover:text-fg-soft">
                        {policy.description}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>
    </dialog>
  );
}
