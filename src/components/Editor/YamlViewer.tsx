import { useCallback, useEffect, useMemo, useRef } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { yaml } from '@codemirror/lang-yaml';
import { createTheme } from '@uiw/codemirror-themes';
import { tags as t } from '@lezer/highlight';
import { StateEffect, StateField, type Range } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';

import { usePolicyState } from '../../context/usePolicyContext';

// Colours come from the theme tokens in src/index.css, so the editor follows
// the active theme without re-creating the CodeMirror extension.
const themeTheme = createTheme({
  theme: 'dark',
  settings: {
    background: 'var(--theme-canvas)',
    foreground: 'var(--theme-fg)',
    caret: 'var(--theme-editor-accent)',
    selection: 'color-mix(in srgb, var(--theme-editor-accent) 25%, transparent)',
    selectionMatch: 'color-mix(in srgb, var(--theme-editor-accent) 12.5%, transparent)',
    gutterBackground: 'var(--theme-surface)',
    gutterForeground: 'var(--theme-fg-muted)',
    gutterActiveForeground: 'var(--theme-fg)',
    gutterBorder: 'var(--theme-line)',
    lineHighlight: 'color-mix(in srgb, var(--theme-surface) 31%, transparent)',
  },
  styles: [
    { tag: t.keyword, color: 'var(--theme-syntax-keyword)' },
    { tag: t.string, color: 'var(--theme-syntax-string)' },
    { tag: t.number, color: 'var(--theme-syntax-number)' },
    { tag: t.bool, color: 'var(--theme-syntax-atom)' },
    { tag: t.null, color: 'var(--theme-fg-muted)' },
    { tag: t.propertyName, color: 'var(--theme-syntax-property)' },
    { tag: t.comment, color: 'var(--theme-fg-muted)', fontStyle: 'italic' },
    { tag: t.operator, color: 'var(--theme-fg-muted)' },
    { tag: t.punctuation, color: 'var(--theme-fg-muted)' },
    { tag: t.meta, color: 'var(--theme-syntax-meta)' },
    { tag: t.atom, color: 'var(--theme-syntax-atom)' },
  ],
});

// --- CodeMirror line-highlight extension ---

// Effect to set the highlighted line range (null to clear)
const setHighlightEffect = StateEffect.define<{ from: number; to: number } | null>();

// Line decoration applied to highlighted lines
const highlightLineDeco = Decoration.line({ class: 'cm-highlighted-rule' });

// StateField that maintains the current set of line decorations
const highlightField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decos, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setHighlightEffect)) {
        if (!effect.value) {
          return Decoration.none;
        }
        const { from, to } = effect.value;
        const doc = tr.state.doc;
        const maxLine = doc.lines;
        const startLine = Math.max(1, Math.min(from, maxLine));
        const endLine = Math.max(1, Math.min(to, maxLine));
        const decorations: Range<Decoration>[] = [];
        for (let line = startLine; line <= endLine; line++) {
          const lineStart = doc.line(line).from;
          decorations.push(highlightLineDeco.range(lineStart));
        }
        return Decoration.set(decorations, true);
      }
    }
    return decos;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// Gives the editable content area an accessible name.
const EDITOR_LABEL = EditorView.contentAttributes.of({ 'aria-label': 'Policy YAML' });

const PLACEHOLDER = 'Paste or type a Calico or Kubernetes policy in YAML, or use Import YAML or Examples.';

type YamlViewerProps = {
  onYamlChange: (value: string) => void;
};

export default function YamlViewer({ onYamlChange }: YamlViewerProps) {
  const state = usePolicyState();
  const editorViewRef = useRef<EditorView | null>(null);

  // Capture the EditorView when CodeMirror creates it
  const handleCreateEditor = useCallback((view: EditorView) => {
    editorViewRef.current = view;
  }, []);

  // Forward editor changes to the parent via the onYamlChange callback
  const handleChange = useCallback((value: string) => {
    onYamlChange(value);
  }, [onYamlChange]);

  // React to highlightedLines changes — dispatch CodeMirror effects
  useEffect(() => {
    const view = editorViewRef.current;
    if (!view) return;

    const range = state.highlightedLines;

    if (range) {
      view.dispatch({
        effects: setHighlightEffect.of({ from: range.startLine, to: range.endLine }),
      });

      // Scroll the highlighted range into view (center it)
      const doc = view.state.doc;
      const maxLine = doc.lines;
      const targetLine = Math.max(1, Math.min(range.startLine, maxLine));
      const linePos = doc.line(targetLine).from;
      view.dispatch({
        effects: EditorView.scrollIntoView(linePos, { y: 'center' }),
      });
    } else {
      view.dispatch({
        effects: setHighlightEffect.of(null),
      });
    }
  }, [state.highlightedLines]);

  // Combine extensions: YAML language + highlight field
  const extensions = useMemo(() => [yaml(), highlightField, EDITOR_LABEL], []);

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between px-3 py-2 border-b border-line bg-surface/50">
        <div className="flex items-center gap-2">
          <svg className="w-4 h-4 text-success-fg" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
          </svg>
          <h2 className="text-xs font-semibold text-fg-soft">YAML</h2>
          <span className="text-[0.625rem] px-1.5 py-0.5 rounded bg-raised text-fg-muted font-mono">editable</span>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        {/* Always mounted: clearing the text must not unmount the editor and drop focus. */}
        <CodeMirror
          value={state.yamlContent}
          height="100%"
          extensions={extensions}
          theme={themeTheme}
          placeholder={PLACEHOLDER}
          onChange={handleChange}
          onCreateEditor={handleCreateEditor}
          basicSetup={{
            lineNumbers: true,
            highlightActiveLineGutter: true,
            highlightActiveLine: true,
            foldGutter: true,
          }}
        />
      </div>

      {state.parseWarnings.length > 0 && (
        <div className="px-3 py-2 bg-log/10 border-t border-log/30">
          <div className="flex items-start gap-2">
            <svg className="w-4 h-4 text-log-fg shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86l-8.6 14.86A1 1 0 002.56 20h18.88a1 1 0 00.87-1.28l-8.6-14.86a1 1 0 00-1.72 0z" />
            </svg>
            <div className="space-y-0.5">
              {state.parseWarnings.map((warning, i) => (
                <div key={i} className="text-xs text-log-fg-strong">{warning}</div>
              ))}
            </div>
          </div>
        </div>
      )}

      {state.parseError && (
        <div className="px-3 py-2 bg-deny/10 border-t border-deny/30">
          <div className="flex items-center gap-2">
            <svg className="w-4 h-4 text-deny-fg shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="text-xs text-deny-fg-strong">{state.parseError}</span>
          </div>
        </div>
      )}
    </div>
  );
}
