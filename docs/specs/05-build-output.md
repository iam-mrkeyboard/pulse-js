# Specs 05: Build and output

**Status** Describes the code on `master` (`packages/sokudo/src/bundler/`). **Updated** 2026-12-30.

**User story.** I run `sokudo build` and get a folder of static files I can upload anywhere. Pages that don't need JavaScript have none. If anything is wrong, the build tells me where and fails.

Requirements are numbered `BLD-FR-n`.

## What the build does

1. Finds every `.soku` file under `src/`, builds the import graph, and marks each component static or interactive.
2. Classifies each page. A page is **interactive** if it, or any component it imports, uses signals, effects, lifecycle functions, the `state` object, browser APIs, `on*` handlers or `bind:`. Otherwise it is **static**.
3. Bundles one hydration entry per interactive page with `Bun.build`. Shared code goes into `chunk-<hash>.js` files.
4. Renders every page to HTML at build time ([specs 03](03-rendering-and-hydration.md#server-rendering)).
5. Writes one stylesheet per page, or puts it in the HTML with `optimization.inlineCSS` ([specs 04](04-styling-and-csp.md#where-css-goes)).
6. Compresses files larger than 1 KB to `.gz` and `.br`, writes `manifest.json`, and deletes files from the previous build that this build did not write.

## Output layout

For `src/pages/index.soku`, `src/pages/counter.soku` and `src/pages/blog/index.soku`:

```text
dist/
├── index.html                      /
├── counter/index.html              /counter
├── blog/index.html                 /blog
├── assets/
│   ├── page-counter-<hash>.js      hydration entry (interactive pages only)
│   ├── page-counter-<hash>.js.gz   and .br, when larger than 1 KB
│   ├── chunk-<hash>.js             code shared between pages
│   ├── page-counter-<hash>.css     one stylesheet per page
│   └── page-index-<hash>.css
├── _headers                        CSP for Netlify and Cloudflare Pages (only with inlineCSS)
├── manifest.json                   pages with their scripts, sizes, build stats
└── .sokudo-files.json              files written by this build (for cleanup)
```

| ID | Requirement | Status |
| --- | --- | --- |
| BLD-FR-1 | Each page `src/pages/<path>.soku` becomes `dist/<path>/index.html` (`index.soku` becomes the folder's `index.html`). A name can have spaces, accents and letters of any alphabet, and `sokudo dev` shows the page at the same address. | Met. Tests: `tests/page-names.test.ts` |
| BLD-FR-2 | A static page's HTML references no JavaScript file. A page is static when nothing in it can happen after the server ran it: no events, signals, effects or browser APIs, and no change that comes later, from a promise, a callback or another file ([0007](../decisions/0007-zero-js-static-pages-page-level-hydration.md)). The components of a page count however it gets them, also through an `index.ts` or a package. | Met (v0.17, changes that come later: unreleased) |
| BLD-FR-3 | Asset file names carry a content hash, so they can be cached forever. HTML file names do not. | Met |
| BLD-FR-4 | Files from the previous build that this build did not write are deleted. Files the build never wrote (a `dist/CNAME` you added) are never touched. | Met (v0.18) |
| BLD-FR-5 | Every file in `public/` is copied to the root of `dist/` unchanged, except names that start with a dot (`.well-known` is copied). If the build writes a file with the same name, that one wins and the build warns. | Met (v0.19) |
| BLD-FR-6 | Files larger than 1 KB get `.gz` (level 9) and `.br` copies when `optimization.compress` is on. | Met |
| BLD-FR-7 | Output JavaScript targets the browser matrix in the [product overview](00-overview.md#platform-scope) (ES2022). | Gap: uses Bun's unpinned `browser` target |
| BLD-FR-8 | A page with dynamic segments (`[slug].soku`) produces one HTML file per path its `paths()` returns. | Planned for 1.0: [#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44) |
| BLD-FR-9 | Interactive pages load only the code of their islands. | Planned for 1.0: [#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77) |
| BLD-FR-10 | A build whose `outDir` is or holds the project, `srcDir` or the pages stops before it writes anything. When it is also `publicDir`, the build works and warns. | Met (v0.20.2), [#168](https://github.com/iam-mrkeyboard/pulse-js/issues/168) |
| BLD-FR-11 | When two page files have the same address (`docs.soku` and `docs/index.soku`), the one in the folder is built and shown in development, and a warning names both. | Met (v0.20.2), [#158](https://github.com/iam-mrkeyboard/pulse-js/issues/158) |
| BLD-FR-12 | The code of a page is let go after its server render, in a build and in `sokudo dev`, so memory does not grow with every page rendered. Each render runs fresh code, its own, also when two renders of a page overlap. | Met with Bun 1.5 (v0.20.2), [#151](https://github.com/iam-mrkeyboard/pulse-js/issues/151): 4,801 pages with components need at most 393 MB. Gap with Bun 1.4, which itself keeps memory for every page and stops after about 4,300: [#188](https://github.com/iam-mrkeyboard/pulse-js/issues/188) |
| BLD-FR-13 | Components and files can be imported by an alias from `paths` in `tsconfig.json` (`@/components/Card.soku`), and from a package in a `node_modules` folder higher up. A build and `sokudo dev` find them in the same way. | Met (v0.20.3), [#166](https://github.com/iam-mrkeyboard/pulse-js/issues/166): `tests/tsconfig-aliases.test.ts` |
| BLD-FR-14 | An image or another file that code imports is copied to `assets/` with a hash in its name, and the import gives its URL from the root of the site, so pages in every folder find it. The server render and the page's script give the same URL. | Met (v0.20.4), [#193](https://github.com/iam-mrkeyboard/pulse-js/issues/193). Tests: `tests/file-imports.test.ts` |

## Options

| ID | Requirement | Status |
| --- | --- | --- |
| BLD-FR-20 | `build.minify` (default on) minifies JavaScript, CSS and HTML. | Met |
| BLD-FR-21 | Source maps are off by default in production and on with `build.sourcemap: true`, written as external `.map` files. | Met (v0.19) |
| BLD-FR-22 | Every option in `sokudo.config.ts` either works or is removed from the type. | Met (v0.20) |

## Errors and exit codes

| ID | Requirement | Status |
| --- | --- | --- |
| BLD-FR-30 | A compile error (bad expression, unclosed tag) stops the build, prints the file, line, column and reason, and exits with code 1. | Met (v0.19), and for every kind of mistake in v0.20.4 ([#149](https://github.com/iam-mrkeyboard/pulse-js/issues/149), [#156](https://github.com/iam-mrkeyboard/pulse-js/issues/156)). Tests: `tests/build-errors.test.ts` |
| BLD-FR-31 | A bundling error shows Bun's real messages, not just "Bundle failed". | Met (v0.19) |
| BLD-FR-32 | A server-rendering error fails the build with code 1 and names every page that has one. No page is written then. With `build.ssrErrors: 'warn'`, an interactive page is written without content instead. | Met (v0.19) |
| BLD-FR-33 | The build summary shows only meaningful numbers. | Met (v0.20) |

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| Build a fixture app with a static and an interactive page | The static page ships no JS; the interactive page has SSR values, markers and one hydration script; nested routes land at `dist/<path>/index.html` | `tests/ssr-build.test.ts` |
| 435 pages that each change something later, in another way, without an event; 165 that do it at once | The first show the change. The others have no JavaScript, unless they call another file for what it does | `tests/pages-without-javascript.test.ts` |
| 12 pages that import a component through an `index.ts`, an alias, `export *` or a package | Those with a button have JavaScript and it works; those with only static components have none | `tests/component-through-code.test.ts` |
| Rebuild after deleting a page | Its HTML and assets are gone from `dist`; an unrelated file in `dist` survives | `tests/build-output.test.ts` |
| `sourcemap: true` and `false` | An external `.map` per JS asset, or none | `tests/ssr-build.test.ts` |
| `public/robots.txt`, and an `index.html` in `public/` | The first is in `dist/`, the second is not, with a warning. Deleting a file from `public/` removes it from `dist/` | `tests/public-files.test.ts` |
| Two pages whose server render throws | Exit code 1, both named, `dist/` keeps its old pages | `tests/public-files.test.ts` |
| Docs site build | Every page loads and hydrates in Chrome | `bun run build:docs` and `bun run check:pages`, in CI |
