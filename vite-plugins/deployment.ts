import { readFileSync } from 'node:fs';

import type { Plugin } from 'vite';

export function deploymentHead(): Plugin {
  return {
    name: 'deployment-head',
    transformIndexHtml(html) {
      const { title, script, favicon } = JSON.parse(readFileSync('src/generated/profile/head.json', 'utf8'));
      const escaped = title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      // Both URLs are generated locally. Insert after Vite's HTML processing
      // so the classic, blocking script stays ahead of the stylesheet.
      return html.replace('<!-- deployment -->', () => [
        `<link rel="icon" href="${favicon}" />`,
        `<script src="${script}"></script>`,
        `<title>${escaped}</title>`,
      ].join('\n    '));
    },
  };
}
