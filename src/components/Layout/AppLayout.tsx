import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { ReactFlowProvider } from '@xyflow/react';

import YamlViewer from '../Editor/YamlViewer';
import PolicyFlow from '../Visualization/PolicyFlow';
import DeploymentHeader from './DeploymentHeader';
import SettingsMenu from './SettingsMenu';
import PolicyExplanation from '../Explanation/PolicyExplanation';
import brand from '../../generated/profile/brand.json';
import { usePolicyState, usePolicyDispatch } from '../../context/usePolicyContext';
import { parseYaml } from '../../lib/parser/yamlParser';
import {
  decodePolicyParam,
  MAX_POLICY_YAML_CHARS,
  parsePolicyFetchUrl,
  PolicyTooLargeError,
  readTextWithLimit,
} from '../../lib/urlPolicy';
import { useDebouncedCallback } from '../../hooks/useDebouncedCallback';
import { useResizeHandle } from '../../hooks/useResizeHandle';
import { DEFAULT_SAMPLE_POLICY, type SamplePolicy } from '../../samples/defaultPolicy';

// Panels and dialogs that are not visible on first paint load on demand.
const AccessTesterPanel = lazy(() => import('../AccessTester/AccessTesterPanel'));
const ExamplesModal = lazy(() => import('./ExamplesModal'));
const UrlPolicyModal = lazy(() => import('./UrlPolicyModal'));

const FETCH_TIMEOUT_MS = 15_000;

type UrlModalState = {
  initialUrl: string;
  fromDeepLink: boolean;
};

function parseParams(raw: string, plusAsSpace: boolean) {
  const params: Record<string, string> = {};
  if (!raw) {
    return params;
  }

  const trimmed = raw.replace(/^[?#]/, '');
  if (!trimmed) {
    return params;
  }

  for (const part of trimmed.split('&')) {
    if (!part) continue;
    const [rawKey, ...rest] = part.split('=');
    if (!rawKey) continue;
    const rawValue = rest.join('=');
    const keyInput = plusAsSpace ? rawKey.replace(/\+/g, ' ') : rawKey;
    const valueInput = plusAsSpace ? rawValue.replace(/\+/g, ' ') : rawValue;
    try {
      const key = decodeURIComponent(keyInput);
      const value = decodeURIComponent(valueInput);
      params[key] = value;
    } catch {
      continue;
    }
  }

  return params;
}

// The explanation panel may grow up to two thirds of the viewport height.
function getExplanationMaxHeight() {
  return Math.round(window.innerHeight * 2 / 3);
}

function getPolicyParams() {
  if (typeof window === 'undefined') {
    return { url: null, policy: null };
  }

  const searchParams = parseParams(window.location.search, true);
  const hashParams = parseParams(window.location.hash, false);

  return {
    url: searchParams.url ?? hashParams.url ?? null,
    policy: searchParams.policy ?? hashParams.policy ?? null,
  };
}

export default function AppLayout() {
  const state = usePolicyState();
  const dispatch = usePolicyDispatch();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const urlLoadControllerRef = useRef<AbortController | null>(null);
  const [explanationCollapsed, setExplanationCollapsed] = useState(false);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [urlModal, setUrlModal] = useState<UrlModalState | null>(null);
  const [testerOpen, setTesterOpen] = useState(false);

  const {
    size: leftPanelWidth,
    isResizing,
    separatorProps: leftSeparatorProps,
  } = useResizeHandle(350, { axis: 'x', min: 250, max: 600 });
  const {
    size: explanationHeight,
    isResizing: isResizingExplanation,
    separatorProps: explanationSeparatorProps,
  } = useResizeHandle(208, { axis: 'y', min: 80, max: getExplanationMaxHeight, inverted: true });
  const {
    size: rightPanelWidth,
    isResizing: isResizingRight,
    separatorProps: rightSeparatorProps,
  } = useResizeHandle(320, { axis: 'x', min: 260, max: 500, inverted: true });

  // Parse YAML and dispatch the result (policy or error) to state.
  const parseAndDispatch = useCallback((yamlContent: string) => {
    const result = parseYaml(yamlContent);
    if (result.error) {
      dispatch({ type: 'SET_ERROR', payload: result.error });
    } else {
      dispatch({ type: 'SET_POLICY', payload: { policy: result.policy, ruleLineRanges: result.ruleLineRanges, warnings: result.warnings } });
    }
  }, [dispatch]);

  // Debounced version — used when the user edits YAML in the editor.
  // 400ms strikes a balance between responsiveness and avoiding jitter.
  const debouncedParse = useDebouncedCallback(parseAndDispatch, 400);

  // A URL fetch still in flight must not replace YAML the user loaded or typed since.
  const abortPendingUrlLoad = useCallback(() => {
    urlLoadControllerRef.current?.abort();
    urlLoadControllerRef.current = null;
  }, []);

  // Called by file import and example selection — parses immediately (no debounce).
  const loadYaml = useCallback((yamlContent: string) => {
    abortPendingUrlLoad();
    debouncedParse.cancel();
    dispatch({ type: 'SET_YAML', payload: yamlContent });
    parseAndDispatch(yamlContent);
  }, [dispatch, parseAndDispatch, debouncedParse, abortPendingUrlLoad]);

  const fetchAndLoadUrl = useCallback(async (rawUrl: string) => {
    abortPendingUrlLoad();

    const { url, error: urlError } = parsePolicyFetchUrl(rawUrl, window.location.href);
    if (!url) {
      dispatch({ type: 'SET_ERROR', payload: urlError ?? 'Policy URL is not valid.' });
      return;
    }

    const controller = new AbortController();
    urlLoadControllerRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'text/yaml, text/plain, */*',
        },
      });

      if (!response.ok) {
        // Release the connection instead of leaving the unread body open.
        void response.body?.cancel().catch(() => undefined);
        throw new Error(`Failed to fetch policy (${response.status} ${response.statusText})`);
      }

      const contentLength = Number(response.headers.get('content-length'));
      if (Number.isFinite(contentLength) && contentLength > MAX_POLICY_YAML_CHARS) {
        void response.body?.cancel().catch(() => undefined);
        throw new PolicyTooLargeError();
      }

      // Streams the body and stops at the cap, even without a truthful Content-Length.
      const yamlContent = await readTextWithLimit(response, MAX_POLICY_YAML_CHARS);
      if (controller.signal.aborted) return;
      loadYaml(yamlContent);
    } catch (error) {
      if (timedOut) {
        dispatch({ type: 'SET_ERROR', payload: `Fetching the policy timed out after ${FETCH_TIMEOUT_MS / 1000} s.` });
        return;
      }
      if (controller.signal.aborted) return;
      if (error instanceof TypeError) {
        dispatch({
          type: 'SET_ERROR',
          payload: `Could not fetch the policy from ${url.host}. The host may be unreachable or may not allow cross-origin requests (CORS).`,
        });
        return;
      }
      const message = error instanceof Error ? error.message : 'Failed to load policy from URL.';
      dispatch({ type: 'SET_ERROR', payload: message });
    } finally {
      window.clearTimeout(timeoutId);
    }
  }, [dispatch, loadYaml, abortPendingUrlLoad]);

  const loadFromLocation = useCallback(() => {
    const { url, policy } = getPolicyParams();

    if (url) {
      // A link must not make the browser fetch an arbitrary host on open:
      // show the URL and let the user confirm the fetch.
      setUrlModal({ initialUrl: url, fromDeepLink: true });
      return;
    }

    if (policy) {
      const result = decodePolicyParam(policy);
      if (result.error) {
        abortPendingUrlLoad();
        dispatch({ type: 'SET_ERROR', payload: result.error });
        return;
      }

      if (result.yaml) {
        loadYaml(result.yaml);
      }
    }
  }, [dispatch, loadYaml, abortPendingUrlLoad]);

  useEffect(() => {
    loadFromLocation();

    const handleLocationChange = () => {
      loadFromLocation();
    };

    window.addEventListener('hashchange', handleLocationChange);
    window.addEventListener('popstate', handleLocationChange);

    return () => {
      window.removeEventListener('hashchange', handleLocationChange);
      window.removeEventListener('popstate', handleLocationChange);
      abortPendingUrlLoad();
    };
  }, [loadFromLocation, abortPendingUrlLoad]);

  // Auto-load default deny-all policy on first mount if editor is empty.
  // A `url` link only opens the confirmation dialog, so the default still loads behind it.
  useEffect(() => {
    const { policy } = getPolicyParams();
    if (!state.yamlContent && !policy) {
      loadYaml(DEFAULT_SAMPLE_POLICY.yaml);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Called by the editor on every keystroke.
  // Updates yamlContent immediately for a responsive editor, debounces the parse.
  const handleYamlChange = useCallback((yamlContent: string) => {
    abortPendingUrlLoad();
    dispatch({ type: 'SET_YAML', payload: yamlContent });
    debouncedParse.call(yamlContent);
  }, [dispatch, debouncedParse, abortPendingUrlLoad]);

  const handleExampleSelect = useCallback((policy: SamplePolicy) => {
    loadYaml(policy.yaml);
    setExamplesOpen(false);
  }, [loadYaml]);

  const handleExamplesClose = useCallback(() => {
    setExamplesOpen(false);
  }, []);

  const handleUrlModalClose = useCallback(() => {
    setUrlModal(null);
  }, []);

  const handleTesterClose = useCallback(() => {
    setTesterOpen(false);
  }, []);

  const handleFileImport = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleUrlLoad = useCallback((url: string) => {
    setUrlModal(null);
    void fetchAndLoadUrl(url);
  }, [fetchAndLoadUrl]);

  // The file picker and a file dropped on the editor both import through here.
  const importPolicyFile = useCallback((file: File) => {
    if (file.size > MAX_POLICY_YAML_CHARS) {
      dispatch({ type: 'SET_ERROR', payload: 'Imported file is too large.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = ev.target?.result;
      if (typeof content === 'string' && content) {
        loadYaml(content);
      }
    };
    reader.onerror = () => {
      dispatch({ type: 'SET_ERROR', payload: 'Failed to read the imported file.' });
    };
    reader.readAsText(file);
  }, [dispatch, loadYaml]);

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    importPolicyFile(file);
    // Reset input so same file can be loaded again
    e.target.value = '';
  }, [importPolicyFile]);

  // Files are caught in the capture phase, before CodeMirror would insert their
  // text at the drop point. Dropped text still goes to the editor as before.
  const handleEditorDragOver = useCallback((e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleEditorDrop = useCallback((e: React.DragEvent) => {
    const file = e.dataTransfer.files[0];
    if (!file) return;
    e.preventDefault();
    e.stopPropagation();
    importPolicyFile(file);
  }, [importPolicyFile]);

  const separatorClass = (axis: 'x' | 'y', active: boolean) => `${
    axis === 'x' ? 'hidden md:block w-1 cursor-col-resize' : 'h-1 cursor-row-resize'
  } shrink-0 touch-none transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:bg-accent-fg ${
    active ? 'bg-accent/50' : 'bg-transparent'
  }`;

  return (
    <div className="h-dvh flex flex-col bg-canvas">
      {/* Header */}
      <header data-app-header="" className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-line bg-surface/80 backdrop-blur-sm shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <DeploymentHeader />
          <div data-app-brand="" className="flex items-center gap-2 mr-1">
            {brand.logo ? (
              <img src={brand.logo} alt="" className="w-6 h-6" />
            ) : (
              <svg className="w-6 h-6 text-accent-fg" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" />
              </svg>
            )}
            <h1 className="text-sm font-bold text-fg-strong">{brand.title} <span className="text-xs font-normal text-fg-soft">v{__APP_VERSION__}</span></h1>
          </div>

          {/* Examples button */}
          <button
            type="button"
            onClick={() => setExamplesOpen(true)}
            aria-haspopup="dialog"
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-accent/20 text-accent-fg-strong hover:bg-accent/30 border border-accent/30 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
            </svg>
            Examples
          </button>

          {/* Test Access button */}
          <button
            type="button"
            onClick={() => setTesterOpen(!testerOpen)}
            aria-expanded={testerOpen}
            aria-controls="access-tester-panel"
            className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
              testerOpen
                ? 'bg-success/20 text-success-fg-strong border-success/40'
                : 'bg-accent/20 text-accent-fg-strong border-accent/30 hover:bg-accent/30'
            }`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
            Test Access
          </button>
        </div>

        <div data-app-actions="" className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".yaml,.yml"
            onChange={handleFileChange}
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
          />
          <button
            type="button"
            onClick={() => setUrlModal({ initialUrl: '', fromDeepLink: false })}
            aria-haspopup="dialog"
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-accent/20 text-accent-fg-strong hover:bg-accent/30 border border-accent/30 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 010 5.656m-1.414-1.414a2 2 0 010-2.828m3.536-3.536a6 6 0 010 8.485m-7.071-7.071a6 6 0 000 8.485M10.172 13.828a4 4 0 010-5.656" />
            </svg>
            URL / Share
          </button>
          <button
            type="button"
            onClick={handleFileImport}
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-accent/20 text-accent-fg-strong hover:bg-accent/30 border border-accent/30 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
            </svg>
            Import YAML
          </button>
          <SettingsMenu />
        </div>
      </header>

      {/* Main content: stacked on narrow screens, side by side from md up */}
      <main
        className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden"
        style={{
          '--left-panel-width': `${leftPanelWidth}px`,
          '--right-panel-width': `${rightPanelWidth}px`,
        } as React.CSSProperties}
      >
        {/* Left panel - YAML Viewer */}
        <div
          id="yaml-editor-panel"
          onDragOverCapture={handleEditorDragOver}
          onDropCapture={handleEditorDrop}
          className="h-[35%] md:h-auto md:w-(--left-panel-width) md:min-w-[250px] border-b md:border-b-0 md:border-r border-line shrink-0 md:shrink overflow-hidden"
        >
          <YamlViewer onYamlChange={handleYamlChange} />
        </div>

        {/* Resize handle */}
        <div
          {...leftSeparatorProps}
          aria-label="Resize editor panel"
          aria-controls="yaml-editor-panel"
          className={separatorClass('x', isResizing)}
        />

        {/* Center panel - Visualization. On a narrow window the side panels shrink so the graph keeps some width. */}
        <div className="flex-1 min-w-0 md:min-w-48 min-h-0">
          <ReactFlowProvider>
            <PolicyFlow />
          </ReactFlowProvider>
        </div>

        {/* Right panel - Access Tester */}
        {testerOpen && (
          <>
            {/* Resize handle */}
            <div
              {...rightSeparatorProps}
              aria-label="Resize access tester panel"
              aria-controls="access-tester-panel"
              className={separatorClass('x', isResizingRight)}
            />
            <div
              id="access-tester-panel"
              className="h-[45%] md:h-auto md:w-(--right-panel-width) md:min-w-[260px] border-t md:border-t-0 md:border-l border-line shrink-0 md:shrink overflow-hidden"
            >
              <Suspense fallback={<div className="p-4 text-xs text-fg-muted">Loading access tester…</div>}>
                <AccessTesterPanel onClose={handleTesterClose} />
              </Suspense>
            </div>
          </>
        )}
      </main>

      {/* Bottom panel - Explanation */}
      {state.policy && (
        <section
          aria-labelledby="explanation-heading"
          className="border-t border-line shrink-0"
          style={{ height: explanationCollapsed ? 32 : explanationHeight }}
        >
          {/* Resize handle */}
          {!explanationCollapsed && (
            <div
              {...explanationSeparatorProps}
              aria-label="Resize explanation panel"
              aria-controls="explanation-body"
              className={separatorClass('y', isResizingExplanation)}
            />
          )}
          <div className="flex items-center justify-between px-3 h-8 border-b border-line/50 bg-surface/50">
            <h2 id="explanation-heading" className="text-[0.625rem] uppercase tracking-wider text-fg-muted font-semibold">Explanation</h2>
            <button
              type="button"
              onClick={() => setExplanationCollapsed(!explanationCollapsed)}
              aria-expanded={!explanationCollapsed}
              aria-controls="explanation-body"
              aria-label={explanationCollapsed ? 'Expand explanation' : 'Collapse explanation'}
              className="text-fg-muted hover:text-fg transition-colors cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-accent-fg"
            >
              <svg
                className={`w-4 h-4 transition-transform ${explanationCollapsed ? 'rotate-180' : ''}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          </div>
          {!explanationCollapsed && (
            <div id="explanation-body" style={{ height: 'calc(100% - 2rem - 4px)' }} className="overflow-hidden">
              <PolicyExplanation />
            </div>
          )}
        </section>
      )}

      {/* Modals mount only while open, so closing them restores focus. */}
      <Suspense fallback={null}>
        {examplesOpen && (
          <ExamplesModal
            onClose={handleExamplesClose}
            onSelect={handleExampleSelect}
          />
        )}
        {urlModal && (
          <UrlPolicyModal
            key={`${urlModal.fromDeepLink}:${urlModal.initialUrl}`}
            onClose={handleUrlModalClose}
            yamlContent={state.yamlContent}
            onLoadUrl={handleUrlLoad}
            initialUrl={urlModal.initialUrl}
            fromDeepLink={urlModal.fromDeepLink}
          />
        )}
      </Suspense>
    </div>
  );
}
