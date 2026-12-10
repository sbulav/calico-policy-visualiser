import { useCallback, useId, useMemo, useRef, useState } from 'react';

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

/**
 * Fallback for browsers without the async Clipboard API. It selects the share
 * input inside the dialog: elements outside a modal dialog are inert and
 * cannot be selected or focused.
 */
function copyWithExecCommand(input: HTMLInputElement | null): boolean {
  if (!input) return false;
  input.focus();
  input.select();
  return document.execCommand('copy');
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

  const shareInputRef = useRef<HTMLInputElement>(null);

  // Follow the field, so the warning names the host that will actually be fetched.
  const deepLinkHost = useMemo(() => {
    if (!fromDeepLink || !urlInput) return null;
    return parsePolicyFetchUrl(urlInput, window.location.href).url?.host ?? null;
  }, [fromDeepLink, urlInput]);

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
      } else if (!copyWithExecCommand(shareInputRef.current)) {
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
      className="fixed inset-0 m-auto w-[36rem] max-w-[92vw] rounded-xl border border-line-strong/80 bg-surface text-fg-strong shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm p-0 overflow-hidden"
    >
      {/* Fills the dialog box so only backdrop clicks target the dialog itself */}
      <div>
        <div className="flex items-center justify-between px-5 py-3 border-b border-line/80 bg-surface/95">
          <div>
            <h2 id={titleId} className="text-sm font-bold text-fg-strong tracking-tight">Load or Share Policy</h2>
            <p className="text-[0.6875rem] text-fg-muted">Fetch YAML from a URL or copy a deep link.</p>
          </div>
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

        <div className="px-5 py-4 space-y-5">
          <form className="space-y-2" onSubmit={handleLoadUrl} noValidate>
            <label htmlFor={urlInputId} className="block text-[0.625rem] uppercase tracking-wider text-fg-muted font-semibold">
              Load from URL
            </label>
            {fromDeepLink && (
              <p className="text-[0.6875rem] text-log-fg-strong bg-log/10 border border-log/30 rounded-lg px-3 py-2">
                A link opened this dialog to load a policy from{' '}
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
                className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg bg-canvas/60 border border-line text-fg placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent/40"
              />
              <button
                type="submit"
                className="text-xs px-3 py-2 rounded-lg bg-success/20 text-success-fg-strong border border-success/30 hover:bg-success/30 transition-colors cursor-pointer"
              >
                Fetch YAML
              </button>
            </div>
            {urlError && (
              <p id={urlErrorId} role="alert" className="text-[0.6875rem] text-deny-fg">{urlError}</p>
            )}
            <p className="text-[0.6875rem] text-fg-muted">Requires CORS access on the remote host.</p>
          </form>

          <div className="space-y-3">
            <label htmlFor={shareInputId} className="block text-[0.625rem] uppercase tracking-wider text-fg-muted font-semibold">
              Share link
            </label>
            <div className="flex items-center gap-2">
              <input
                ref={shareInputRef}
                id={shareInputId}
                readOnly
                value={shareLink}
                placeholder="Load a policy to generate a link"
                onFocus={(event) => event.target.select()}
                className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg bg-canvas/60 border border-line text-fg placeholder:text-fg-muted"
              />
              <button
                type="button"
                onClick={handleCopy}
                disabled={!shareLink}
                className={`text-xs px-3 py-2 rounded-lg border transition-colors ${
                  shareLink
                    ? 'bg-accent/20 text-accent-fg-strong border-accent/30 hover:bg-accent/30 cursor-pointer'
                    : 'bg-surface/60 text-fg-muted border-line cursor-not-allowed'
                }`}
              >
                {copyStatus === 'copied' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div role="status" className="text-[0.6875rem] text-deny-fg">
              {copyStatus === 'error' && 'Copy failed. Select the link and copy manually.'}
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
