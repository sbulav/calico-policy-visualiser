import { useCallback, useId, useMemo, useState } from 'react';

import { useModalDialog } from '../../hooks/useModalDialog';
import { encodePolicyParam, parsePolicyFetchUrl } from '../../lib/urlPolicy';

type UrlPolicyModalProps = {
  onClose: () => void;
  yamlContent: string;
  onLoadUrl: (url: string) => void;
  /** Prefills the URL field, e.g. from a `?url=` deep link. */
  initialUrl?: string;
  /** True when the modal was opened by a deep link rather than by the user. */
  fromDeepLink?: boolean;
};

function copyWithExecCommand(text: string): boolean {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'absolute';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  try {
    textarea.select();
    return document.execCommand('copy');
  } finally {
    document.body.removeChild(textarea);
  }
}

/** Mount only while open; unmounting closes the dialog and restores focus. */
export default function UrlPolicyModal({
  onClose,
  yamlContent,
  onLoadUrl,
  initialUrl = '',
  fromDeepLink = false,
}: UrlPolicyModalProps) {
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const { dialogProps } = useModalDialog(onClose);
  const titleId = useId();
  const urlInputId = useId();
  const urlErrorId = useId();
  const shareInputId = useId();

  const deepLinkHost = useMemo(() => {
    if (!fromDeepLink || !initialUrl) return null;
    return parsePolicyFetchUrl(initialUrl, window.location.href).url?.host ?? null;
  }, [fromDeepLink, initialUrl]);

  const shareLink = useMemo(() => {
    if (!yamlContent) {
      return '';
    }

    const base = `${window.location.origin}${window.location.pathname}`;
    const encoded = encodePolicyParam(yamlContent, true);
    return `${base}#policy=${encoded}`;
  }, [yamlContent]);

  const handleCopy = useCallback(async () => {
    if (!shareLink) {
      return;
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareLink);
      } else if (!copyWithExecCommand(shareLink)) {
        throw new Error('Copy command was rejected.');
      }
      setCopyStatus('copied');
    } catch {
      setCopyStatus('error');
    }
  }, [shareLink]);

  const handleLoadUrl = useCallback((e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { url, error } = parsePolicyFetchUrl(urlInput, window.location.href);
    if (!url) {
      setUrlError(error);
      return;
    }
    setUrlError(null);
    onLoadUrl(url.href);
  }, [onLoadUrl, urlInput]);

  return (
    <dialog
      {...dialogProps}
      aria-labelledby={titleId}
      className="fixed inset-0 m-auto w-[36rem] max-w-[92vw] rounded-xl border border-slate-600/80 bg-slate-800 text-slate-100 shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm p-0 overflow-hidden"
    >
      {/* Fills the dialog box so only backdrop clicks target the dialog itself */}
      <div>
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-700/80 bg-slate-800/95">
          <div>
            <h2 id={titleId} className="text-sm font-bold text-slate-100 tracking-tight">Load or Share Policy</h2>
            <p className="text-[0.6875rem] text-slate-400">Fetch YAML from a URL or copy a deep link.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-100 transition-colors cursor-pointer p-1 rounded-lg hover:bg-slate-700/50"
            aria-label="Close"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="px-5 py-4 space-y-5">
          <form className="space-y-2" onSubmit={handleLoadUrl} noValidate>
            <label htmlFor={urlInputId} className="block text-[0.625rem] uppercase tracking-wider text-slate-400 font-semibold">
              Load from URL
            </label>
            {fromDeepLink && (
              <p className="text-[0.6875rem] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
                This link asks to load a policy from{' '}
                <span className="font-mono font-semibold">{deepLinkHost ?? 'an unknown host'}</span>.
                Fetch it only if you trust that source.
              </p>
            )}
            <div className="flex items-center gap-2">
              <input
                id={urlInputId}
                type="url"
                inputMode="url"
                autoComplete="url"
                value={urlInput}
                onChange={(event) => {
                  setUrlInput(event.target.value);
                  setUrlError(null);
                }}
                placeholder="https://example.com/policy.yaml"
                aria-invalid={urlError ? true : undefined}
                aria-describedby={urlError ? urlErrorId : undefined}
                className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg bg-slate-900/60 border border-slate-700 text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
              <button
                type="submit"
                className="text-xs px-3 py-2 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/30 transition-colors cursor-pointer"
              >
                Fetch YAML
              </button>
            </div>
            {urlError && (
              <p id={urlErrorId} role="alert" className="text-[0.6875rem] text-red-400">{urlError}</p>
            )}
            <p className="text-[0.6875rem] text-slate-400">Requires CORS access on the remote host.</p>
          </form>

          <div className="space-y-3">
            <label htmlFor={shareInputId} className="block text-[0.625rem] uppercase tracking-wider text-slate-400 font-semibold">
              Share link
            </label>
            <div className="flex items-center gap-2">
              <input
                id={shareInputId}
                readOnly
                value={shareLink}
                placeholder="Load a policy to generate a link"
                onFocus={(event) => event.target.select()}
                className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg bg-slate-900/60 border border-slate-700 text-slate-200 placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={handleCopy}
                disabled={!shareLink}
                className={`text-xs px-3 py-2 rounded-lg border transition-colors ${
                  shareLink
                    ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30 hover:bg-indigo-500/30 cursor-pointer'
                    : 'bg-slate-800/60 text-slate-400 border-slate-700 cursor-not-allowed'
                }`}
              >
                {copyStatus === 'copied' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div role="status" className="text-[0.6875rem] text-red-400">
              {copyStatus === 'error' && 'Copy failed. Select the link and copy manually.'}
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
