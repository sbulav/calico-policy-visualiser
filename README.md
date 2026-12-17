# Calico & Kubernetes Network Policy Visualiser

A browser-based tool for visualizing Calico and Kubernetes network policies. Import YAML, see an interactive graph, highlighted source, and plain-English explanation. Everything runs client-side.

<img height="2150" alt="Calico Policy Visualiser screenshot" width="100%" src="https://github.com/user-attachments/assets/bce9bd3a-03f3-4ce3-98fd-d4fc0308508e" />

> **Try it now** — a live version is available at <https://sbulav.github.io/calico-visualiser/>

## Motivation

Cilium has the free [Network Policy Editor](https://editor.networkpolicy.io/) for Kubernetes network policies. Calico does not. Its visualization tools are in the paid Cloud and Enterprise versions.

This project is a free alternative. Load your Calico or Kubernetes NetworkPolicy YAML. Get a graph of rules by traffic scope. See a text breakdown of what the policy allows or blocks.

## Features

- **Three panels**: YAML editor, graph visualization, explanation text. They sync on hover and selection.
- **YAML editor**: Editable CodeMirror editor with syntax highlighting. Edit the YAML directly and the graph and explanation update live (debounced at 400 ms). While the YAML is mid-edit and temporarily invalid, the last valid visualization stays on screen and an error banner shows the parse issue. Hover a rule in the graph to highlight the matching YAML lines and scroll to them.
- **Graph**: React Flow canvas. Central policy node connects to six rule categories (three for ingress, three for egress). Edges show action colors: green for Allow, red for Deny, amber for Log or mixed, blue for Pass.
- **Rule groups**: Outside Cluster (CIDRs), In Namespace (pod selectors), In Cluster (cross-namespace). Each has rule cards with ports, selectors, services, and negation fields.
- **Inferred access**: Graph shows if Kubernetes DNS, any pod in namespace, or everything in cluster is allowed, denied, or uncertain. Defaults start as deny but catch-all rules override. A ClusterNetworkPolicy has no implicit deny, so unmatched traffic shows as passed to later policies and tiers.
- **Explanation**: Bottom panel with policy details, flag descriptions (doNotTrack, preDNAT, applyOnForward), effective defaults, and per-rule text. Recognizes 20 well-known ports like Redis (6379), K8s API (6443), PostgreSQL (5432).
- **Supported resources**:
  - **Calico** `projectcalico.org/v3`: `NetworkPolicy`, `GlobalNetworkPolicy` (full existing support)
  - **Kubernetes** `networking.k8s.io/v1`: `NetworkPolicy` (pod/namespace selectors, `ipBlock` with `except`, named ports, `endPort`, policyTypes defaults)
  - **Kubernetes** `policy.networking.k8s.io/v1beta1` and `v1alpha2` (same schema): `ClusterNetworkPolicy` (`Admin` and `Baseline` tiers, priority, namespace and pod subjects, `Accept` / `Deny` / `Pass` actions, namespace, pod, node, network and domain-name peers; node and domain-name peers are experimental upstream, not converted by Calico 3.32, and not evaluated by the access tester)
- **Samples**: Built-in examples for Calico policies, Kubernetes NetworkPolicy and ClusterNetworkPolicy.
- **Privacy**: No backend. Policies stay in the browser, with two exceptions: `?url=` fetches the URL you confirm, and a `?policy=` query link sends the policy to the hosting server as part of the request (and possibly its logs). Share links use `#policy=`, which stays in the browser.

## Quick start

### With Docker

```sh
docker run --rm -p 8080:8080 ghcr.io/sbulav/calico-policy-visualiser:latest
```

Open <http://localhost:8080>. The image serves the static SPA with Nginx and exposes a `/health` endpoint for container and Kubernetes probes.

To build locally:

```sh
docker build -t calico-policy-visualiser .
```

The Dockerfile supports private base-image mirrors without changing the file:

```sh
docker build \
  --build-arg NODE_IMAGE=your-registry/node:22-alpine \
  --build-arg NGINX_IMAGE=your-registry/nginx:1.30-alpine \
  -t calico-policy-visualiser .
```

### Kubernetes

```sh
kubectl apply -f deploy/kubernetes/calico-policy-visualiser.yaml
```

The example creates a `Deployment` and `ClusterIP` `Service` on port 80. The container runs as a non-root user with a read-only root filesystem, all capabilities dropped and the `RuntimeDefault` seccomp profile; nginx writes its temporary files to `emptyDir` volumes. The image tag is pinned to a release, so bump it when you upgrade. Copy `deploy/kubernetes/ingress.example.yaml` if you want to expose it through an ingress controller.

### With Nix

```sh
nix develop
make init  # npm install
make dev   # http://localhost:5173
```

### Without Nix

Node.js 22.13 or later.

```sh
npm install
npm run dev  # http://localhost:5173
```

Load a sample or import YAML. Hover rules in the graph. Read the explanation.

## Usage

Click **Import YAML** in the toolbar and pick a `.yaml` or `.yml` file with:

- Calico `NetworkPolicy` / `GlobalNetworkPolicy` (`projectcalico.org/v3`),
- Kubernetes `NetworkPolicy` (`networking.k8s.io/v1`), or
- Kubernetes `ClusterNetworkPolicy` (`policy.networking.k8s.io/v1beta1` or `v1alpha2`)

Or use one of the sample buttons to load a built-in example. You can also type or paste YAML directly into the editor — the visualization updates as you type.

In the graph:
- Drag nodes to rearrange.
- Zoom with mouse wheel or on-screen controls.
- Hover rule cards, or focus them with Tab, to highlight the corresponding YAML lines.

Resize panels by dragging the divider handles, or focus a handle and use the arrow keys (Home and End jump to the limits). Collapse the explanation panel with its toggle.

Example: load the NetworkPolicy sample. One ingress rule appears in the "In Cluster" group. The edge is green (Allow). The explanation panel shows "[ALLOW] incoming TCP to port 6379 (Redis)".

## Deep links (auto-load policy from URL)

The app can auto-load a policy from the URL. This is useful for integrating with other tools (e.g., a Kubernetes policy viewer) so users can click a link and land here with the policy already loaded.

Supported parameters (query string or hash):

- `?url=` — fetch YAML from a remote URL (recommended for real policies)
- `?policy=` — inline YAML (useful for short examples)
- `?policy=lz:` — inline LZ-String compressed YAML (recommended for longer inline policies)
- `#policy=` — same as `?policy=`, but in the hash fragment

Examples (GitHub Pages):

```text
https://sbulav.github.io/calico-visualiser/?url=https%3A%2F%2Fexample.com%2Fpolicies%2Fdefault-deny.yaml
https://sbulav.github.io/calico-visualiser/?policy=apiVersion%3Aprojectcalico.org%2Fv3%0Akind%3ANetworkPolicy%0A...
https://sbulav.github.io/calico-visualiser/?policy=lz:N4Igzg9gTgpgBAHjAJgQwE4EsBOBLAOwA0IAnAsQG4C2ARhAHoB8c8A===
https://sbulav.github.io/calico-visualiser/#policy=apiVersion%3Aprojectcalico.org%2Fv3%0Akind%3ANetworkPolicy%0A...
https://sbulav.github.io/calico-visualiser/#policy=lz:N4Igzg9gTgpgBAHjAJgQwE4EsBOBLAOwA0IAnAsQG4C2ARhAHoB8c8A===
```

Notes:

- `?url=` does not fetch on its own: the app shows the URL and fetches it only after you confirm. Only `http` and `https` URLs are accepted.
- `?url=` requires the remote server to allow cross-origin requests (CORS). Redirects are followed, so the policy may come from a different host than the one shown.
- Inline `?policy=` is limited by URL length. To avoid proxy and browser limits, treat ~2 KB total URL as a safe ceiling and prefer `?url=` for larger policies.
- `?policy=lz:` is compressed and more space-efficient, but still subject to URL length limits.

Encoding example (JS):

```js
import { compressToEncodedURIComponent } from 'lz-string';

const param = `lz:${compressToEncodedURIComponent(yaml)}`;
const url = `https://sbulav.github.io/calico-visualiser/?policy=${param}`;
```

## Optional deployment profiles

Distributors can add branding, navigation and theme preferences while building the same release as the standalone app. Schema 1 is unreleased, targeted for `v0.14.0`. Pin the first tag listing deployment profiles in the [changelog](CHANGELOG.md) once published. The stock Docker image always uses the standalone profile.

Try the [Ocean example](examples/ocean) from the repository root with Node.js 22.13 or later.

```sh
npm ci
DEPLOYMENT_PROFILE=examples/ocean npm run build
npm run preview
```

Open Settings to see Ocean alongside the six built-in themes. The example uses session storage to simulate a distributor preference. To develop with the same profile, run `DEPLOYMENT_PROFILE=examples/ocean npm run dev`. Restart after changing profile files. Run `npm run build` with the variable unset to restore the standalone output.

### Schema 1

Set `DEPLOYMENT_PROFILE` to a trusted local directory. Its only required file is `profile.json`. A minimal profile contains `{"schemaVersion":1}`. See the [complete manifest](examples/ocean/profile.json) for all fields.

| Optional field | Meaning |
| --- | --- |
| `title` | Plain text for both the browser tab and the header. |
| `logo`, `favicon` | Paths relative to the profile directory. Supported formats are SVG, PNG, ICO, JPEG and WebP. |
| `extraThemes` | Array of objects with a unique lowercase `id` (letters, digits and hyphens, starting with a letter), a display `label` and a `scheme` of `dark` or `light`. Requires a non-empty `theme.css` with the corresponding palette for each ID. |
| `defaults` | Optional `dark` and `light` IDs matching their respective schemes. Defaults are `midnight` and `light`. |

### Optional files

Bundle dependencies into each file before building. Adapters run with the app's privileges and can see policy content. Review them as application code. Keep secrets out of the directory and use self-contained files compatible with the same-origin CSP and Trusted Types.

- [header.js](examples/ocean/header.js) exports `mountHeader(element)`. Render navigation inside the supplied element before the brand. Return a function that removes listeners and releases resources. React can mount, clean up and mount again in development. Use DOM methods and respect keyboard focus and reduced motion.
- [preferences.js](examples/ocean/preferences.js) exports synchronous `readTheme()` and `writeTheme(id)`. Return a supported ID or `null` from the reader. The reader runs before paint, so keep the module small and free of startup side effects, network calls and UI imports. The first valid value wins, in order of adapter, local storage (`calico-visualiser:theme`), then the OS scheme default. Only selecting a theme writes to both stores. Either store can fail independently.
- [theme.css](examples/ocean/theme.css) loads after the base styles. Define the semantic variables from [src/index.css](src/index.css) on `:root[data-theme="your-id"]`, including editor, graph and focus colours. Use `[data-app-header]`, `[data-deployment-header]`, `[data-app-brand]` and `[data-app-actions]` to style the header, navigation slot, brand and action group.

The build stages only the selected inputs in `src/generated/profile/` and replaces that directory on each run. Keep source profiles elsewhere. An invalid profile stops the build. Deploy only the completed `dist/` directory, including the hashed theme startup script.

## Development

### Container Publishing

The GitHub Actions workflow in `.github/workflows/container.yml` validates the app with `lint`, `test`, and `build`, then publishes an OCI image to GitHub Container Registry on default-branch and `v*` tag pushes. Pull requests build the image but do not push it.

Published tags include branch names, `sha-<shortsha>`, semantic versions from tags like `v0.9.2`, and `latest` from the default branch.

Set repository variables `NODE_IMAGE` and `NGINX_IMAGE` if CI should build from private base-image mirrors.

### Commands

| Command | What it does |
|---------|--------------|
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | Type-check and production build to `dist/` |
| `npm run test` | Run Vitest tests |
| `npm run test:watch` | Tests in watch mode |
| `npm run test:e2e` | Browser tests (Playwright) against the production build; run `npm run build` first |
| `npm run lint` | ESLint check |
| `npm run preview` | Serve built app locally |
| `npx tsc --noEmit` | Type-check only |

`make` targets mirror these (e.g., `make test`, `make build`, `make lint`, and `make e2e`, which builds first). Run `make help` for the full list.

### Project structure

```
e2e/              Playwright browser tests
vite-plugins/     Deployment preparation, document head and Content-Security-Policy
src/
  deployment/     Profile schema and theme startup script
  main.tsx        Entry point
  App.tsx         Root (PolicyProvider + layout)
  index.css       Tailwind v4, CSS variables, overrides
  context/        React Context + useReducer state
  hooks/          Reusable React hooks (debounce, etc.)
  types/          Calico and graph type definitions
  lib/
    formatPort.ts Shared port formatting
    ipUtils.ts    IP/CIDR helpers
    parser/       YAML parsing and validation
    transform/    Policy to React Flow nodes and edges
    explain/      Policy to human-readable text
    matcher/      Selector parsing, rule matching, access testing
  components/
    Layout/       App shell, resizable panels
    Editor/       CodeMirror YAML editor (editable, with live parsing)
    Visualization/  React Flow canvas, custom nodes, edges
    Explanation/  Bottom explanation panel
    AccessTester/ Interactive access testing panel
  samples/        Built-in YAML examples
```

### Tech stack

- React 19, TypeScript 5.9, Vite 7
- React Flow (@xyflow/react) for the graph
- CodeMirror 6 (@uiw/react-codemirror) for YAML
- Tailwind CSS 4 with semantic theme tokens; six themes (Midnight, Light, Ember, Dracula, Nord, Catppuccin) under Settings
- js-yaml for parsing
- Vitest 4 for tests
- State: React Context + useReducer (no external state library)

Strict TypeScript with `verbatimModuleSyntax`, `noUnusedLocals`, `noUnusedParameters`, and `strictNullChecks`.

## Testing

### Unit tests

470 tests across 18 files (Vitest).

| File | Tests | Covers |
|------|-------|--------|
| `yamlParser.test.ts` | 99 | Parsing, validation, Calico + Kubernetes + ClusterNetworkPolicy fields |
| `yamlLineMapper.test.ts` | 10 | Line ranges for editor highlighting |
| `policyToGraph.test.ts` | 100 | Rule groups, edges, inferred statuses, defaults, reduced motion |
| `policyExplainer.test.ts` | 56 | Text sections, port names, rule descriptions |
| `selectorParser.test.ts` | 37 | Calico selector expression parsing and evaluation |
| `ruleMatcher.test.ts` | 37 | Rule matching against traffic specifications |
| `accessTester.test.ts` | 25 | End-to-end access verdict evaluation |
| `k8sSelector.test.ts` | 10 | Kubernetes label selector normalization |
| `ipUtils.test.ts` | 23 | CIDR containment, private range coverage, port/CIDR validation |
| `samples.test.ts` | 38 | Built-in samples parse without errors or warnings |
| `urlPolicy.test.ts` | 8 | Deep-link encoding, fetch URL validation, size-limited reads |
| `portInput.test.ts` | 4 | Access tester port validation |
| `useResizeHandle.test.ts` | 7 | Panel resize keyboard handling and clamping |
| `usePrefersReducedMotion.test.ts` | 2 | Instant transitions under reduced motion |
| `policyContextDef.test.ts` | 1 | Reducer: highlights and errors on policy changes |
| `theme.test.ts` | 7 | Theme names, stored choice, OS preference fallback |
| `themeTokens.test.ts` | 3 | Components use semantic colour tokens only |
| `csp.test.ts` | 3 | The Content-Security-Policy meta tag in the build |

```sh
npm run test                                          # all tests
npx vitest run src/lib/parser/yamlParser.test.ts      # single file
```

### Browser tests

29 Playwright tests across 8 files in `e2e/`, in Chromium only. They run against `vite preview`,
so they test the production bundle and its enforced Content-Security-Policy: any CSP violation
fails the test. They cover the CSP and Trusted Types, axe accessibility scans in the dark and
light themes, dialog focus, keyboard panel resizing, the access tester, the lean first load,
reduced motion and drag-and-drop import.

```sh
make e2e                                    # build, then all browser tests
npm run build && npm run test:e2e           # the same without make
npx playwright test e2e/csp.spec.ts         # single file (after a build)
```

Install Chromium once with `npx playwright install chromium`. On NixOS use the flake's dev
shell (`nix develop`) instead: it points Playwright at the browsers from nixpkgs.

## License

MIT. See [LICENSE](LICENSE). Author: Sergei Bulavintsev.
