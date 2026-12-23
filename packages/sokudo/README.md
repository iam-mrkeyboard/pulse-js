# sokudo

The Sokudo framework package: fine-grained signals, a `.pulse` single-file-component
compiler, server rendering with in-place hydration, a Bun dev server that reloads on change, and a
production build that ships **zero JavaScript for pages without reactive code**.

> Pre-1.0: a minor release may break APIs, with a migration note in the
> [CHANGELOG](https://github.com/iam-mrkeyboard/pulse-js/blob/master/CHANGELOG.md).
> [Engineering docs](https://github.com/iam-mrkeyboard/pulse-js/blob/master/docs/README.md).

## Install

You need [Bun](https://bun.sh) 1.4 or newer.

```bash
bun create sokudo my-app
cd my-app
bun install
bun run dev
```

To add it to a project you have: `bun add sokudo`.

## CLI

```bash
sokudo dev       # dev server on port 3000; CSS edits apply live, other edits reload the page
sokudo build     # SSR every page, bundle client JS only where needed
sokudo preview   # serve dist/
sokudo analyze   # dependency graph / which components are interactive
```

`dev` and `preview` listen on `localhost`. Add `--host` to open them to your network, for
example to test on a phone. Behind a tunnel or a proxy with its own name, add that name to
`devServer.allowedHosts`.

## Exports

| Specifier | Contents |
|-----------|----------|
| `sokudo` | `build`, `SokudoBundler`, `createDefaultConfig`, `DependencyAnalyzer`, `ComponentCompiler`, `TemplateTransformer`, `CSSScoper`, `DevServer`, `SSRRenderer`, runtime re-exports, `VERSION` |
| `sokudo/runtime` | `createSignal`, `createEffect`, `createMemo`, `createSelector`, `createRoot`, `batch`, `untrack`, `onCleanup` |
| `sokudo/runtime/dom` | `walk`, `template`, `text`, `setAttribute`, `on`, …, and helpers for compiled components (`mountPrimitives` is deprecated) |
| `sokudo/runtime/list` / `sokudo/runtime/show` | `List`, `Show` primitives |
| `sokudo/runtime/hydration` | `hydrate`, `renderToString` (`hydrateAll` is an unused leftover, to be removed: #96) |
| `sokudo/compiler` | `ComponentCompiler`, `TemplateTransformer` |
| `sokudo/cli` | CLI entry |

The build and dev server also resolve the legacy `pulse/runtime*` and `pulse-framework/runtime*` specifiers for one release.

## Template syntax notes

- `{expression}` is evaluated everywhere in markup, including `<pre>`, `<code>`,
  `<textarea>` and `<title>`. Only `<script>` and `<style>` bodies are raw.
- Add `is:raw` to an element to emit its children literally (code samples with
  braces). The attribute is removed from the output. For one literal brace use
  `&#123;` / `&#125;`.
- HTML comments and comments before the first markup (for example a `// header`
  above `<script>`) are never rendered.
- Whitespace follows HTML rules: runs collapse to one space, indentation between
  block elements is dropped, a space next to inline content is kept, `<pre>` and
  `<textarea>` keep whitespace verbatim.

## Content Security Policy

The compiler turns every template into plain JavaScript. The markup only refers
to event handlers by id (`data-on-click="<tag>:3"`). The runtime never evaluates
strings (no `eval` / `new Function`), and production pages load their JS from
external files. Styles are CSP-safe too: `sokudo build` links each page's
component CSS from a hashed stylesheet (`assets/page-<route>-<hash>.css`), turns
static `style="…"` attributes into generated classes, and style bindings write
through CSSOM (`el.style.cssText`). Production pages therefore work under:

```
Content-Security-Policy: default-src 'self'; object-src 'none'; base-uri 'self'
```

`sokudo dev` uses no inline scripts either (it works under `script-src 'self'`);
in dev, component CSS stays inline. An expression that is not valid JavaScript
fails the build.

## When does a page ship JavaScript?

A component is interactive when its script uses the reactive API
(`createSignal`, `createMemo`, `createEffect`, `createSelector`, `createRoot`,
`onCleanup`, `batch`, `untrack`), or browser APIs
(`window`, `document`, `localStorage`, timers, `fetch`, observers, …), or when its
markup has event handlers (`onClick={…}`) or `bind:`. Interactivity is inherited from imported components.
Everything else, including `let`/`const` data rendered with `List`/`Show`, is
rendered on the server and ships no JS.

## Source maps

Off by default: a source map publishes your source. `build.sourcemap: true` writes an
external `.map` next to every JS asset and links it with `//# sourceMappingURL`.

## Files in `public/`

`public/logo.svg` is `/logo.svg` in development and in the build. Names that start with a
dot are left out, except `.well-known`.

## When a page fails to render

An error while a page renders on the server fails the build, with the name of the page.
For pages that can only run in a browser, `build.ssrErrors: 'warn'` ships the page empty
and lets its script fill it.

## Layout

See [docs/development/setup.md](https://github.com/iam-mrkeyboard/pulse-js/blob/master/docs/development/setup.md#repository-layout) and
[docs/architecture/system.md](https://github.com/iam-mrkeyboard/pulse-js/blob/master/docs/architecture/system.md).
