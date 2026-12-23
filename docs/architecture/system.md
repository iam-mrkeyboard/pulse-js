# System architecture

**Updated** 2026-12-18 for v0.18.0 plus the Sokudo rename. The reasons behind each part are in the [decision records](../decisions/README.md). What each part must do is in the [specs](../specs/).

## Overview

```text
  src/pages/*.pulse, src/components/*.pulse
        │
        ▼
 ┌──────────────────────── packages/sokudo (Bun) ─────────────────────────┐
 │ Compiler                                                                │
 │   UnifiedParser ─ splits <script> / template / <style>                  │
 │   compileScript ─ the script as setup code; names of signals → calls    │
 │   TemplateTransformer ─ HTML → static markup + bindings + closures      │
 │   ComponentCompiler ── emits an ES module per component                 │
 │   scopeCss ──────────── scopes <style> to the component                 │
 │                                                                         │
 │ sokudo build                          sokudo dev                        │
 │   dependency graph, static or         Bun.serve: renders pages on       │
 │   interactive per page                request, serves compiled modules  │
 │   Bun.build: one hydration entry      and /runtime/*, watches files,    │
 │   per interactive page + chunks       WebSocket reload                  │
 │   SSR in happy-dom → HTML + markers                                     │
 │   per-page CSS, gzip/brotli, manifest                                   │
 └──────────────┬──────────────────────────────────────────────────────────┘
                ▼
  dist/  index.html · <route>/index.html · assets/page-*.js|css · chunk-*.js
                │
                ▼  browser (interactive pages only)
 ┌──────────────────────── runtime (sokudo/runtime/*) ────────────────────┐
 │ core       signals, effects, memos, roots, selector, batch             │
 │ dom        template cloning, path walk, bindings, event delegation     │
 │ list/show  keyed List reconcile, Show branches                         │
 │ hydration  hydrate(Page, #app): adopt server DOM via data-p-* markers  │
 └────────────────────────────────────────────────────────────────────────┘
```

## Packages

| Path | npm | Role |
| --- | --- | --- |
| `packages/sokudo` | `sokudo` | Compiler, runtime, SSR, dev server, build and CLI. Subpath exports: `sokudo`, `sokudo/runtime`, `sokudo/runtime/dom`, `sokudo/runtime/list`, `sokudo/runtime/show`, `sokudo/runtime/hydration`, `sokudo/compiler`, `sokudo/cli`. |
| `packages/create-sokudo` | `create-sokudo` | `bun create sokudo` scaffolder, one template (`templates/basic`) |
| `packages/vscode-extension` | (Marketplace) | Language server and grammar for `.pulse`. Own lockfile and version; not a workspace ([0008](../decisions/0008-monorepo-layout.md)). |
| `apps/docs` | private | The documentation website, built with Sokudo. Its 30 pages are the main integration test. |
| `examples/counter` | private | The smallest app: one static page, one interactive page |
| `benchmarks/js-framework-benchmark` | — | Keyed entry for krausest/js-framework-benchmark, with a vendored runtime copy ([#23](https://github.com/iam-mrkeyboard/pulse-js/issues/23)) |
| `benchmarks/micro` | private | Headless-Chrome micro benchmarks |

Inside `packages/sokudo/src`:

| Folder | Contents | Runs in |
| --- | --- | --- |
| `runtime/` | `core.ts`, `dom.ts`, `ranges.ts`, `hydration.ts`, `ssr-markers.ts`, `primitives/list.ts`, `primitives/show.ts` | Browser and SSR |
| `server/` | The compiler (`component-compiler.ts`, `template-transformer.ts`, `template-codegen.ts`, `html-nesting.ts`, `script-compiler.ts`, `scope.ts`), SSR (`ssr.ts`), the Bun plugin (`sokudo-plugin.ts`), the dev server, HMR and error overlay | Bun |
| `bundler/` | `SokudoBundler` (`index.ts`), dependency analysis, compression, config types, and `compiler/` (HTML parser, CSS scoper, validator) | Bun |
| `cli/` | `sokudo` commands | Bun |
| `compiler/` | Re-exports the compiler as `sokudo/compiler` | Bun |
| `dev/`, `llm/` | Modules no code imports ([#21](https://github.com/iam-mrkeyboard/pulse-js/issues/21)) | — |

The compiler living under `server/` and `bundler/compiler/` is historical. Splitting the package by runtime, compiler, server and CLI is [#20](https://github.com/iam-mrkeyboard/pulse-js/issues/20).

## Compiler

1. **Split.** `UnifiedParser` separates `<script>`, `<style>` and the template, and drops leading file-header comments.
2. **Script.** `compileScript` parses it as JavaScript and keeps every statement, in order. It notes what each top-level name is (signal, memo, function, prop, …). `scope.ts` then finds where those names are read, skipping parameters and locals, and turns reads of state into calls. Templates use the same rules ([0018](../decisions/0018-scripts-as-javascript.md)).
3. **Template.** `TemplateTransformer` walks the parsed HTML. Static markup stays as HTML. Each `{expr}`, `attr={expr}`, `<List>`, `<Show>`, component and `<slot>` becomes an operation with a child-index path. `on*` handlers go in a table that the markup refers to. Markup that a browser would rearrange is an error. A template that is one element stays that element, and any other becomes a range between two comments ([0019](../decisions/0019-no-wrapper-elements.md)). Static `style="…"` becomes a `ps-` class.
4. **Emit.** `ComponentCompiler` writes an ES module whose default export builds or adopts the component. `TemplateCodegen` prints the operations as DOM code: clone or take the server's nodes, walk, mount, bind ([0016](../decisions/0016-templates-as-dom-code.md)).
5. **Style.** `scopeCss` reads the CSS with Lightning CSS, ends every selector in the component's scope class `s-<hash>`, and gives animations a scoped name. It runs before the template, whose elements get the class. The hash covers the file's relative path and content.

The output format is specified in the [compiler–runtime contract](compiler-runtime-contract.md).

## Build

`SokudoBundler.build()` in `bundler/index.ts`, in order:

1. Glob `**/*.pulse` and build the dependency graph. Mark each page static or interactive ([0007](../decisions/0007-zero-js-static-pages-page-level-hydration.md)).
2. Write one entry per interactive page (`import Page …; hydrate(Page, document.getElementById('app'))`) and bundle all of them in one `Bun.build` call with `sokudoPlugin`, splitting on, into `assets/page-<route>-<hash>.js` and `chunk-<hash>.js`.
3. Render every page with `renderPageStrict` (`server/ssr.ts`): bundle the page for Bun, register happy-dom globals, render into `#app`, serialize ([0005](../decisions/0005-ssr-at-build-time-with-happy-dom.md)).
4. Write `assets/page-<route>-<hash>.css` per page: component CSS, generated classes ([0010](../decisions/0010-strict-style-csp.md)).
5. Write the HTML, gzip and brotli copies of files over 1 KB, and `manifest.json`. Delete files from the previous build that are listed in `.sokudo-files.json` and were not written again.

## Runtime

| Module | Size role | Loaded when |
| --- | --- | --- |
| `core` | Signals, effects, memos, roots, selector, batch, untrack, onCleanup | Every interactive page |
| `dom` | Helpers the compiled code calls (`tmpl`, `textNode`, `bind`, `setAttr`, `component`, `slot`), event delegation. Only the ones a page uses are in its bundle. | Every interactive page |
| `list` | Keyed reconcile (prefix and suffix skip, Map reuse, longest increasing subsequence for moves) | Pages that use `<List>` |
| `show` | Conditional branches | Pages that use `<Show>` |
| `hydration` | `hydrate()`, `renderToString()`, client-render fallback | Every interactive page (page entry) |

All modules together: 18,458 B minified, 7,233 B gzip (2026-12-18). Each page bundles only the modules its components import.

## Dev server

`server/dev-server.ts` serves pages compiled on request and an external hydration entry per page. It also serves the runtime by URL (`/runtime/*.js`, rewritten from `sokudo/runtime*` and legacy `pulse*` specifiers), compiled modules, and `public/`. A file watcher sends `css-update` for `.css` files and `full-reload` for everything else over `/__sokudo_hmr`. A `hot-update` path exists in the client but is never sent ([#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78)). Routes and behavior are in [specs 07](../specs/07-dev-server.md).
