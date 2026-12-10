import type { Plugin } from 'vite';

/**
 * The Content-Security-Policy of the production build, delivered as a meta tag
 * so it also applies on hosts that cannot set headers (GitHub Pages).
 *
 * - Scripts only from this origin: no inline scripts, no eval.
 * - Stylesheets from this origin, plus the `<style>` elements CodeMirror injects.
 *   React and React Flow set styles through the CSSOM, which CSP does not block.
 * - `connect-src` stays open to any http(s) host, because a `?url=` link fetches
 *   YAML from the host the user confirms.
 * - Trusted Types: the app writes no HTML strings into the DOM.
 *
 * A meta tag cannot carry `frame-ancestors`; nginx sends that as a header.
 * Loading anything from a new host means changing this list.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "style-src-elem 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self' https: http:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "require-trusted-types-for 'script'",
].join('; ');

const HEAD_OPEN = /<head>/;

/**
 * Adds the policy to the built `index.html`. Build only: in dev, React Refresh
 * injects an inline script that `script-src 'self'` would block.
 */
export function cspMetaTag(): Plugin {
  return {
    name: 'csp-meta-tag',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      // Written as text: Vite's tag serialiser would escape the quotes as &#39;,
      // and the GitHub Pages copy finds and replaces this line with sed.
      handler: (html) => {
        if (!HEAD_OPEN.test(html)) throw new Error('csp-meta-tag: index.html has no <head>');
        return html.replace(HEAD_OPEN, `$&\n    <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">`);
      },
    },
  };
}
