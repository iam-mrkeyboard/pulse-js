# Specs 07: Development server

**Status** Describes the code on `master` (`packages/sokudo/src/server/dev-server.ts`, `hmr.ts`, `error-overlay.ts`). **Updated** 2026-12-30.

**User story.** I save a file, and the browser shows the change within a moment without losing what I was doing. When I make a mistake, the browser tells me the file, the line and how to fix it.

Requirements are numbered `DEV-FR-n`. Which files the server may serve, and on which network interfaces, is specified in the [security model](../architecture/security.md) after the current security review.

## How it works today

`sokudo dev` starts `Bun.serve` on port 3000 (`-p` to change it) and watches `.soku`, `.ts`, `.js` and `.css` files. A request for a page compiles the page and its components on demand and renders it. The browser then loads an external hydration script, `/__sokudo/hydrate.js?page=…`, which imports the runtime from `/runtime/*.js` and the compiled modules from `/__modules/…`. A WebSocket at `/__sokudo_hmr` carries reload messages.

| Route | Serves |
| --- | --- |
| `/`, `/<page>` | The page, rendered on request |
| `/__sokudo/hydrate.js?page=` | The hydration entry for a page |
| `/__sokudo_client.js`, `/__sokudo/overlay.js` | Reload client and error overlay script |
| `/__sokudo_hmr` | Reload WebSocket |
| `/runtime/*` | Runtime modules, served to the browser by URL (no import map) |
| `/__modules/*` | Source files as JavaScript |
| Any other path that is not a page | A file from `public/`, as in the build |

## Requirements

| ID | Requirement | Status |
| --- | --- | --- |
| DEV-FR-1 | Pages served in development work under `default-src 'self'`, plus a `connect-src` for the reload connection: no inline scripts or styles, no import map. | Met (v0.20) |
| DEV-FR-2 | A page in development renders the same HTML and behaves the same as in production, apart from minification and source maps. | Met (v0.19). Tests: `tests/public-files.test.ts`, and `bun run check:pages dev` compares every page with the built one |
| DEV-FR-3 | Saving a `.css` file updates styles without a reload, also one that another `.css` file imports. While it has a mistake, the page keeps its styles and the terminal names the file and line. | Met (v0.20.3), [#152](https://github.com/iam-mrkeyboard/pulse-js/issues/152) |
| DEV-FR-4 | Saving a `.soku` file replaces only the changed component, and signals keep their values. A change the runtime cannot apply in place falls back to a full reload, with a console message saying why. | Gap: every save is a full reload, [#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78). Planned for 1.0. Design input: [Bun's `import.meta.hot`](../research/bun-vs-vite.md#option-c-recommended-bun-now-plus-a-vite-plugin-after-10). |
| DEV-FR-5 | A compile or render error shows an overlay in the browser with the file, line, a code frame and a suggestion. Fixing the file clears it. | Met for everything that stops a build (v0.20.4), [#46](https://github.com/iam-mrkeyboard/pulse-js/issues/46). Tests: `tests/dev-error-page.test.ts`. A page that throws while it renders shows the reason, without a line. With `build.ssrErrors: 'warn'` it is sent empty for its script to fill, with a warning in the terminal, as in a build ([#159](https://github.com/iam-mrkeyboard/pulse-js/issues/159)). An error while a component renders is in the terminal, and the page is sent without that part |
| DEV-FR-6 | The terminal shows a correct startup time, and one line for each page rendered, each change and each error. | Met (v0.20) |
| DEV-FR-7 | The legacy import specifiers `pulse/runtime*` and `pulse-framework/runtime*` do not resolve. | Met (v0.20). They worked in v0.19, the release of the rename |
| DEV-FR-8 | A busy port is reported in one line, or the next free port is used. | Met (v0.20): [CLI-FR-3](06-cli-and-config.md#commands) |
| DEV-FR-10 | Every file a component imports by path works in the browser as it does in a build: code, also without an extension, data (`.json`, `.jsonc`, `.toml`, `.yaml`), text, and images and other files, which give a URL. `with { type: 'text' }` works too, also for code and CSS. This includes files outside the project, such as `../../../shared/util` in a monorepo ([#305](https://github.com/iam-mrkeyboard/pulse-js/issues/305), `tests/outside-the-project.test.ts`): only the ones that code imports are sent, and saving one updates the page. | Met (v0.20.4; CSS in v0.21), [#194](https://github.com/iam-mrkeyboard/pulse-js/issues/194), [#223](https://github.com/iam-mrkeyboard/pulse-js/issues/223). Tests: `tests/file-imports.test.ts`, `tests/css-as-data.test.ts` |

## What it answers

| ID | Requirement | Status |
| --- | --- | --- |
| DEV-FR-11 | Packages a component or a file imports by name (`import { chunk } from 'lodash-es'`), and files by an alias in `tsconfig.json`, work in the browser as they do in a build. Packages are bundled together, so one that several others use is there once. A package that cannot be bundled is named in the terminal and the console, and does not stop other pages. | Met (v0.20.3), [#118](https://github.com/iam-mrkeyboard/pulse-js/issues/118). |
| DEV-FR-20 | `sokudo dev` and `sokudo preview` listen on `localhost`. `--host` or `devServer.host` opens them to other computers. | Met (v0.19) |
| DEV-FR-21 | A module URL gives code in `srcDir` or the pages folder, and files that such code imports. Any other file of the project, and names that start with a dot, give 404. | Met (v0.19) |
| DEV-FR-22 | A request for a host name that is not `localhost`, an IP address, `devServer.host` or in `devServer.allowedHosts` gets 403, and so does a reload connection from a page of another site. | Met (v0.19) |

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| A page served by `sokudo dev` | External scripts only, no import map; runtime modules served as JS; hydration keeps the server-rendered nodes | `tests/dev-csp.test.ts`, `tests/hydrate-devserver.test.ts` |
| Load each docs page from `sokudo dev` in a browser | Hydrates with 0 errors and 0 CSP violations under a strict policy, and has the pixels of the built page | `bun run check:pages dev`, in CI |
| Click the counter to 5, then edit the counter's markup | The new markup shows and the count is still 5 | None yet ([#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78)) |
| Import packages in every form, ESM and CommonJS, two that share a third, and one that is broken | The same values as in a build, one copy of the shared package, and an error only for the page with the broken one | `tests/dev-packages.test.ts` |
| Ask for a file no page imports, or with an unknown host name | 404, and 403 | `tests/dev-host.test.ts` |
| Edit a `.css` file that a component imports | Styles change without a reload | `tests/css-imports.test.ts` (the stylesheet); by hand in Chrome on 2026-12-28 that the page does not reload |
| Save a component with `{a +}` | The overlay names the file and line; fixing it clears the overlay without a manual reload | `tests/dev-error-page.test.ts` |
