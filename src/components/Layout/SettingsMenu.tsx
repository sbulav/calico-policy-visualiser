import { useCallback, useEffect, useId, useRef, useState } from 'react';

import {
  THEMES,
  applyTheme,
  browserThemeStorage,
  currentTheme,
  isThemeName,
  saveTheme,
  type ThemeName,
} from '../../lib/theme';

const THEME_LABELS: Record<ThemeName, string> = {
  midnight: 'Midnight',
  light: 'Light',
  ember: 'Ember',
  dracula: 'Dracula',
  nord: 'Nord',
  catppuccin: 'Catppuccin',
};

// Header "Settings" button with a small popover. The popover is non-modal:
// it closes on Escape (focus returns to the button if it was in the menu),
// on a click outside, or when the button is pressed again. On narrow screens
// the header wraps and the button can sit at the left edge, so the panel
// spans the viewport width there instead of hanging off its right edge.
function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeName>(currentTheme);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const panelId = useId();
  const selectId = useId();

  useEffect(() => {
    if (!open) return;
    selectRef.current?.focus();

    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpen(false);
      // Only pull focus back when it was in the menu; Escape pressed
      // elsewhere (the editor, a modal) must not steal it.
      if (containerRef.current?.contains(document.activeElement)) buttonRef.current?.focus();
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleThemeChange = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    const next = event.target.value;
    if (!isThemeName(next)) return;
    setTheme(next);
    applyTheme(next);
    saveTheme(next, browserThemeStorage);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-accent/20 text-accent-fg-strong hover:bg-accent/30 border border-accent/30 transition-colors cursor-pointer"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
        Settings
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Settings"
          className="absolute right-0 top-full mt-2 z-50 w-56 max-sm:fixed max-sm:inset-x-4 max-sm:top-auto max-sm:w-auto rounded-lg border border-line bg-surface p-3 shadow-lg"
        >
          <label htmlFor={selectId} className="block text-xs font-semibold text-fg-soft mb-1.5">
            Theme
          </label>
          <select
            ref={selectRef}
            id={selectId}
            value={theme}
            onChange={handleThemeChange}
            className="w-full text-xs px-2 py-1.5 rounded-md bg-canvas text-fg border border-line-strong focus:outline-none focus:border-accent cursor-pointer"
          >
            {THEMES.map(name => (
              <option key={name} value={name}>{THEME_LABELS[name]}</option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

export default SettingsMenu;
