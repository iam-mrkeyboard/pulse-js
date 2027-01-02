# Sokudo

**A web framework that sends HTML, and only the JavaScript a page needs.** Components compile to direct DOM updates, without a virtual DOM.

[![npm version](https://img.shields.io/npm/v/sokudo?color=6b46c1&label=npm)](https://www.npmjs.com/package/sokudo)
[![CI](https://github.com/iam-mrkeyboard/pulse-js/actions/workflows/ci.yml/badge.svg)](https://github.com/iam-mrkeyboard/pulse-js/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-green)](https://github.com/iam-mrkeyboard/pulse-js/blob/master/LICENSE)

[Overview](https://github.com/iam-mrkeyboard/pulse-js#readme) ·
[Changelog](https://github.com/iam-mrkeyboard/pulse-js/blob/master/CHANGELOG.md) ·
[Roadmap](https://github.com/iam-mrkeyboard/pulse-js/blob/master/docs/roadmap.md) ·
[Issues](https://github.com/iam-mrkeyboard/pulse-js/issues)

Sokudo is before 1.0. A minor release can change how something works, always with a migration note in the changelog.

## Install

You need [Bun](https://bun.sh) 1.4 or newer.

```bash
bun create sokudo my-app
cd my-app
bun run dev
```

To add it to a project you have: `bun add sokudo`.

## A component

```html
<script>
  let count = 0;
  const doubled = count * 2;
</script>

<button onClick={() => count++}>Clicked {count} times</button>
<p>Doubled: {doubled}</p>

<style>
  button { padding: 0.5rem 1rem; }
</style>
```

This is `Counter.soku`. A `let` is state, and a `const` made from state follows it. Changes inside
objects count too: `todos.push(todo)` updates the page. For TypeScript, write `<script lang="ts">`.

| To | Write |
| --- | --- |
| show something or something else | `<p if={user}>Hello</p> <p else>Log in</p>` |
| show a list | `<List each={todos} as="todo" key="id"><li>{todo.title}</li></List>` |
| keep a field and a variable the same | `<input bind:value={name} />` |
| do something after a change | `when(query, async (text, signal) => { … })` |
| do something now and after every change | `always(() => { document.title = title; })` |
| share state between components | `export let user = null` in a `.soku` file with only a script |

**Coming from v0.20?** `bunx sokudo convert` writes your components in this syntax. Components with
`createSignal` keep working, and so do `.pulse` files in v0.22.

## Commands

```bash
sokudo dev       # dev server on port 3000; CSS edits apply live, other edits reload the page
sokudo build     # SSR every page, bundle client JS only where needed
sokudo preview   # serve dist/
sokudo analyze   # the size of each built page and its JavaScript
sokudo check     # type errors, also in the HTML of a component (needs: bun add -d tsrs)
sokudo convert   # writes components from before v0.21 in the new syntax
sokudo clean     # delete the built site
```

`dev` and `preview` listen on `localhost`. Add `--host` to open them to your network, for
example to test on a phone. Behind a tunnel or a proxy with its own name, add that name to
`devServer.allowedHosts`.

## Exports

| Specifier | Contents |
|-----------|----------|
| `sokudo` | In a page and the files it imports: the names of `sokudo/runtime`, `List`, `Show`, `hydrate` and `renderToString`. In Bun also `build`, `SokudoBundler`, `createDefaultConfig`, `DependencyAnalyzer`, `ComponentCompiler`, `TemplateTransformer`, `DevServer`, `SSRRenderer` and `VERSION` |
| `sokudo/runtime` | `when`, `always`, `onCleanup`, `untrack`, `batch`, `createRoot`, and for components from before v0.21 `createSignal`, `createMemo`, `createSelector` and `createEffect` |
| `sokudo/runtime/dom` | Helpers for compiled components |
| `sokudo/runtime/list`, `sokudo/runtime/show`, `sokudo/runtime/when` | `List`, `Show`, `when` |
| `sokudo/runtime/hydration` | `hydrate`, `renderToString` |
| `sokudo/compiler` | `ComponentCompiler`, `TemplateTransformer` |
| `sokudo/cli` | CLI entry |
| `sokudo/files`, `sokudo/soku` | For `types` in `tsconfig.json`: imports of images, CSS and other files, and of `.soku` files in `.ts` files |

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

`sokudo dev` serves pages the same way, with a WebSocket for reloads
(`connect-src 'self' ws:`). An expression that is not valid JavaScript
fails the build.

## When does a page ship JavaScript?

When something in it can happen after the server has rendered it:

- an event handler (`onClick={…}`) or `bind:`
- `when`, `always` or `onCleanup`
- a browser API (`window`, `document`, `localStorage`, timers, `fetch`, observers, …)
- a change that comes later, from a promise or a callback

A page needs JavaScript when one of its components does. Everything else is rendered on the
server and ships no JavaScript, also lists, conditions and a `let` that only the script changes
while it runs.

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
