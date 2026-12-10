// Applies the saved theme before first paint so the page never flashes the
// wrong colours. Loaded as a classic blocking <script src> from index.html: a
// same-origin file keeps the CSP's script-src 'self' happy, where an inline
// script would not.
//
// Keep THEMES and the storage key in sync with src/lib/theme.ts; a test in
// src/lib/theme.test.ts fails when they drift.
(function () {
  var THEMES = ['midnight', 'light', 'ember', 'dracula', 'nord', 'catppuccin'];
  var theme = null;
  try {
    theme = window.localStorage.getItem('calico-visualiser:theme');
  } catch (e) {
    // Storage blocked (private mode, disabled site data): fall back to the OS.
  }
  if (THEMES.indexOf(theme) === -1) {
    var prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    theme = prefersLight ? 'light' : 'midnight';
  }
  document.documentElement.dataset.theme = theme;
})();
