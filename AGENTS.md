# AGENTS.md — Calico Network Policy Visualizer

Guidelines for AI coding agents working in this repository.

## Project Overview

Client-side React SPA that visualizes Calico `NetworkPolicy` and `GlobalNetworkPolicy`
resources, plus Kubernetes `NetworkPolicy` and `ClusterNetworkPolicy`. Users import YAML files or edit YAML directly in the browser; the app parses
them and renders an interactive node/edge diagram (React Flow) with human-readable
explanations. No backend, no API calls, no routing — everything runs in the browser.

## Repository Structure

```
/                           Repo root (configs, Makefile, index.html)
/vite-plugins/              Build-time Vite plugins (csp.ts: the Content-Security-Policy meta tag)
/e2e/                       Playwright browser tests (run against the production build)
/src/
  deployment/               Profile schema and theme startup script
  main.tsx                  Entry point
  App.tsx                   Root component (wraps PolicyProvider)
  index.css                 Global styles, Tailwind import, CSS variables
  context/                  React Context + useReducer state management
  hooks/                    Reusable React hooks (debounce, etc.)
  types/                    TypeScript type definitions (calico.ts, graph.ts)
  lib/parser/               YAML parsing and validation (no React)
  lib/transform/            Policy → React Flow nodes/edges (no React)
  lib/explain/              Policy → human-readable text (no React)
  lib/matcher/              Selector parsing, rule matching, access testing (no React)
  lib/urlPolicy.ts          Deep-link policy encode/decode (lz-string)
  components/Layout/        App shell, panel layout, examples/URL modals
  components/Editor/        Editable CodeMirror YAML editor with live parsing
  components/Visualization/ React Flow canvas, custom nodes, custom edges
  components/Explanation/   Bottom explanation panel
  components/AccessTester/  Interactive access testing side panel
  samples/                  Embedded sample YAML strings + raw files
                            (defaultPolicy.ts: the startup policy, kept out of the lazy example catalog)
```

## Build / Lint / Dev Commands

All commands run from the repo root:

| Command           | What it does                                    |
|-------------------|-------------------------------------------------|
| `npm run dev`     | Start Vite dev server (hot reload)              |
| `npm run build`   | TypeScript check (`tsc -b`) then Vite build     |
| `npm run lint`    | ESLint (flat config, v9)                        |
| `npm run preview` | Serve production build locally                  |
| `npm run test`    | Run Vitest test suite (single run)              |
| `npm run test:watch` | Run Vitest in watch mode                     |
| `npm run test:e2e` | Playwright browser tests (build first)         |
| `npx tsc --noEmit`| Type-check only (no build output)               |

The npm dev, build and Vitest scripts prepare `src/generated/profile/` first.
Run `npm run profile` before invoking tools directly in a clean checkout.
Set `DEPLOYMENT_PROFILE=examples/ocean` for both build and browser tests to
exercise the example. Unset it for standalone. Never commit generated files.

A `Makefile` is provided for convenience: `make dev`, `make test`, `make build`, etc.
Run a single test with: `npx vitest run src/path/to/file.test.ts`

**Browser tests** (`e2e/`, Playwright + axe, Chromium only) run against `vite preview`, so they
see the production bundle and its CSP. Rebuild before running them: `make e2e` does both, or
`npm run build && npm run test:e2e`. Run one file with `npx playwright test e2e/csp.spec.ts`.
On NixOS, Playwright's downloaded browsers do not start: use the flake's dev shell, which sets
`PLAYWRIGHT_BROWSERS_PATH` to nixpkgs' browsers. Keep `@playwright/test` and `playwright-core`
pinned to `pkgs.playwright-driver.version`. Import `test`/`expect` from `e2e/fixtures.ts`, not
`@playwright/test`: its auto fixture fails any test whose page reports a CSP violation.
Emulate media through `test.use({ contextOptions: { reducedMotion, colorScheme } })`: a top-level
`reducedMotion` option is silently ignored.
The accessibility spec runs axe in both the dark (Midnight) and light themes.

## Tech Stack

- **React 19** + **TypeScript ~5.9** + **Vite 7** (ESM-first, `"type": "module"`)
- **React Flow** (`@xyflow/react`) — node/edge diagram with drag, zoom, pan
- **CodeMirror 6** (`@uiw/react-codemirror`) — editable YAML editor with live parsing
- **Tailwind CSS v4** — via `@tailwindcss/vite` plugin (no PostCSS, no tailwind.config)
- **js-yaml** — YAML parsing
- State: React Context + `useReducer` (no Redux/Zustand)

## TypeScript Conventions

**Strict mode is ON.** The following are compiler errors, not suggestions:

- `verbatimModuleSyntax: true` — **always** use `import type { ... }` for type-only
  imports. For mixed imports, use inline `type`: `import { foo, type Bar } from '...'`
- `noUnusedLocals: true` / `noUnusedParameters: true` — no dead code
- `erasableSyntaxOnly: true` — no `enum`, no `namespace`, no parameter properties
- `noFallthroughCasesInSwitch: true`
- `strict: true` — includes strictNullChecks, noImplicitAny, etc.

**Type definitions:**
- Use `type` aliases for union types and component props
- Use `interface` for object shapes (policy specs, parse results)
- Props types use intersection: `type FooProps = NodeProps & { data: FooData }`
- Avoid `any` — use `unknown` and narrow with type guards
- Non-null assertion (`!`) only when guaranteed (e.g., `Map.get()` after `Map.has()`)

## Browser Support (Baseline)

- Use [Baseline](https://web.dev/baseline) **Widely available** features freely.
- **Newly available** features only as progressive enhancement, with a working fallback.
- Respect `prefers-reduced-motion`: `usePrefersReducedMotion()` (`src/hooks/`) turns off edge dash
  animation (`policyToGraph`'s `reducedMotion` option) and makes structural `fitView` instant
  (`motionDuration`). New animations follow the same rule.

## Content-Security-Policy

The production build carries an enforced CSP meta tag, written by `vite-plugins/csp.ts`
(build only: the dev server's React Refresh preamble is an inline script). It includes Trusted Types.

- No inline scripts and no inline event handlers; scripts are same-origin files (see `src/deployment/init.ts`).
- No `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `dangerouslySetInnerHTML`; build DOM with React.
- New external hosts (fetch, images, fonts, scripts) need an edit to the policy in `vite-plugins/csp.ts`
  and its test. `connect-src` already allows any `https:`/`http:` URL for policy URL loading.
- nginx (`docker/security-headers.conf`) adds only `frame-ancestors`, which a meta tag cannot carry.
  Both policies are enforced, so a header can never relax the meta policy.
- The GitHub Pages copy (`sbulav.github.io`, `copy-calico`) rewrites the meta tag for Google Analytics
  and drops Trusted Types there, because gtag.js writes to DOM script sinks. This repo itself has no analytics.
  Keep the meta tag a single `<meta http-equiv="Content-Security-Policy" ...>` line so that rewrite keeps working.

## Code Style

**Formatting (no Prettier configured — maintain manually):**
- 2-space indentation, no tabs
- Always semicolons
- Single quotes in TS/JS, double quotes in JSX attributes
- Trailing commas in multiline constructs
- No enforced line length, but keep logic readable

**Imports — order by group, blank line between groups:**
1. React / framework (`react`, `react-dom`)
2. Third-party libraries (`@xyflow/react`, `js-yaml`, etc.)
3. Internal modules (relative paths: `../../lib/...`, `../../context/...`)
4. CSS / side-effect imports (`./index.css`, `@xyflow/react/dist/style.css`)

No path aliases — use relative paths only.

**Naming:**
- Files: PascalCase for components (`PolicyNode.tsx`), camelCase for logic (`yamlParser.ts`)
- Components: PascalCase function names; React Flow node/edge components get `Component` suffix
- Functions: camelCase; `handle*` prefix for event handlers, `on*` for callbacks from libs
- Types/interfaces: PascalCase; props suffixed with `Props`
- Constants: `UPPER_SNAKE_CASE` for module-level constants
- Variables: camelCase

## React Patterns

**Component structure:**
- Use `function` declarations (not arrow functions) for components
- One main exported component per file
- Small helper components can live in the same file (not exported)
- Default exports for components; named exports for hooks and utilities

**Memoization:**
- `React.memo()` on React Flow custom node/edge components (they re-render often)
- `useCallback` for event handlers and functions passed as props
- `useMemo` for stable reference objects
- Do NOT memo layout or page-level components

**State management:**
- Global state via split contexts (`PolicyStateContext` / `PolicyDispatchContext`, useReducer
  with discriminated union actions). Use `usePolicyState()` / `usePolicyDispatch()`; prefer
  dispatch-only in memoized React Flow nodes so state changes don't re-render them
- Local UI state (panel width, collapsed) via `useState`
- `useRef` for DOM element references

**Error handling:**
- Parser returns `{ policy: T | null, error: string | null }` — never throws
- Context hooks throw if used outside provider (programmer error)
- Display parse errors in UI (red banner below YAML editor)
- File import (picker or a file dropped on the editor) goes through one `importPolicyFile` in
  `AppLayout.tsx`, capped at `MAX_POLICY_YAML_CHARS`. File drops are caught in the capture phase so
  CodeMirror does not insert the file text; dropped text still goes to the editor
- No error boundaries currently — add one if implementing async operations

## Styling

- **Tailwind CSS v4** utility classes — no CSS modules, no CSS-in-JS
- Six themes (`midnight` default dark, `light`, `ember`, `dracula`, `nord`, `catppuccin`), picked
  from the header Settings menu and saved in localStorage `calico-visualiser:theme`. With nothing
  saved the OS preference decides (dark → midnight, light → light)
- Colour only through **semantic tokens**: `bg-canvas`/`surface`/`raised`, `border-line`,
  `text-fg`/`fg-strong`/`fg-soft`/`fg-muted`, `accent`, the actions `allow`/`deny`/`log`/`pass`,
  `success`, and `tone-*` hues. Hues come in three strengths: `<hue>` for fills, borders and edges,
  `<hue>-fg` for text, `<hue>-fg-strong` for emphasised text. Opacity modifiers work (`bg-allow/20`)
- Raw palette classes (`text-slate-400`) and hex colours in `.tsx` fail `src/components/themeTokens.test.ts`.
  Inline styles and React Flow colours use `var(--theme-*)`
- Each theme sets raw `--theme-*` vars on `<html data-theme>`; `@theme inline` in `index.css` maps
  them to utilities. Midnight spells out Tailwind's own values so the original look is unchanged;
  other themes set base hues and derive `-fg` strengths with `color-mix` toward `--theme-tint`
- Spots that were hex before themes (edge strokes, the editor caret and selection, the rule
  highlight, the focus outline) read dedicated vars (`--theme-edge-*`, `--theme-editor-accent`,
  `--theme-rule-highlight`, `--theme-focus`). Midnight pins them to the old hex values; other
  themes default them to the base hues
- `src/deployment/init.ts` runs before paint as a hashed same-origin script.
  The resolver tries the optional adapter, local storage, then the OS default.
  Only explicit changes write preferences.
- Adding a built-in theme requires a block in `src/index.css` and an entry in
  `src/deployment/profile.ts`. Settings and the startup script use the same
  registry. Distributor themes and header code belong in a build profile.
- Inline `style={}` only for dynamic values (widths, computed colors)
- React Flow overrides use `!important` in global CSS and `!` prefix in Tailwind

## Key Domain Concepts

- **NetworkPolicy**: namespace-scoped Calico policy (`projectcalico.org/v3`)
- **GlobalNetworkPolicy**: cluster-scoped Calico policy
- **ClusterNetworkPolicy**: cluster-scoped Kubernetes policy (`policy.networking.k8s.io/v1beta1`; `v1alpha2`
  is still accepted, the schemas are identical)
  with a `tier` (`Admin` before NetworkPolicy, `Baseline` after) and a `priority`. It has no
  implicit deny: unmatched traffic passes to later policies and tiers (`'pass'` default)
- **Rule categories**: rules are classified as `outsideCluster`, `inNamespace`, or `inCluster`
  based on CIDR ranges (RFC 1918 / CGNAT / link-local) and selectors; domain-name peers are
  `outsideCluster`, node peers are `inCluster`
- **Actions**: `Allow` (green), `Deny` (red), `Log` (amber), `Pass` (blue)
- **ResolvedPolicy**: parsed + normalized policy object used throughout the app

## Adding New Features

1. New Calico fields → update `types/calico.ts`, then `yamlParser.ts`, `policyToGraph.ts`, `policyExplainer.ts`
2. New node types → add component in `components/Visualization/nodes/`, register in `PolicyFlow.tsx` `nodeTypes`
3. New edge types → add component in `components/Visualization/edges/`, register in `PolicyFlow.tsx` `edgeTypes`
4. New rule categories → update `RuleCategory` type in `graph.ts` and `classifyRule()` in `policyToGraph.ts`

## Common Pitfalls

- `verbatimModuleSyntax` will fail the build if you use `import { SomeType }` without `type`
- React Flow nodes must be registered in the `nodeTypes` object outside the component (not inline)
- Tailwind v4 has no config file — customization is CSS-based (`@theme` in CSS)
- The app has no router; do not add route-based code splitting
- Sample YAML is embedded as strings in `samples/index.ts` (not loaded from files at runtime)
