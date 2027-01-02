# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Historical entries for **v0.6.0–v0.15.0** are reconstructed from the project's own blog posts
(`apps/docs/src/pages/blog/`, formerly `pulse-app/`). Those versions were never tagged on GitHub.

## [Unreleased]

## [0.22.0] - 2027-01-02

Named slots, and every issue that came in after v0.21.1. Three changes can affect an app: they are the first three under Changed. Files that end in `.pulse` still work, with a warning, and stop working in v0.23.

### Added

- **Named slots** ([#165](https://github.com/iam-mrkeyboard/pulse-js/issues/165)). A component has a place for each part, `<slot name="title">Default</slot>`, and who uses it says what goes where: `<h1 slot="title">News</h1>`. `<template slot="title">` is for text, or for several elements. Content for a slot that the component does not have gives a warning.
- **`<List index="i">` names the index of a row** ([#201](https://github.com/iam-mrkeyboard/pulse-js/issues/201)), so that a list in a list can show both: `<List each={rows} as="row" index="y">`. Any other attribute on a `<List>` or `<Show>`, such as `class`, now gives a warning.
- **A prop that the component never reads gives a warning** ([#192](https://github.com/iam-mrkeyboard/pulse-js/issues/192)): an `onClick` or `class` that nobody puts on an element, or a name with a letter wrong. So does a component that is imported with a small letter, as `<card />` is an element of HTML.

### Changed

- **Every `<style>` of a component works** ([#298](https://github.com/iam-mrkeyboard/pulse-js/issues/298)). The second one was written into the page, where it styled everything and a strict security policy blocked it. Now all of them are for this component only, and go in the CSS file. If you used a second one to style the whole page, move it to a `.css` file and import that. `<style media="print">` is only for paper: its `media` was lost.
- **Names that start with `_$` are for compiled code** ([#300](https://github.com/iam-mrkeyboard/pulse-js/issues/300)). A variable, parameter or `<List as>` with such a name stops the build, which says where it is. `_$x` did that before too, without the place, and `_$in` broke the page. Rename it if you have one. Properties such as `item._$id` can stay.
- **`-c` finds the project of the config** ([#306](https://github.com/iam-mrkeyboard/pulse-js/issues/306)): `sokudo build -c app/sokudo.config.ts` builds the project in `app`, from any folder. It looked for the pages where you are. If several apps share one config in a folder with a `package.json`, set `root: process.cwd()` in it.
- **A page's script has no code any more that only the build runs:** about 30 B less (gzip) for a page with a counter, and 80 B for one that uses everything.
- **A page without a script has no markers in its HTML** ([#157](https://github.com/iam-mrkeyboard/pulse-js/issues/157)): no `<!--[-->`, no `<!---->` and no `data-p-key`. They are for the script that takes over a page.

### Fixed

- **An object in quotes is text** ([#303](https://github.com/iam-mrkeyboard/pulse-js/issues/303)) in an attribute such as `data-options='{"a": 1}'` or `x-data="{ open: false }"`, as in HTML. It stopped the build. For `class="{ on: open }"` the message says what to write: `class={{ on: open }}`.
- **The message for `</style>` in CSS says what to write** ([#294](https://github.com/iam-mrkeyboard/pulse-js/issues/294)). In text and in a comment it ends the styles, as in a page. The error was at the last `</style>` of the file and said that it closes nothing. Now it is at the right place: write `<\/style>` there.
- **A prop that is called, and is not a function, says so in the browser too** ([#295](https://github.com/iam-mrkeyboard/pulse-js/issues/295)). Chrome said `_$in(...) is not a function`. In `sokudo dev` it now says the same as a build: `value is a prop, and holds 1, not a function. Write value, without ()`. For a prop that was not passed, the message says to write `onPick?.()`. The script that visitors get is the same as before.
- **The same tag can be inside an element with `is:raw`** ([#299](https://github.com/iam-mrkeyboard/pulse-js/issues/299)): `<div is:raw><div>{text}</div></div>` stopped the build.
- **`a<b` in a file without `<script>`** ([#301](https://github.com/iam-mrkeyboard/pulse-js/issues/301)) is a comparison, and not the start of the HTML. The same goes for a tag in text, such as `const note = '<b>new</b>'`.
- **`<UI.Badge />` says what to write** ([#302](https://github.com/iam-mrkeyboard/pulse-js/issues/302)). A component in an object shows nothing, and the advice was wrong, or there was none for `<ui.Badge />`. Import the component by its own name: `import Badge from '…/Badge.soku'`.
- **`sokudo dev` in a monorepo** ([#305](https://github.com/iam-mrkeyboard/pulse-js/issues/305)). A page that imports a file outside the project, such as `../../../shared/util`, had no working buttons in development. It works now as in a build, and the page follows when you save such a file or its CSS.
- **`sokudo preview` and `Accept-Encoding`** ([#307](https://github.com/iam-mrkeyboard/pulse-js/issues/307)). A client that refuses an encoding with `q=0` no longer gets it, and one that prefers gzip gets gzip.
- **`sokudo check` finds a handler that is no function** ([#308](https://github.com/iam-mrkeyboard/pulse-js/issues/308)): `onClick={123}` and `onClick={'save'}` are errors now, as `onClick={name}` with a text in it was.
- **Nothing of a `<List>` goes on after it is gone** ([#204](https://github.com/iam-mrkeyboard/pulse-js/issues/204)). When something in a row removed the whole List while it was still adding rows, the effects of those rows ran for as long as the page was open.

## [0.21.1] - 2027-01-02

Fourteen fixes, and nothing to change in your code. Most of them are for mistakes that v0.20.4 had too. What can look different: a space that was lost between two words is there now, and a build can give new warnings. Each one names something in a template that does nothing.

### Fixed

- **Every event reaches its handler** ([#252](https://github.com/iam-mrkeyboard/pulse-js/issues/252)). Those that do not bubble and were not on a list never did: `onEnded` and `onPlay` of a video, `onClose` of a dialog, `onBeforeToggle`, `onScrollEnd`, and a `CustomEvent` without `bubbles`. There is no list any more, and a page with a button loads 14 bytes less.
- **A component can have the name of an HTML element.** `<Link>text</Link>` stopped the build, because it was taken for a `<link>`, which has no end. So did `Input`, `Img`, `Base`, `Meta`, `Source` and `Col`. `Title`, `Textarea`, `Script` and `Style` showed their tags as text or broke the page.
- **A space at the edge of a word is kept** ([#253](https://github.com/iam-mrkeyboard/pulse-js/issues/253)): `<b>Hello </b><b>world</b>`, `<span> </span>`, `{count} items<Show when={selected}> selected</Show>` and `<List each={tags} as="tag"> <b>{tag}</b></List>` ran words together. A line break there still only lays out the source, so `<a>`, a line break and `docs` shows no space. 3,000 random pieces of markup look in Chrome as the same HTML does. SVG text with a `<tspan>` keeps its spaces too, and a comment no longer leaves two.
- **`sokudo build` always ends** ([#254](https://github.com/iam-mrkeyboard/pulse-js/issues/254)). A page that opened a `BroadcastChannel`, a `WebSocket` or a `Worker` kept it running for ever, and so did a `setInterval()` in a `.js` file. `alert()`, `confirm()` and `prompt()` waited for a key in the terminal. Like timers and `fetch`, none of these does anything now while a page renders, also in `sokudo dev`, so no build connects to your server. `new EventSource()` and `navigator.sendBeacon()` no longer stop the build.
- **`<select value={city}>` shows its value when the options come later** ([#255](https://github.com/iam-mrkeyboard/pulse-js/issues/255)), for example from a request. It showed the first option, and the state still had the other one. What a visitor chooses stays.
- **A reset of a form reaches the state** ([#256](https://github.com/iam-mrkeyboard/pulse-js/issues/256)). The fields were emptied, and the state behind `bind:value` and `bind:checked` still had what was typed. Both go back to what the state was when the field was made, also for a field that was not on the page from the start.
- **A message for what does nothing** ([#257](https://github.com/iam-mrkeyboard/pulse-js/issues/257)), with the line and what to write instead: a component that is not imported or has a letter wrong (`<Crad />`), names from React, Vue, Svelte and Angular (`className`, `v-if`, `@click`, `class:open`, `strokeWidth`), `elseif`, `{{ name }}`, `<>`, `key` on an element in a `<List>`, and a `<List>` without `each`. `{#if}` and `{#each}` still stop the build, and now say what to write. A page that shows `[object Object]` or `[object Promise]` is named, in a build, in `sokudo dev` and in the browser's console.
- **`let [x, y] = [1, 2]` can have any names** ([#277](https://github.com/iam-mrkeyboard/pulse-js/issues/277)). As state, a name such as `x`, `text`, `state` or `str` in a list or an object stopped the build, because compiled code used the same name.
- **A `const` follows every method that reads** ([#278](https://github.com/iam-mrkeyboard/pulse-js/issues/278)). `const year = date.getUTCFullYear()` kept its first value after `date.setUTCFullYear(2030)`. So did 16 other methods, of dates, sets and `URLSearchParams`, such as `toDateString`, `getMilliseconds`, `isSupersetOf` and `getAll`.
- **`bind:value` also hears `change`** ([#280](https://github.com/iam-mrkeyboard/pulse-js/issues/280)). Browsers say `input` and then `change`, but test tools, scripts and some date pickers only say `change`, and the state kept its old value. `bind:checked` hears both too.
- **The message for `</script>` in text says what to write** ([#279](https://github.com/iam-mrkeyboard/pulse-js/issues/279)). It ends the script there, as in a page, also in a comment. The error only spoke of an unterminated string, and now says: write `<\/script>`.
- **A linked package can have `.soku` and `.pulse` next to each other** ([#274](https://github.com/iam-mrkeyboard/pulse-js/issues/274)). An installed one could, but in a workspace the build asked to delete one of them.
- **An import that only code between quotes uses stays, with TypeScript** ([#275](https://github.com/iam-mrkeyboard/pulse-js/issues/275)). `<List each="items">` stopped the build, and the handler of `onclick="n = add(n)"` failed in the browser, because the import of `items` and `add` was taken out as if it were a type.
- **A prop that is called but holds no function is named** ([#273](https://github.com/iam-mrkeyboard/pulse-js/issues/273)): `value is a prop, and holds 1, not a function. Write value, without ()`. The build and `sokudo dev` showed 20 lines of compiled code. It fails in the same way in v0.19 and v0.20.

### Changed

- **Every page with a dynamic attribute loads about 85 bytes less.** Whether `false` is a word in an attribute, as in `aria-expanded`, is known when the page is built.

## [0.21.0] - 2027-01-02

State is a plain variable. You write `count++`, and the page shows it. Components can be written in TypeScript, and their files end in `.soku`. **An app for v0.20 keeps working.** `bunx sokudo convert` writes it in the new syntax. What can work differently without that is under *Changed*.

### Added

- **State is a plain `let`, and a `const` made from it follows.** Write `let count = 0`, `const double = count * 2` and `onClick={() => count++}`. No `createSignal`, `createMemo` or setters. `[a, b] = [b, a]`, `count += 2`, functions that read state and `bind:value={name}` all work, and the script does what the same plain JavaScript does. One event is one change: `a = 1; b = 2` updates the page once. Selecting another row with `class={row.id === selected ? 'on' : ''}` only looks at the two rows that differ, so it needs no `createSelector` ([0020](docs/decisions/0020-plain-javascript-state.md)). A component that calls `createSignal`, `createMemo` or `createSelector` works exactly as before.
- **Changes inside objects update the page.** `todos.push(todo)`, `todo.done = true`, `delete cart[id]`, `map.set(id, 1)` and `[rows[0], rows[1]] = [rows[1], rows[0]]` all work: in a handler, a timer, an effect, after an `await`, and in another component that got the object. So do functions of your own `.js` files and of packages: after `onClick={() => cart.add(item)}` the page shows what is in `cart` now, and after `cart.load()` also when the answer is there. `const ready = cart.load()`, `load().then(cart.set)` and `setInterval(cart.refresh, 5000)` work too. An object stays the same object, there is no Proxy. A page where nothing changes inside an object carries none of the code for it ([0020](docs/decisions/0020-plain-javascript-state.md)).
- **`when(value, …)` does something after a change.** `when(query, async (text, signal) => { homes = await search(text, signal); })` runs each time `query` is really different, and not at the start. It works for text, several values (`when([city, dates], …)`), what is in an object or list, a prop and a store. The page already shows the change, so `when(open, () => field.focus())` finds the field. `signal` is the browser's own `AbortSignal`: it stops the old search when a new one starts. Without `when`, a component does not get its code ([0020](docs/decisions/0020-plain-javascript-state.md)).
- **`always(() => { … })` runs now, and again when something that it read is different.** ``always(() => { document.title = `${unread} new messages`; })`` keeps the title right. It is the new name of `createEffect`, which keeps working ([decision 0023](docs/decisions/0023-always.md)).
- **A file with only a `<script>` shares state between components** ([#191](https://github.com/iam-mrkeyboard/pulse-js/issues/191)). Write `export let user = null` and `export function logout() { user = null; }` in `state/session.soku`, and `import { user, logout } from '../state/session.soku'` in any component. There `user` works like a `let` of its own: read it, assign it, change what is in it, watch it with `when` and use it in `bind:value={user}`. The script runs once for each page, also on the server, where every page starts with its own state. A name that the file does not export stops the build and lists what it does export. Only `.soku` files can import state, because a page cannot see what other files do with it.
- **`if`, `else if` and `else` on any element or component.** `<p if={open}>…</p> <p else>…</p>` shows one of the two. What is shown instead can now be markup ([#73](https://github.com/iam-mrkeyboard/pulse-js/issues/73)). What an `if` hides ends: effects stop, `onCleanup` is called, and its state starts again when it shows ([#154](https://github.com/iam-mrkeyboard/pulse-js/issues/154), [decision 0022](docs/decisions/0022-if-ends-what-it-hides.md)). To keep a part, write `hidden={!isOpen}`. `<Show>` works as before.
- **TypeScript in components** ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68)). `<script lang="ts">` takes types in the script and in the `{…}` of its template: `let picked: Item | null = null`, `each={items as Item[]}`, `onClick={(event: MouseEvent) => …}`. The build takes the types out, and `sokudo check` checks them. An import that is only used as a type goes, as in TypeScript. `enum`, `namespace`, decorators, `<Type>value` and `constructor(private x)` stop the build, and the message says what to write instead. Without `lang="ts"`, a script with types says to add it.
- **`sokudo check` finds type errors, also in templates** ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68)). It knows that `user` is there inside `<p if={user}>`, what each row of a List is, what an event gives, and which props a component takes from its `interface Props`. Errors name the line and column of the `.soku` file. To use it, run `bun add -d tsrs` ([tsrs](https://github.com/oxc-project/tsrs) is the TypeScript checker in Rust) and add `"contentMappers": [{ "package": "sokudo" }]` to `tsconfig.json`. Files without `lang="ts"` are not checked. TypeScript itself can do the same: `tsc --noEmit --runExternalCode`.
- **`sokudo convert` writes your components in the new syntax** and gives their files names that end in `.soku`. It changes signals, memos, selectors, effects, `batch` and `<Show>`, the imports of the files, and nothing else. The page shows the same as before. What it cannot convert stays as it was, and is listed with the line and the reason. Commit your work first, because it does not touch files with changes that are not in git. `--dry-run` only shows what would change.
- **`sokudo/files`**: types for `import logo from './logo.png'`, CSS, fonts and other files. Add it to `types` in `tsconfig.json`.
- **Component files can end in `.soku`** ([#86](https://github.com/iam-mrkeyboard/pulse-js/issues/86), [decision 0021](docs/decisions/0021-soku-file-extension.md)). `.pulse` works as before, and an app can use both. The same name with both endings in one folder stops the build. For imports in `.ts` files, add `"sokudo/soku"` to `types` in `tsconfig.json`.

### Changed

- In a component without `createSignal`, a `let` that changes now updates the page, where it gave a warning before. A `const` made from a prop follows that prop, where it kept its first value. What a handler changes inside an object shows too, so the warning about that is gone.
- **Lists with `createSelector` are faster to make and to remove.** In Node.js, 1,000 effects that ask it are made in 0.3 ms instead of 0.5, and removed in 0.03 instead of 0.11. Selecting another one now takes 0.01 ms, and 0.3 ms with 10,000, where it took 0.002.
- **Long lists are faster.** In a list of 1,000 rows, swapping two takes 5% less time than in v0.20.4, and replacing all, adding 1,000 more, removing one and selecting one 4%. Creating 10,000 rows takes 3% less (js-framework-benchmark). Rows go straight into the page, and Chrome keeps them in memory in the order they are shown.
- **New apps use the new syntax,** and so does the documentation. `bun create sokudo my-app` makes `.soku` files, in TypeScript, with a `check` script: `bun run check` finds type errors. It installs `tsrs`, the TypeScript checker in Rust, in place of `typescript`. In an older app, see [TypeScript](apps/docs/src/pages/docs/typescript.soku) for what to add.
- **Every page with JavaScript loads about 100 B less of it** (gzip). Cleaning up after a component that fails is simpler, and only pages with parts of an SVG load the code for those.
- A row whose `class={…}` is empty has no `class` attribute, where it had `class=""`.
- A script that exports names, in a file without markup, now shares them. It was a component that shows nothing, and the exports did nothing.
- An element inside braces, as in `{open && <b>…</b>}`, still stops the build, and the message now says how to write it.

### Deprecated

- **The name `createEffect`.** Write `always`. Both work in v0.21, and `bunx sokudo convert` changes it ([decision 0023](docs/decisions/0023-always.md)).
- **Names that end in `.pulse`.** They work in v0.21, and the release after it only reads `.soku`. `sokudo build` and `sokudo dev` give one warning while a project has such files. `bunx sokudo convert` changes them ([decision 0021](docs/decisions/0021-soku-file-extension.md)).

### Fixed

- **A component imported through an `index.ts` works after a build** ([#185](https://github.com/iam-mrkeyboard/pulse-js/issues/185)). With `import { Counter } from '../components'` the page got no JavaScript, so its buttons did nothing. A page that takes only static components from such a file still has none.
- **A page gets its JavaScript when something in it can change later without an event.** That is a `let` that changes in the callback of another file, after an `await` or in a `WebSocket` message, and code of another file that runs in an `if` or a function: `if (isLive) track('view')`. Such a page had no JavaScript and kept showing its first value. The other way around, `posts.forEach(…)` on an imported list no longer brings JavaScript to a static page.
- **An effect that starts a request or a connection no longer starts itself again without end**, in a component with plain `let` state. `always(() => { save(form); })` did, and so did a search that stores its results, a chat connection whose messages go into the same object, and a list of components that each have an effect. An effect now runs again when something that it read is really different, and not for its own work, also after an `await`. `when` had the same problem after an `await` ([0020](docs/decisions/0020-plain-javascript-state.md#effects)).
- **`new Chart()` works when `Chart` is state, comes from a parent or is in an object that can change**, such as `new THREE.Scene()` in an effect. It stopped with "is not a constructor" or "Cannot call a class constructor without new". In v0.20.4 that was so for a class in a signal or in `const { Chart } = props`.
- **`style="…" style={…}` keeps both** ([#225](https://github.com/iam-mrkeyboard/pulse-js/issues/225)), as `class` does. The first one was dropped. What `style={…}` sets goes first.
- **An attribute that is written twice gives a warning.** Only the last one is used, as before.
- **`<Show fallback="A &amp; B">` shows "A & B"** ([#224](https://github.com/iam-mrkeyboard/pulse-js/issues/224)). It showed `A &amp; B`.
- **`import css from './x.css' with { type: 'text' }` gives the text of the file** ([#223](https://github.com/iam-mrkeyboard/pulse-js/issues/223)), and `type: 'file'` its URL, in a build and in `sokudo dev`. It gave nothing, and the CSS went into the page's stylesheet.
- **`bind:value` on a `<select>` keeps its value when the options come later.** With an empty list, for options that are still loading, the page set the value to an empty text as soon as it opened. The same happened when every option was `disabled`, and in a list box (`size="3"`).

## [0.20.4] - 2026-12-30

Twenty issues: images can be imported, styles and classes can be objects, mistakes say where they are, and the docs match the release. Nothing in your code has to change when you upgrade.

### What can look different

- **Effects in a hidden `<Show>` wait until it shows again** ([#189](https://github.com/iam-mrkeyboard/pulse-js/issues/189)). They ran all the time before.
- **Two things give a warning**, and still work: two `class={…}` on one element, and pages in `src/pages` when `srcDir` is another folder. The warning says what to write instead.
- **`sokudo dev` shows the error page when a page fails to render**, unless `build.ssrErrors` is `'warn'` ([#159](https://github.com/iam-mrkeyboard/pulse-js/issues/159)). `sokudo build` stops there too, as before.
- **A build that gave a broken page now stops**, for components that render each other without end ([#197](https://github.com/iam-mrkeyboard/pulse-js/issues/197)) and for a component, `{children}` or `<List>` in a `<textarea>` or `<title>` ([#202](https://github.com/iam-mrkeyboard/pulse-js/issues/202)).

### Fixed

- **Images and other files can be imported** ([#193](https://github.com/iam-mrkeyboard/pulse-js/issues/193)). `import logo from '../logo.png'` stopped the build with `Unexpected �` or `Unexpected <`, or gave an address that did not exist. It now gives `/assets/logo-<hash>.png`, which works on every page. Any file that is not code or data works in this way: SVG, fonts, video, PDF. For the text of a file, write `import svg from '../icon.svg' with { type: 'text' }`.
- **`sokudo dev` accepts every import that a build accepts** ([#194](https://github.com/iam-mrkeyboard/pulse-js/issues/194)). A page that imported a text, TOML or YAML file, an image, or a `.pulse` file that is still empty showed its HTML and then did not react to anything. Names from data (`import { title } from './site.json'`) and `with { type: 'json' }` work there now too. Saving such a file reloads the page.
- **`import { createSignal } from 'sokudo'` works in a page** and in the files it imports ([#195](https://github.com/iam-mrkeyboard/pulse-js/issues/195)). It stopped the build and `sokudo dev` with 11 errors about parts of Node.js. In code for the browser, `sokudo` now gives the runtime, the same as `sokudo/runtime` with `List`, `Show` and `hydrate`.
- **What a `<Show>` hides does not run** ([#189](https://github.com/iam-mrkeyboard/pulse-js/issues/189)). `<Show when={user()}>{user().name}</Show>` logged an error each time `user` became `null`, because the hidden part still read it. Hidden parts keep their state and what a visitor typed. When they show again, they catch up with what changed, once. Timers that a component started go on ([#154](https://github.com/iam-mrkeyboard/pulse-js/issues/154)).
- **Components that render each other without end stop the build** ([#197](https://github.com/iam-mrkeyboard/pulse-js/issues/197)), with the files that go around: `src/A.pulse → src/B.pulse → src/A.pulse`. The build took a long time, wrote a page of 111 KB and said that all was well. A component that renders itself and stops at some point, such as a comment with replies, works as before.
- **`sokudo dev` shows why a page cannot be built** ([#46](https://github.com/iam-mrkeyboard/pulse-js/issues/46)): the reason, the file and the line with the code around it, with status 500. The page said "SSR Error: Bundle failed", with status 200.
- **`style={{ color, fontSize: '2rem' }}` works** ([#198](https://github.com/iam-mrkeyboard/pulse-js/issues/198)), and so do objects and arrays for a class: `class={{ active: on() }}`, `class={['card', size()]}` ([#70](https://github.com/iam-mrkeyboard/pulse-js/issues/70)). The style was dropped without a word, and the class became `[object Object]`. A value cannot add a second property, so it is safe for text from a visitor. A value that the browser does not accept is reported in `sokudo dev`.
- **The HTML of a page keeps modern values in `style={…}`**, such as `oklch(…)`, `clamp(…)` and `light-dark(…)`. The build left them out, so they only appeared when the page's script ran.
- **`<textarea>Count {n}</textarea>` and `<title>` work** ([#202](https://github.com/iam-mrkeyboard/pulse-js/issues/202)). The page showed `Count <!---->1`, and stopped with an error in the browser. What is in these two elements is now read as a browser reads it: text and `{expressions}`. A component, `{children}` or `<slot />` in them stops the build.
- **A `-->` in a text does not repeat what is before it.** The page of `<p>a --> b</p>` said "a a --> b".
- **Every named character works in a prop**, such as `<Card title="caf&eacute;">`. Only six did.
- **Your own component can be named `Show` or `List`** ([#190](https://github.com/iam-mrkeyboard/pulse-js/issues/190)). An import of that name was ignored, and the page got Sokudo's empty `<Show>` instead. Sokudo's own can now also be imported under another name: `import { Show as If } from 'sokudo'`.
- **`class="card" class={…}` keeps both** ([#200](https://github.com/iam-mrkeyboard/pulse-js/issues/200)), on elements and components, as the docs said. The first one was dropped. Of two `class={…}` on one element, the last one is still the only one used, and now a warning says so.
- **Every page gets its script.** Of two pages whose addresses differ only in special characters, such as `blog/post` and `blog_post`, or two names in Japanese or Arabic, one was built without its script and did not react to anything. No error said so.
- **`sokudo dev` shows pages with a space or an accent in their name** ([#203](https://github.com/iam-mrkeyboard/pulse-js/issues/203)). `src/pages/café.pulse` gave 404 there and worked in a build. A name with a `?` can be built now too.
- **The pages move along with `srcDir`** ([#196](https://github.com/iam-mrkeyboard/pulse-js/issues/196)). With `srcDir: 'app'` they are in `app/pages`, unless `pages.dir` says otherwise. Before, the build looked in `src/pages` and stopped with `ENOENT`. If your project has a `src/pages`, that one is still used, with a warning that says what to change. When there is no folder for the pages, `sokudo dev` and the build now say so.
- **`sokudo dev` changes only real imports.** Text in a component that mentions `from 'sokudo/runtime'`, such as a code sample, was changed too.
- **`sokudo preview` lets the browser keep images and fonts** that have a hash in their name, as it already did for scripts and stylesheets.
- **A component that passes children to itself runs their handlers in the right copy** ([#134](https://github.com/iam-mrkeyboard/pulse-js/issues/134)). In a tree or a thread of comments, a click changed the state of the component that showed the button, not of the one that wrote it.
- **`onclick="save(&quot;a&quot;)"` works** ([#119](https://github.com/iam-mrkeyboard/pulse-js/issues/119)), and so does every other character reference in a quoted handler or `"{…}"`. It stopped the build.
- **A mistyped event gives a warning** ([#160](https://github.com/iam-mrkeyboard/pulse-js/issues/160)): `onDoubleClick on <button> never runs, because browsers have no such event. Did you mean onDblclick?` It built without a word, and the handler never ran.
- **An error in an event handler is no longer called an error in an effect** outside a browser, such as in a test ([#160](https://github.com/iam-mrkeyboard/pulse-js/issues/160)). `sokudo dev` names the handler and its element.
- **`sokudo dev` follows `build.ssrErrors`** ([#159](https://github.com/iam-mrkeyboard/pulse-js/issues/159)). With `'warn'`, a page that can only run in a browser is sent empty for its script to fill, with a warning in the terminal, as in a build. It showed a red box. Without the option, such a page now shows the error page with this advice, because a build stops there too.
- **A page that is asked for twice at the same moment always comes.** In `sokudo dev`, two tabs that reloaded after a save could, very rarely, get an error page that said `has no default component export`. Each render now has a file of its own, and nothing stays behind in `.sokudo/cache/ssr`.
- **Every mistake that keeps a page from compiling is named with its file, line and column** ([#149](https://github.com/iam-mrkeyboard/pulse-js/issues/149), [#156](https://github.com/iam-mrkeyboard/pulse-js/issues/156)). A missing file or package, a name that a file does not export, a mistake in a `.ts` file, and markup that a browser would change did not say where they were. A script with a syntax error printed 50 lines of the parser first. In a page without a script, markup that a browser changes, such as a `<div>` in a `<p>`, now gives a warning.

### Docs

- **The docs site matches the release** ([#199](https://github.com/iam-mrkeyboard/pulse-js/issues/199)). New pages: pages and routing, commands, configuration, and build and deploy. Forms teaches `bind:value` and `bind:checked`, and its examples work, as do those of List and Show. Props without a value, keys, `batch`, `untrack`, `onCleanup` and `createSelector` are explained. The page about `<Show>` taught a fallback with HTML that does not build: `fallback` takes text.
- **Every code sample on the docs site and in the READMEs is compiled by a test.**
- `examples/counter` is a project of its own: copy it out of the repository, and `bun install` and `bun run dev` work.

## [0.20.3] - 2026-12-29

npm packages, CSS files and `tsconfig.json` aliases can now be imported in `sokudo dev` and in a build. Nothing to change when you upgrade.

### Fixed

- **npm packages work in `sokudo dev`** ([#118](https://github.com/iam-mrkeyboard/pulse-js/issues/118)). A page that imported a package by name, such as `import dayjs from 'dayjs'`, showed its HTML and then did not react to anything. It worked only in a build. ES modules and CommonJS both work now, and a package that several others use, such as `react`, is loaded once.
- **Importing a CSS file works** ([#152](https://github.com/iam-mrkeyboard/pulse-js/issues/152)). `import '../styles.css'` stopped the build of a page with a script, was ignored on a page without one, and in `sokudo dev` the page did not react to anything. The CSS is now in the page's stylesheet, together with what it `@import`s and the fonts and images it uses. It also works for packages, such as `import 'normalize.css'`. Saving the file updates the page without a reload.
- **Aliases from `tsconfig.json` work** ([#166](https://github.com/iam-mrkeyboard/pulse-js/issues/166)). `import Card from '@/components/Card.pulse'` stopped the build, and in `sokudo dev` the page did not react to anything. A component from a package that is installed at the root of a monorepo is found now too. When a component is not there, the build names the page that imports it.
- **A file runs once in `sokudo dev`**, also when one file imports it as `./format` and another as `./format.ts`. Before, the browser loaded it twice, each with its own state.

## [0.20.2] - 2026-12-24

Fixes for what lost files, used too much memory or gave a wrong result, mostly without an error. Testing the beta of v0.20 found them.

**Before you upgrade.** Two fixes can need a change in your app: an `outDir` that holds your project or its sources (such as `.`) now stops the build, and a prop without a value is `true` instead of an empty string. The first two items say what to do.

### Fixed

- **`sokudo build` never writes over your sources** ([#168](https://github.com/iam-mrkeyboard/pulse-js/issues/168)). With an `outDir` that is or holds the project, `srcDir` or the pages, such as `./src` or `.`, it wrote the site between your files, and replaced an `index.html` or `manifest.json` of yours. It now stops before it writes anything, as `sokudo clean` did. **If you build into the project folder on purpose**, set `outDir` to a folder of its own and publish that one. When `outDir` and `publicDir` are the same folder, a warning says so, and the files in it are no longer reported as "not copied".
- **A prop without a value is `true`** ([#163](https://github.com/iam-mrkeyboard/pulse-js/issues/163)). `<Card featured />` gave the component an empty string, which counts as false. **If a component of yours relies on that** (`props.featured === ''`), check for `true`. `featured=""` is still an empty string.
- **Two page files with one address give a warning** ([#158](https://github.com/iam-mrkeyboard/pulse-js/issues/158)), such as `docs.pulse` and `docs/index.pulse`. Both were built, and one replaced the other without a word. The build now names both and builds `docs/index.pulse`, the one that `sokudo dev` shows, whatever order the files are found in.
- **`sokudo build` and `sokudo dev` no longer keep the code of every page they rendered** ([#151](https://github.com/iam-mrkeyboard/pulse-js/issues/151)). A build of 4,801 pages needs at most 463 MB instead of 974 MB, and the dev server stays at 125 MB after 600 requests instead of growing to 268 MB. The built files are the same. (Correction, December 2026: this needs Bun 1.5. Bun 1.4 keeps memory itself, and a build of more than about 4,300 pages can still stop: [#188](https://github.com/iam-mrkeyboard/pulse-js/issues/188).)
- **`bind:value` on a `<select>` keeps numbers** ([#167](https://github.com/iam-mrkeyboard/pulse-js/issues/167)). Choosing `<option value={3}>` put the text `'3'` in the signal, so `size() === 3` was false. Options with text, such as `value="3"`, still give text.
- **Spaces next to every inline element are kept** ([#148](https://github.com/iam-mrkeyboard/pulse-js/issues/148)). `<output>1</output> left` showed as "1left". The compiler knew `<span>`, `<b>` and others, and now also `<output>`, `<del>`, `<ins>`, `<progress>`, `<meter>`, `<video>`, `<picture>`, `<iframe>`, custom elements and the rest of them.
- **A wrong value in `sokudo.config.ts` gives a warning** ([#164](https://github.com/iam-mrkeyboard/pulse-js/issues/164)) that names the allowed ones. `compress: 'zstd'` turned compression off without a word, and now the default is used. Unknown options in `inlineCSS`, and a `csp` that is not a policy, are named too.
- **`onCleanup` in a component no longer prints a false warning** ([#153](https://github.com/iam-mrkeyboard/pulse-js/issues/153)), "onCleanup called outside a root or effect", for every page the server renders. It appeared on Bun 1.4.
- **`process.env.NODE_ENV` is the same on the server and in the browser**: `production` in a build, `development` in `sokudo dev`. The server's value depended on the version of Bun. On Bun 1.5, `sokudo dev` shows the server's warnings again, such as a duplicate `key` in a `<List>`.

## [0.20.1] - 2026-12-24

One fix, for pages written as a complete HTML document. Nothing to change when you upgrade, and pages without these tags build to the same files as with v0.20.0.

### Fixed

- **A page with its own `<html>`, `<head>` or `<body>` keeps its content** ([#162](https://github.com/iam-mrkeyboard/pulse-js/issues/162)). In v0.20.0 such a page lost part of its content without an error, and a button inside `<body>` stayed blank and did nothing. Sokudo writes those three tags itself, so it leaves out the page's own ones and keeps what is in them. A warning names the file, the line and the attributes that are left out, such as `lang`. Pages with a script, which v0.19 refused to build, now work too.

## [0.20.0] - 2026-12-23

Components work wherever HTML does, their CSS stays inside them, and pages are smaller. This is the first version for npm: `bun create sokudo my-app`.

**Before you upgrade.** This release has breaking changes, each with what to do below. The three that most apps meet: [nothing is added around a component](https://github.com/iam-mrkeyboard/pulse-js/issues/81), [CSS no longer reaches child components](https://github.com/iam-mrkeyboard/pulse-js/issues/60), and imports from `pulse/runtime` are gone. Sokudo now needs Bun 1.4.0.

### Performance

js-framework-benchmark, nine CPU tests, everything in the same run ([full results](docs/research/benchmarks.md#js-framework-benchmark)):

| | v0.19 | v0.20 | Solid 2.0.6 | Svelte 5.63.0 |
| --- | ---: | ---: | ---: | ---: |
| Time compared with vanilla JS, geometric mean | 1.07× | **1.05×** | 1.08× | 1.20× |
| Memory with 1,000 rows | 2.51 MB | 2.50 MB | 2.89 MB | 3.14 MB |
| JavaScript of `examples/counter`'s page, gzip | 3.4 KB | **2.9 KB** | not measured | not measured |
| All runtime modules, gzip | 8.7 KB | **5.6 KB** | not measured | not measured |

Swapping two rows takes 6% less time. The other eight tests show no clear difference from v0.19.

### Added

- **New apps are complete** ([#50](https://github.com/iam-mrkeyboard/pulse-js/issues/50)): a `.gitignore`, a `tsconfig.json`, an example component and a README that explains the folders. `bun create sokudo .` makes the app in the current folder, and `--help` and `--version` work. A folder with files in it is never touched.
- **`bun create sokudo` installs the packages** too, so `bun run dev` is the next step. `--no-install` leaves that out.
- **`sokudo/pulse`**: types for importing `.pulse` files from TypeScript. Add it to `types` in `tsconfig.json`.
- **`optimization.compress: false`** writes no `.gz` and `.br` files.

### Changed

- **Sokudo needs Bun 1.4.0 or newer** ([#22](https://github.com/iam-mrkeyboard/pulse-js/issues/22)), and says so when it starts. The package claimed Bun 1.0 and Node.js 18. The tests fail on Bun 1.3 and older, and Node.js never worked.
- **The config is checked** ([#43](https://github.com/iam-mrkeyboard/pulse-js/issues/43)). An option that does not exist, or has the wrong type, gives a warning that names it. A config file that fails to load stops the command: a mistyped import in it used to print "No sokudo.config.ts found" and build with the defaults.
- **Nothing is added around a component** ([#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81), [why and how](docs/decisions/0019-no-wrapper-elements.md)). A component is the markup in its template, so it can be a table row, a list item, an `<option>` or a shape in an `<svg>`. It can also have several elements at the top. The extra `<div class="pulse-component-…">`, `<pulse-list>`, `<pulse-show>` and `<slot>` elements are gone. On a page with 1,000 rows and 1,000 components the HTML is 26% smaller and rows are created 15% faster. Check these when you upgrade:
  - **CSS and tests that select those elements** need another selector. Give your own element a class.
  - **Components next to each other are no longer on lines of their own**, unless their elements are blocks. Two components that are a `<span>` now flow like two `<span>`s. The space between them is kept.
  - **Layout can now reach a component's elements**: they are direct children of a grid, a flex container or `ul > li`.
  - **A component where its element is not allowed** fails the build and names the element: `<p><Card /></p>` when `Card` is a `<div>`, or a component that is a `<tr>` directly in a `<table>` (write the `<tbody>`).
- **A component's CSS stays in that component** ([#60](https://github.com/iam-mrkeyboard/pulse-js/issues/60)). `p { … }` in a page also styled the `<p>` of every component in it. Check these when you upgrade:
  - **To style a child, give it a class**: `<Card class="wide" />`, with `class={props.class}` in `Card.pulse`. Your rules for `.wide` apply there. Or write `.article :global(p)` for everything inside your `.article`.
  - **`@keyframes` belong to the component** ([#62](https://github.com/iam-mrkeyboard/pulse-js/issues/62)). Two components can both have a `fade`. For one that other components use, or that a `style={…}` names, write `@keyframes -global-fade`.
  - **`:global` needs parentheses**: `:global(.dark) p`. Without them the build stops and says so.
  - The scope class is `s-<hash>` instead of `data-v-<hash>`, and is on the elements themselves.
- **CSS is written for browsers from mid-2024 on.** The build adds and keeps the prefixes they need.
- **`sokudo dev` pages use the same stylesheet as a build**, and work under `default-src 'self'` too.
- **Half the size, and a faster start.** The package is 2.4 MB instead of 5.4 MB, and has one dependency instead of five. `sokudo --version` takes 30 ms instead of 102 ms, and building an app of two pages 216 ms instead of 344 ms.
- **The command line answers mistakes** ([#74](https://github.com/iam-mrkeyboard/pulse-js/issues/74)). An unknown option or command gets one line with the closest one, or says that it belongs in `sokudo.config.ts`. `dev` and `preview` take the next free port when theirs is in use. A port you ask for with `--port` is never changed.
- **`sokudo analyze` shows each page**, with the size of its HTML and JavaScript. The build prints one summary instead of two, without numbers that meant nothing ("Cache Hit Rate: NaN%", "Islands"). What each component contains is only printed with `--debug`.
- **The output of the commands is new.** In a terminal, a spinner shows the step that runs, and how many pages are rendered. A build ends with a table of the pages with the most JavaScript. `sokudo dev` prints one line for each page it renders, each file you save and each error. In a pipe or CI there are only plain lines.
- **`build()` from `sokudo` prints nothing.** Its result has the errors, the warnings and, new, `notes`.
- **`dist/manifest.json`**: `scripts` lists every JavaScript file, and each page names the ones it loads. `islands`, `cache` and `stats.cacheableSize` are gone.
- **Smaller pages** ([#96](https://github.com/iam-mrkeyboard/pulse-js/issues/96)). The whole runtime is 5.6 KB instead of 8.7 KB (compressed), and `examples/counter`'s page 2.9 KB instead of 3.4 KB. A page listens only for the events in its markup, and warnings for developers are only in development.
- **A component that fails in the browser leaves the server's HTML on the page.** The page used to go blank. What the component had started, such as effects and timers with an `onCleanup`, is stopped.

### Fixed

- **`sokudo dev` reloads only for your files.** A `sokudo build` in another terminal reloaded the page, and so did a build with another `outDir` than `dist`. A project inside a folder named `dist` never reloaded.
- **`sokudo clean` never deletes your own files.** With an `outDir` that holds the project, `srcDir`, the pages or `publicDir`, it stops and says so.
- **The docs site and examples work with a screen reader and a keyboard** ([#90](https://github.com/iam-mrkeyboard/pulse-js/issues/90)). Fields have labels, buttons have names, headings are in order, and all text has enough contrast. The page check in CI now looks for these with axe.
- **The docs site says Sokudo, and says what is true** ([#84](https://github.com/iam-mrkeyboard/pulse-js/issues/84)). It promised islands, TypeScript in `.pulse` files and hot updates in 100 ms, which do not exist yet. The start page now explains how to install Sokudo and write a first component. Posts from before v0.19 say that Sokudo was called Pulse.
- **A static `style="…"` behaves like an inline style in production** ([#10](https://github.com/iam-mrkeyboard/pulse-js/issues/10)). It used `!important`, so animations and `el.style` could not change it there, while in development they could.
- **Selectors that were broken** ([#61](https://github.com/iam-mrkeyboard/pulse-js/issues/61)): `.a :global(.b)`, commas inside `:is()`, `:where()` and `:not()`, and `body.dark h1`.
- **Swapping two rows** no longer looks at every row between them ([#124](https://github.com/iam-mrkeyboard/pulse-js/issues/124)). Script time in js-framework-benchmark: 3.3 ms instead of 8.2 ms.
- **Clearing a list whose rows have their own effects** takes 27% less time in js-framework-benchmark (47 ms instead of 65 ms) ([#125](https://github.com/iam-mrkeyboard/pulse-js/issues/125)).
- **The build removed CSS that browsers need**: `-webkit-backdrop-filter` and `-webkit-user-select` for Safari, and every animation with an `animation-timeline`.
- **Mistakes in CSS name the file, line and column**, and a selector no browser knows, such as `:deep(p)`, gives a warning.
- **`import { build } from 'sokudo'` works in an installed package.** It could not find the runtime.
- **Rows of several elements work in tables and selects**, and so does a `<Show>` or `<List>` as a row. The build used to refuse them.
- **A component that is a part of an `<svg>`**, such as a `<circle>`, is drawn. It was created as an HTML element.

### Removed

- **From the runtime**, code that no component used: `walk`, `template`, `insert`, `text`, `setAttribute`, `on`, `hydrateDOM`, `hydrateAll`, `P_KEY`, `P_SHOW` and `markKey`. Also `onMismatch` and selector strings in `hydrate(Component, element)`, and `host`, `initialNodes` and `adopt` in `List` and `Show`. Code that calls `List` or `Show` itself adds the nodes they return: `ul.append(List({ … }))`.
- **The last Pulse names** ([#83](https://github.com/iam-mrkeyboard/pulse-js/issues/83), [#15](https://github.com/iam-mrkeyboard/pulse-js/issues/15)). Only the `.pulse` extension stays.
  - Imports from `pulse/runtime` and `pulse-framework/runtime` worked in v0.19 and no longer do. Write `sokudo/runtime`.
  - A handler by its name in quotes, `data-on-click="save"`, does nothing any more. Write `onClick={save}`.
  - `sokudo clean` leaves the `.pulse/` folder of v0.18 and earlier. Delete it.
- **`mountPrimitives`**, as announced in v0.19.0, and with it `P_HYDRATED`, `P_LIST` and `markRoot`. They read and wrote the `<pulse-list>` and `<pulse-show>` elements in hand-written markup. Write a `.pulse` component, or call `List` and `Show`.
- **`CSSScoper` and the option `extractStyles`** of `TemplateTransformer` and `SSRRenderer`. CSS is always in `ComponentCompiler.cssByFile`, never in a component's code.
- **Config options that never did anything** ([#43](https://github.com/iam-mrkeyboard/pulse-js/issues/43)): `pages.defaultLayout`, `build.target`, `build.splitting`, `build.treeshake`, `build.islands`, `build.ssr`, `optimization.inlineStyles`, `optimization.criticalCSS`, `optimization.prefetch` and `devServer.open`. Delete them from `sokudo.config.ts`. Your site does not change.
- **Code that nothing used** ([#21](https://github.com/iam-mrkeyboard/pulse-js/issues/21)): a second error overlay, an "auto-fixer" and a code analyzer were in the package, but no command ran them. With them go `docsUrl`, `quickFixes` and `preview` on `CompilationError`. The link pointed to a domain that is not ours ([#85](https://github.com/iam-mrkeyboard/pulse-js/issues/85)).

## [0.19.0] - 2026-12-23

Your code does what you wrote: scripts are plain JavaScript, lists keep their rows, and events and forms work as in HTML. Pulse is now called Sokudo. This release has many breaking changes, each with what to do. The package is not on npm yet.

### Performance

js-framework-benchmark, nine CPU tests, everything in the same run ([full results](docs/research/benchmarks.md#js-framework-benchmark)):

| | v0.18 | v0.19 | Solid 2.0.0-rc.18 |
| --- | --- | --- | --- |
| Time compared with vanilla JS, geometric mean | 1.17× | **1.08×** | 1.10× |
| Memory with 1,000 rows | 2.89 MB | **2.50 MB** | 2.91 MB |
| JavaScript of `examples/counter`'s page, gzip | 4.7 KB | **3.4 KB** | not measured |
| All runtime modules, gzip | 7.0 KB | 8.7 KB | not measured |

Code that calls the runtime directly, without components, clears rows about 17% slower ([#125](https://github.com/iam-mrkeyboard/pulse-js/issues/125)).

### Changed

- **`sokudo dev` and `sokudo preview` listen on `localhost` only.** Add `--host`, or set `devServer.host`, to open them to your network. A tunnel or proxy with its own name needs that name in `devServer.allowedHosts`.
- **The dev server sends source files and what they import, nothing else.** The routes `/components/*` and `/__component`, which no page used, are gone.
- **A page that fails to render on the server fails the build** ([#54](https://github.com/iam-mrkeyboard/pulse-js/issues/54)). It used to be a warning, and the page was often blank for visitors too. For pages that can only run in a browser, set `build.ssrErrors: 'warn'`. A compile error on a page without JavaScript now fails the build as well.
- **Source maps are off by default** ([#79](https://github.com/iam-mrkeyboard/pulse-js/issues/79)). They publish your source. Set `build.sourcemap: true` to keep them.
- **`public/logo.svg` is `/logo.svg` in development**, as in the build. It was `/public/logo.svg` ([#42](https://github.com/iam-mrkeyboard/pulse-js/issues/42)).
- **Scripts are read as JavaScript** ([decision 0018](docs/decisions/0018-scripts-as-javascript.md), [#80](https://github.com/iam-mrkeyboard/pulse-js/issues/80)). Every statement runs, in the order of the file, and any declaration works. Check these when you upgrade:
  - **Code that was dropped now runs**: top-level `createEffect(…)`, calls, `if`, loops and imports without names ([#51](https://github.com/iam-mrkeyboard/pulse-js/issues/51)). It runs once on the server too, where timers do not start and `fetch` does not answer.
  - **`const state = { … }` is an ordinary object.** It used to turn into signals. Use `createSignal`. The build warns when the page shows such an object and an event handler changes it.
  - **Every `{…}` in a template is an expression** ([#37](https://github.com/iam-mrkeyboard/pulse-js/issues/37)). Text with braces used to be printed as it stood. Put `is:raw` on the element, or write `{'{'}`.
  - **A name that nothing declares fails the build.** It used to be printed as text, braces included. In a component whose script declares nothing, it is still a prop.
  - **A memo's name is its value in scripts too**, like a signal's. `const x = double + 1` used to join the function's source.
  - **`const { label } = props` stays live**, so `label` reads the prop each time ([#69](https://github.com/iam-mrkeyboard/pulse-js/issues/69)). Use `let` for a copy.
- **Broken markup fails the build**: an element, tag, quote, comment or `{` that is never closed, and a closing tag too many ([#47](https://github.com/iam-mrkeyboard/pulse-js/issues/47)). Browsers repaired it in their own ways. Closing tags HTML lets you leave out, such as `</li>`, are still optional.
- **Events work as in plain HTML.** Check these when you upgrade:
  - **Handlers on ancestors run too**, from the inside out, until one calls `stopPropagation()` ([#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64)). Only the innermost one used to run.
  - **`event.currentTarget` is the element with the handler** ([#65](https://github.com/iam-mrkeyboard/pulse-js/issues/65)). It was `document`.
  - **`onFocus`, `onMouseEnter`, `onScroll` and other events that do not bubble** run only on their own element ([#11](https://github.com/iam-mrkeyboard/pulse-js/issues/11)). Use `onFocusIn` on a parent to hear about its fields.
- **`bind:value` on `type="number"` and `type="range"` gives a number**, or `null` when the field is empty ([#66](https://github.com/iam-mrkeyboard/pulse-js/issues/66)). It was a string.
- **A `bind:` that cannot work fails the build** and says what to use ([#92](https://github.com/iam-mrkeyboard/pulse-js/issues/92)): on a value that is not a signal, on a component, on radio buttons, file inputs and `<select multiple>`, and for properties other than `value` and `checked`. It was ignored.
- **`null`, `undefined` and `false` remove an attribute, and `true` sets it empty** ([#14](https://github.com/iam-mrkeyboard/pulse-js/issues/14)). `hidden={false}` used to hide the element. `aria-*`, `data-*`, `draggable`, `contenteditable` and `spellcheck` keep `"true"` and `"false"`.
- **Components without a script are compiled like all others.** Any expression works in them, updates keep the page's nodes, and every button can have its own handler. `props.onClick` is no longer attached to the first button by itself.
- **`<List>` updates rows in place** ([decision 0017](docs/decisions/0017-list-updates-in-place.md)). Replacing an item (`{ ...todo, done: true }`) writes only what differs. Focus, typed text and component state in the row stay, and an edit is about 9 times faster. Check these when you upgrade:
  - **Components in a row are not remade when the item changes.** Read `props` in the template or an effect, not once at the top of the script.
  - **Without a `key`, an item replaced in the same place keeps its row.** Give a `key` when rows hold state and items are replaced by unrelated ones.
  - **`data-p-key` is only on rows of the server's HTML, and only when the List has a `key`.**
  - **`virtual` and `flip` are removed** from the `List` function. `<List>` in a template never had them.
- **Templates compile to plain DOM code** ([decision 0016](docs/decisions/0016-templates-as-dom-code.md)). The browser no longer interprets bindings from the markup. Creating 1,000 rows takes about a third less time, and rows with nested parts about 60% less. Check these when you upgrade:
  - **Children appear only where the component puts them**, with `<slot />` or `{props.children}`. A component with neither used to get them at its end.
  - **Markup that browsers rearrange fails the build**, for example `<div>` in `<p>`, or `<tr>` at the top of a component. The error names both elements. Rows directly in a `<table>` get the `<tbody>` a browser would add.
  - **A `<Show>` or `<List>` can't be the only content of a row in a table or select.** Filter the array in `each`, or put it inside the `<tr>`.
  - **Errors in row and branch expressions are logged** as `[Sokudo] Error in a template expression`. They were silent.
  - **The attributes `each`, `when`, `key`, `fallback`, `data-bindings`, `data-template-id`, `data-pulse-component`, `data-p-list` and `data-p-c` are gone from the page.** Don't select on them in CSS or tests.
- **New reactive core** ([decision 0015](docs/decisions/0015-reactive-core.md)). Same functions, about half the memory per list row. Three behaviors change:
  - **`createMemo` computes when it is read**, not when it is created. If you used a memo for a side effect, use `createEffect`.
  - **An error in an effect no longer reaches the code that wrote the signal.** It is reported as an uncaught error in the browser, and the other effects still run. An error in an effect's first run still reaches the code that created it.
  - **A write inside an effect runs other effects after that effect finishes**, not in the middle of it.
- **Renamed the framework to Sokudo for npm.** Package name is `sokudo` (was `pulse`); CLI binary is `sokudo` (was `pulse`); config file is `sokudo.config.ts` (was `pulse.config.ts`); TypeScript import is `import … from 'sokudo'` / `sokudo/runtime` / …. The monorepo package lives in `packages/sokudo`. Scaffold with `bun create sokudo` (`create-sokudo`). The GitHub repository remains `iam-mrkeyboard/pulse-js`. The `.pulse` single-file component extension and DOM tags (`pulse-list`, `pulse-show`, `data-p-*`) are unchanged so existing markup and hydration markers stay valid. Legacy `pulse/runtime` and `pulse-framework/runtime` import specifiers still resolve in the Bun plugin / rewrite for one release.

### Added

- **Inline page CSS, off by default** (`optimization.inlineCSS`). Each page's stylesheet goes in its HTML, which saves a round trip before first paint (docs site on emulated slow 4G: 1,360 to 760 ms). The build writes a `_headers` file whose Content Security Policy allows exactly that CSS by hash, and `sokudo preview` sends the same policy. Stylesheets over 20 KB, or with relative URLs, stay linked. **If your site already sends its own policy, add the generated hashes to it, or pages show without styles.**
- **`sokudo build` preloads the full static import chain of each interactive page** ([#95](https://github.com/iam-mrkeyboard/pulse-js/issues/95)). Each page's HTML and manifest list the entry followed by every chunk it imports statically, so the browser fetches shared chunks in parallel instead of after the entry. Lazy (dynamic) chunks stay lazy. `sokudo dev` preloads the page module and `/runtime/hydration.js`.

### Deprecated

- **`mountPrimitives`**, which reads `<pulse-list>` and `<pulse-show>` in hand-written markup. It is removed in the next minor release. Write a `.pulse` component, or call `List` and `Show`.

### Fixed

- **Files in `public/` are in the build** ([#42](https://github.com/iam-mrkeyboard/pulse-js/issues/42)). They were left out, so favicons, `robots.txt` and images were missing online.
- **`sokudo preview` shows every page and the latest build.** Pages with a dot in the URL, such as `/blog/v0.9`, gave 404 ([#111](https://github.com/iam-mrkeyboard/pulse-js/issues/111)). Pages were cached for a year, and compressed assets not at all ([#48](https://github.com/iam-mrkeyboard/pulse-js/issues/48)).
- **Templates can call functions and use imports from the script** ([#52](https://github.com/iam-mrkeyboard/pulse-js/issues/52)): `{formatDate(day)}`, `{site.title}`. The dev server now sends `.ts` and `.json` imports as JavaScript, so they work there too.
- **Default values and `...rest` in destructured props** ([#69](https://github.com/iam-mrkeyboard/pulse-js/issues/69)). A component using them, as the guide teaches, failed to show.
- **Compile errors name the file, line and column**, and a failed build prints them instead of "Bundle failed" ([#19](https://github.com/iam-mrkeyboard/pulse-js/issues/19)).
- **State with a name that starts with `set`**, such as `settings`, shows its value ([#16](https://github.com/iam-mrkeyboard/pulse-js/issues/16)).
- **Parameters, locals and `{ count }` in expressions** ([#17](https://github.com/iam-mrkeyboard/pulse-js/issues/17)). A parameter named like a signal broke the build, and newer syntax such as `1_000` showed the source of a function.
- **`createSelector(count)`** works with a signal's name ([#107](https://github.com/iam-mrkeyboard/pulse-js/issues/107)).
- **`a < b` in text, `href=/docs` without quotes, and attribute names with `_` or `.`** The first lost its `<`, and the others broke the tag.
- **A page can be named after a keyword**, such as `new.pulse`, or after something it imports.
- **Forms are filled in by the server** ([#39](https://github.com/iam-mrkeyboard/pulse-js/issues/39)). `value`, `checked` and `selected` are in the HTML, and what a visitor types before the script has loaded is kept.
- **`bind:` with a setter of any name.** `const [n, updateN]` with `bind:value={n}` failed when the page loaded, because the compiler expected `setN`.
- **`bind:value` and `onInput` on the same field** both run. The second one was dropped.
- **A `<select>` with `bind:value`** shows the right option when its options arrive later.
- **Components receive `style`** like any other prop ([#12](https://github.com/iam-mrkeyboard/pulse-js/issues/12)).
- **An edited row that did not show** when the same update added or removed another ([#106](https://github.com/iam-mrkeyboard/pulse-js/issues/106)).
- **`index` in rows** follows the row when it moves, in text and in handlers ([#33](https://github.com/iam-mrkeyboard/pulse-js/issues/33)).
- **Lists without a `key`** show repeated values, and `each` accepts a `Set`, `Map` or generator ([#72](https://github.com/iam-mrkeyboard/pulse-js/issues/72)).
- **Rows of only text, or of several elements.** Text rows appeared twice after the page loaded and never went away, and only the first of several elements was shown.
- **Development checks are no longer in production files** ([#36](https://github.com/iam-mrkeyboard/pulse-js/issues/36)).
- **`sokudo/runtime`, `/dom`, `/list` and `/show` imported directly** share one reactive core. Each file had its own copy, so a List did not react to a signal from `sokudo/runtime`. Apps built with Sokudo were not affected.
- **Component children** ([#63](https://github.com/iam-mrkeyboard/pulse-js/issues/63)). They render at `<slot />` or `{props.children}` as markup, can use the parent's signals and handlers, and hydrate. `<slot>fallback</slot>` shows when no children are passed.
- **`<List>` and `<Show>` in tables, selects and SVG** ([#82](https://github.com/iam-mrkeyboard/pulse-js/issues/82)). Rows stay in their table, and shapes in an `<svg>` are drawn.
- **`<Show>` no longer moves its content when the condition changes from one true value to another** ([#35](https://github.com/iam-mrkeyboard/pulse-js/issues/35)), so inputs keep focus and animations continue. It also renders again if the server showed the other branch.
- **`null`, `undefined` and `false` in text render nothing** ([#38](https://github.com/iam-mrkeyboard/pulse-js/issues/38)), so `{open() && 'Yes'}` works. To show the word, write `{String(value)}`. `null` and `undefined` in a bound `class` give an empty class.
- **`checked={false}` is no longer checked in the server's HTML** ([#40](https://github.com/iam-mrkeyboard/pulse-js/issues/40)), and `disabled={false}` works in rows.
- **A row variable used only in a spread** (`[...row.tags]`) works ([#18](https://github.com/iam-mrkeyboard/pulse-js/issues/18)).
- **A failed hydration** stops the effects it had started before it renders the page again.
- **Effects inside effects** ([#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29)). They are replaced when the outer effect reruns. Before, every rerun left one more copy running.
- **One failing effect** ([#30](https://github.com/iam-mrkeyboard/pulse-js/issues/30)) no longer stops the others.
- **Repeated effect runs** ([#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31)). An effect runs once per write, even when it reads a signal and memos of it. An effect that keeps triggering itself is reported and stopped after 100 rounds.
- **Leaks in removed List rows** ([#34](https://github.com/iam-mrkeyboard/pulse-js/issues/34), in part). The effects of a Show or a List inside a removed row now stop. A hidden Show branch still keeps running.
- **List hydration when the server rendered other rows** ([#88](https://github.com/iam-mrkeyboard/pulse-js/issues/88)). A List with more, fewer, moved or different items than the server's rows could fail and render the whole page again, which lost what the user had typed. It now takes over the rows it has an item for, removes the rest and adds what is missing. In development it warns.
- **JSON-LD and other scripts in the markup** ([#67](https://github.com/iam-mrkeyboard/pulse-js/issues/67)). `<script type="application/ld+json">` was taken for setup code, and the page came out empty. Setup code is now the first inline script that is not inside another element, and component CSS is the first such `<style>`. Any other script or style stays in the page as written: one inside an element, one with `src`, or data. If your setup `<script>` or component `<style>` is inside an element, move it out.
- **Setup code before the markup together with a `<script>`.** Both run. Before, the first part was printed on the page.
- **Signals that start from another value** ([#76](https://github.com/iam-mrkeyboard/pulse-js/issues/76)). `const base = 5; const [n, setN] = createSignal(base)` crashed. The declarations of a script now run in the order you write them. Code that reads a signal above the line that creates it now fails, as in any JavaScript: move the signal up.
- **`onCleanup` in a root** ([#93](https://github.com/iam-mrkeyboard/pulse-js/issues/93)) runs when the root is disposed, and in a List row when the row is removed. It used to be ignored outside effects.
- **Startup time of `sokudo dev`** ([#91](https://github.com/iam-mrkeyboard/pulse-js/issues/91)). It printed seconds as milliseconds, so usually `Ready in 0ms`.

### Security

- **Upgrade if you use the development server.** This release changes which files it sends and who can reach it (see Changed).
- **A `javascript:` URL from an expression is replaced** by `about:blank#blocked` in `href`, `src`, `action`, `formaction` and `data` ([#94](https://github.com/iam-mrkeyboard/pulse-js/issues/94)).
- **Rendering pages loads no files from the network.** `sokudo build` and `sokudo dev` used to request the iframes and stylesheets a page names. happy-dom is updated to version 21, which also fixes its published security advisories.

## [0.18.0] - 2026-10-05

### Security

- **No `eval` / `new Function` anywhere in the browser.** Pulse pages now run under a strict Content Security Policy (`script-src 'self'`, no `'unsafe-eval'`). The SFC compiler emits every runtime expression as a real closure: `<List each>` / `key`, List row text and attribute bindings, `<Show when>`, and `on*` / `bind:` handlers (top level and inside List rows, including nested Lists). The markup only references a closure (`each="<tag>:3"`, `data-on-click="<tag>:7"`). The runtime's string evaluator (`safeEvalExpr`, its expression cache and the scope/accessor tables built for it) is deleted. On v0.17.0, 8 of the 30 docs pages broke under that policy (27 CSP violations). Now all 30 pages and `examples/counter` hydrate and stay interactive with 0 violations. The production HTML has no inline scripts, so no nonce or hash is needed.
- **Strict style CSP for production pages.** Pages now pass `default-src 'self'` with no `'unsafe-inline'` for styles (v0.17.0: 74 violations across the docs). Component CSS is no longer inlined as `<style>`: each page links one hashed stylesheet (`assets/page-<route>-<hash>.css`) holding the scoped CSS of the components it renders (imports first, then the page), a base rule for Sokudo's wrapper elements, and generated classes for inline styles. Static `style="…"` attributes compile to a class (`ps-<hash>`, declarations `!important` so they still win like an inline style), merged into the element's static or bound class. Style bindings write through CSSOM (`style.cssText`), which CSP allows; styles the server render produced become `pd-<hash>` classes that the binding drops after hydration. `pulse dev` and direct compiler use keep inline styles. Checked on all 30 docs pages and `examples/counter`: 0 violations, 0 `replaceWith`, interaction checks pass, rendering pixel-identical to inline styles.
- **`pulse dev` works under `script-src 'self'`.** The dev page no longer uses inline scripts: hydration is an external module (`/__sokudo/hydrate.js?page=…`), the inline import map is gone (served modules import the runtime by `/runtime/*.js` URL), and the error page's reload script is external. All 30 docs pages hydrate in dev with 0 violations.

### Changed

- A template expression that is not valid JavaScript now **fails the build** with `Sokudo Error: cannot compile template expression {…}`. It used to fail at runtime in the browser.
- `mountPrimitives(container, exprs, primitives, templates)`: the second argument is now the compiler-generated expression table (`{ t, x }`) instead of a scope object. Compiled output is updated. Hand-written markup must reference closures (`each="t:0"`) instead of carrying code. Named delegated handlers on hand-written roots (`data-on-click="increment"` + `__pulseHandlers`) still work.
- Compiled components no longer build the runtime `scope` object and its `__accessors` table, and no longer set `container.__pulseScope`. The expression table is set as `container.__px`.
- List rows and Show branches parse their template once per List/Show and clone it for each row. They used to run `innerHTML` for every row.
- Delegated events inside List rows: the row item comes from the nearest row root, for every event type. Per-row listeners are gone. Compiled components register the event types their markup uses beyond the default set (`delegate()`); `focus` / `blur` and other non-bubbling events are delegated in the capture phase (the default `focus` / `blur` listeners never fired).
- The component scope id (CSS scope class and expression tag) is a hash of the file's path relative to the project root plus its content, instead of a hash of the file name.
- Each build records the files it writes in `dist/.pulse-files.json` and deletes files of the previous build it did not write again.
- `bun run typecheck` checks both app configs in one program (`tsconfig.apps.json`), and the app tsconfigs map `pulse` to the package sources.

### Fixed

- Handlers inside a nested List's rows no longer also get bound by the outer row, which used to run them with the wrong item. Expressions in inner rows can read the outer row's item (`group.name` inside `<List each={group.tags} as="tag">`).
- `key="id"` (a plain identifier) now means `key={item.id}` as documented. Before, it became `key="{id}"` and failed.
- A text binding whose server-rendered value is `''` updates after hydration. An empty string renders no text node, so the binding used to have nothing (or the wrong node) to update.
- Events other than click/input/change inside a `<Show>` in a List row get the row item (`onKeydown={() => save(row)}` used to fail with `row` undefined), including rows added after hydration.
- Component props written as `{expr}` are real values instead of the literal string `"{expr}"`. They compile to getters, so a signal passed as a prop stays reactive (`<Badge label={msg() || "empty"} />`, `<Live count={n} />`), also inside List rows. Components without a script re-render when a prop changes, HTML-escape prop values, and accept `{props.x}`. String props decode character references.
- `<Show>` inside a component: text bindings inside the branch render and update (they used to point into the inert `<template>`), bindings inside a Show within a List row bind the live content, every node of the branch is kept (not only the first element), text-only branches hide, the server-rendered anchor is reused (no second `Show Anchor`), `fallback={expr}` is evaluated (and stays live) instead of showing its source, and Lists/Shows nested in a branch rendered after hydration mount.
- `bind:value` / `bind:checked` inside List rows and Show branches bind with the row.
- **Component CSS was dropped for every component with a `<script>`.** The compiler put its `<style>` next to, not inside, the element the component returns, so only script-less components were ever styled (in dev and production; the landing page rendered unstyled). Production now links it; dev puts it inside the root.
- Two components with the same file name in different folders no longer share a CSS scope (their styles leaked into each other).
- The build no longer leaves old hashed `page-*` / `chunk-*` files and deleted pages in `dist`. Files the build did not write are never touched.
- `bun run typecheck` works on a fresh clone (it needed `build:sokudo` first for `packages/sokudo/dist/*.d.ts`). Same time as before: 2.6 s for the app configs.
- The VS Code extension no longer offers completions or hover docs for `Portal`, `Suspense` and `ErrorBoundary`, which do not exist. The docs no longer document a `<Portal>` primitive. The docs footer links to https://github.com/iam-mrkeyboard/pulse-js.

### Removed

- `runtime/safe-eval.ts` and the `evalSSR` / `interpolateSSR` / `safeEvalSSR` exports of `server/template-transformer`. These were an unused string-expression interpreter (only their own test imported them).
- The unused `wrapHTML()` in `server/html-wrapper.ts`, which carried a `'unsafe-eval'` CSP meta tag (the dev server uses `SSRRenderer.wrapHTML`).

### Performance (same machine, v0.17.0 → v0.18.0)

- Compiled-SFC version of the js-framework-benchmark app (`benchmarks/js-framework-benchmark/src/App.pulse`, which exercises List/row bindings/row handlers), in-page median over 8 interleaved rounds: geomean **22.87 → 14.40 ms (−37%)**. select −78%, remove −36%, swap −35%, create 10k −34%, append 1k −29%, create 1k −28%, replace 1k −28%, update every 10th −21%, clear −11%.
- Runtime chunk in the docs build: 9,929 → 9,019 B (gzip 4,090 → 3,683 B, −10%). After the fixes above: 10,216 B (gzip 4,291 B). Per-page JS over the 30 docs pages: 261,710 → 246,683 B (gzip 107,206 → 101,042 B). HTML: 132,079 → 130,733 B. Static pages still ship 0 JS (17 of 30).
- js-framework-benchmark keyed Pulse entry (`src/main.js`, which uses the runtime API directly): its bundle is byte-identical before and after. Three runs of those same bytes (count 12, 01–09) gave a Pulse/vanilla geomean of 1.140, 1.145 and 1.163, so that spread is this machine's run-to-run noise.
- Fixes above, measured against the no-eval state: compiled-SFC geomean 17.36 → 15.11 ms and 17.07 → 15.81 ms (two interleaved runs in opposite orders, 8 rounds; row events are delegated instead of bound per row). A 12-round × 40-iteration run of swap / remove / select / clear shows no regression (−1% to −8%).
- Docs build, 30 pages: per-page JS 246,683 → 219,551 B (gzip 101,044 → 96,129 B), because component CSS no longer ships inside JS and HTML. HTML 130,733 → 112,961 B. The CSS moved into 30 per-page stylesheets, 87,128 B in total (gzip 28,512 B; per page 950 B gzip on average, 1.9 KB max). One site-wide stylesheet would be 9.0 KB gzip, and it would also be wrong, because pages define conflicting global `body` rules. `examples/counter` JS 10,792 → 11,745 B (gzip 4,156 → 4,632 B).
- Cost of the linked stylesheet: on a cold load at 150 ms RTT / 1.6 Mbps, first contentful paint is 190–320 ms later (one render-blocking round trip). Warm cache and unthrottled: no difference. There is no flash of unstyled content (the stylesheet is in `<head>`).


---

## [0.17.0] - 2026-09-26

### Fixed

- **Static pages ship zero JavaScript.** The page classifier treated any `let` in a component script as interactive, so data-only pages (blog posts v0.11+, most docs pages) loaded ~20 KB of JS each. A component now needs client JS only if its script uses signals/effects/lifecycle, the `state` façade or browser APIs, or its markup has `on*={…}` / `bind:` / `on:`. docs site: 23 → 13 pages with JS; total per-page JS 472,513 → 261,710 B.
- **`{expr}` inside `<pre>` / `<code>` / `<textarea>` / `<title>`** now interpolates (`CodeSnippet` rendered the text `{code}`). Two causes: those tags were parsed as raw text, and the script parser classified any declaration whose value *contains* `=>` (here, sample code in a string) as a function, so it never became a template binding.
- **Literal braces in code samples** use the new `is:raw` attribute (children emitted verbatim, attribute stripped); `&#123;`/`&#125;` still work for single braces.
- **Source maps:** `build.sourcemap: true` now emits an external `.map` per JS asset plus a `sourceMappingURL`; `false` emits none (before, no maps were written either way).
- **Comments no longer leak into pages:** a `// …` header before `<script>` (counter.pulse) and `<!-- … -->` comments are dropped by the parser.
- **Missing spaces after inline elements** (`2remaining`, `0items left`, `</strong>— a`): the parser deleted every whitespace-only text node; it now collapses whitespace HTML-style and keeps a space next to inline content. `<pre>`/`<textarea>` keep whitespace verbatim.
- docs site lists with stable ids are keyed (`blog`, `list`, `examples/todo`, `features/list`, `features/show`).
- Stray `console.log`s removed from the CLI startup banner, HTML parser, validator and form compilation.

### Removed

- Old build path superseded by SSR + `Bun.build` in v0.16: `bundler/entry-generator`, `code-splitter`, `minifier`, `runtime/runtime-builder` (+ test).
- Old islands compiler cascade: `bundler/compiler/component-compiler`, `code-generator`, `template-compiler`, `slots-compiler`, `component-resolver`, `template-optimizer`, `prop-inferencer`, `reactivity-transformer`, and `runtime/error-boundary` (only emitted by that codegen).
- Orphans: `bundler/reactivity-analyzer`, `bundler/usage-detector`; dev-server members that were constructed but never used (`server/page-compiler`, `mount-script-generator`, `hot-reload`, `module-graph`); unused types and error classes.
- Public exports of the removed classes (`RuntimeBuilder`, `CodeSplitter`, `EntryGenerator`, `Minifier`, `CodeGenerator`, `TemplateOptimizer`, `ReactivityAnalyzer`, bundler `ComponentCompiler`). `ComponentCompiler` / `TemplateTransformer` exported from `pulse` and `pulse/compiler` are the real compiler.
- Scratch scripts (`test_*.ts` at the root and in the framework, `test-parser.ts`, `inspect_ultrahtml.ts`, extension `debug-tree.js`, `scripts/*`, `test-fixtures/`), stale configs (`pulse-framework/sokudo.config.ts`, `pulse-app/index.ts`), the stale extension `package-lock.json`, and unused `ultrahtml` / `puppeteer` dependencies of the framework package.

### Changed

- **Monorepo layout** (Bun workspaces): `packages/sokudo` (was `pulse-framework/`), `packages/vscode-extension` (was `extension/`), `apps/docs` (was `pulse-app/`), `examples/counter` (new), `benchmarks/micro` (was `bench/`), `benchmarks/js-framework-benchmark`. Root `package.json` scripts: `build`, `test`, `typecheck`, `dev`, `bench`; shared `tsconfig.base.json`; one root `bun.lock`.
- Package name stays `pulse`; import specifiers unchanged (`pulse`, `pulse/runtime`, `pulse/runtime/dom|list|show`, `pulse/cli`). New: `pulse/compiler`, `pulse/runtime/hydration`, and `types` for every subpath export. The docs app package is now `@pulse/docs` and imports from `pulse` (legacy `pulse-framework/runtime*` specifiers still resolve).
- Framework version lives in one place (`src/version.ts`, asserted equal to `package.json` by a test) instead of seven hard-coded strings.
- Static components are serialized from the parsed template instead of a regex over the source.
- `benchmarks/js-framework-benchmark/pulse-runtime` re-synced to the current runtime; `sync-runtime.sh` added.
- CI updated for the monorepo layout (`.github/workflows/ci.yml`: install, build, typecheck, test, docs and examples build).

---

## [0.16.0] - 2026-09-24

### Added

- Adopt-and-bind hydration: client adopts SSR DOM via `data-p-h` / `data-p-key` / `data-p-list` / `data-p-show` markers instead of remounting with `replaceWith` (PR #3).
- `hydrate(Component, target)` preserves matching SSR roots; List/Show host mode keeps hosts in place and adopts keyed children.
- `renderToString` marks hydratable roots for tests / light SSR.
- Hydration mismatch fallback with `onMismatch` and a dev `console.warn` when the SSR root is missing.
- Shared SFC compiler at `src/compiler` (server `ComponentCompiler`; bundler interactive path delegates) (PR #1 / #2).
- Keyed `<List>` reconcile with common prefix/suffix + Map reuse; explicit `key` wiring through transformer and mount (PR #1 / #2).
- Longest-increasing-subsequence reorder in the keyed `List` middle range after the prefix/suffix skip, run only when surviving rows actually moved (PR #6).
- `createSelector` and `createRoot` on the core runtime (Solid-style selected-row updates; List disposes row effects on remove) (PR #6).
- Production browser runtime files under `dist/runtime/` and `pulse/runtime` package exports (PR #6).
- `dist/index.d.ts` emitted from `tsconfig.dts.json` so package `types`/`exports` resolve after build (PR #6).
- Dev-only `console.warn` when `List` sees duplicate keys (Map reconcile keeps the last item; no production cost) (PR #6).
- List remounts a row when the key is unchanged but the item object identity changes (immutable plain-object updates) (PR #6).
- js-framework-benchmark keyed entry (`benchmarks/js-framework-benchmark`) using one delegated click listener on `<tbody>` (PR #5 / #6).
- Headless Chromium microbenchmark harness under `bench/` with recorded local results (PR #1 / #2 / #3).
- Project hygiene: `CHANGELOG.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, GitHub issue/PR templates, and CI workflow.
- Blog post for v0.16.0 on the docs site.

### Changed

- Restructured framework layout kept as source of truth: flattened `server/`, richer `runtime/` (batch / onCleanup / memo), bundler additions (`unified-parser`, `validator`, `safe-compiler`, …), `dev/` tools, `llm/` introspector (PR #2).
- State façade exposes getters **and** setters so `state.count++` / assignment work; text bindings wrap with `String(...)` and run inside effects (PR #1 / #2).
- FLIP list animations are **opt-in** via `flip: true` (PR #2).
- pulse-framework and pulse-app versions aligned at **0.16.0**. VS Code extension remains on **1.5.0** (no code changes in this release).
- README size claims updated to measured minified+gzip figures (see README); prior “0–1.2KB” / “0.8KB” claims removed.

### Fixed

- Bare leading script-less SFCs peeled correctly in `unified-parser` `splitSections` (PR #1 / #2).
- Safer expression evaluation via `safeEvalExpr` (replaces raw per-evaluation `new Function` call sites) (PR #1 / #2).
- Error-boundary and HMR error UI use `textContent` / DOM APIs instead of HTML injection (PR #1 / #2).
- `errors-v2` → `errors` import fix in `dev/auto-fixer.ts`, `dev/error-overlay-v2.ts`, and `test_dev_tools.ts` (PR #2).
- Delegated events and effect-wrapped text bindings for reactive updates (PR #1 / #2).
- Row swap no longer `insertBefore`s the whole middle of the list (PR #6).
- Empty list clear uses a bulk `replaceChildren` path (PR #6).
- List item `class` / attribute bindings stay on the item instead of being hoisted (PR #6).
- Compiled SFCs import `pulse/runtime` instead of `/runtime/*.js` (PR #6).
- `RuntimeBuilder` emits a non-empty production runtime (path + TS transpile) (PR #6).
- Script transform skips locally shadowed state names (`const data` inside `buildData`) (PR #6).
- `pulse-app` depends on `file:../pulse-framework` (Bun `link:` failed against package name `pulse`) (PR #6).
- Dev server imports and serves the real `hydrate` (`/runtime/hydration.js` + allowlist) (PR #6).
- Nested template-literal class attributes (``class={`btn btn-${x}`}``) emit valid JS; the docs site minifies with terser (PR #6).
- `tsc --noEmit` is clean after import-path fixes (PR #6).
- Hygiene: untracked extension `out/`, framework `dist/`, logs, duplicate wasm; `.gitignore` updated (PR #6).
- **Production build shipped an empty `<body>`** on every page (minified and unminified): nothing ever set the page `staticHTML`, the minifier stripped the leftover comment, and page JS was never loaded (island imports used bare `pulse/runtime` specifiers the browser could not resolve). `pulse build` now server-renders each page into `<div id="app">` with the `data-p-h` / `data-p-c` / `data-p-list` / `data-p-show` (and, for keyed lists, `data-p-key`) hydration markers, and bundles one hydration entry per interactive page (`Bun.build`, shared chunks, `/assets/*`), which adopts that DOM instead of remounting. Pages with no interactive components ship no JS (PR #6).
- Build output follows the route tree (`pages/blog/v0.16.pulse` → `dist/blog/v0.16/index.html`); basename collisions no longer drop pages (30/30 built instead of 28), and `outDir` resolves against the project root (PR #6).
- Hydration adopts server-rendered child components (`data-p-c`) and binds adopted `<List>` rows (events, bindings, nested `<Show>`). Object items without a `key` adopt by position instead of all mapping to `"[object Object]"` (PR #6).
- Compiler: adjacent text and `{expr}` interpolations get a `<!---->` separator so they no longer merge into one text node (`Count: {count}` rendered blank); `{decl}` / `{props.x}` interpolations render their value; static components no longer print literal `${props.x}`; explicit accessor calls (`count()`) and `createMemo` work in scripts; inline handlers (`onClick={() => setOpen(!open)}`) and `{handler}` names are resolved; a `<style>` inside a script string is no longer taken as the component stylesheet (PR #6).
- Dev server: SSR resolves `pulse/runtime*` with a Bun plugin; happy-dom no longer replaces the native `Response` (Bun.serve failed with "Expected a Response object"); pages get an import map for `pulse/runtime*` and the real HMR client instead of a `/@vite/client` placeholder; SSR does not attach document event delegation (PR #6).
- `pulse build --no-minify` (documented in `--help`) is accepted (PR #6).

### Security

- Error UI no longer injects HTML via `innerHTML` for boundary / overlay messages (PR #1 / #2).
- Expression eval hardened behind `safeEvalExpr` with a stricter scope (PR #1 / #2).
- Template transformer no longer uses `new Function`; it goes through the shared `safeEval` evaluator (PR #6).

### Removed

- Superseded bundler copies deleted after restructure: `src/bundler/runtime/dom.ts`, `src/bundler/runtime/primitives/list.ts` (PR #2).

### Local measurements (not public benchmark claims)

From `bench/RESULTS.md` on HeadlessChrome via Puppeteer:

| Case | Median |
|------|--------|
| hydrate_1k keyed rows (SSR already in DOM) | ~0.2 ms |
| remount_1k keyed rows | ~1.0 ms |
| List append_1k (prefix/suffix+Map) | ~2.6–2.7 ms |
| List append_1k (always-insertBefore) | ~5.4–5.9 ms |

From `benchmarks/js-framework-benchmark/RESULTS.md` (js-framework-benchmark CPU tests, Chrome 151, headless, count 10, same run as vanillajs / Solid / Vue):

| Test | Pulse / vanilla |
|------|-----------------|
| Create 1,000 rows | 1.11 |
| Select a row | 1.14 |
| Swap two rows | 1.13 |
| Create 10,000 rows | 1.17 |
| Clear all rows | 1.39 |
| **Geometric mean (9 CPU tests)** | **1.16** |

Measured and rejected during PR #6: clearing via `textContent = ''` (slower than `replaceChildren`) and merging the label and select effects into one (select about 3× slower).

---

## [0.15.0] - 2026-02-06

Reconstructed from blog post *Sokudo v0.15.0 Released* (“The Performance Update”).

### Added

- Functional, tree-shakable core runtime (blog: ~4kB gzip vs ~20kB in v0.14).
- Reactivity V2 with automatic dependency tracking and a microtask-based smart scheduler.
- Template cloning DOM engine (`<template>` + path walking with pre-computed integer paths).
- LLM Component Introspector generating deterministic semantic models.
- Redesigned error overlay (glassmorphism UI, suggestions, cleaner stack traces).

### Changed

- Core runtime rewritten from class-based to functional style.

---

## [0.14.0] - 2026-02-05

Reconstructed from blog post *Sokudo v0.14: The "Vibe Coding" Update*.

### Added

- Unified runtime under a single `src/runtime` core (“single source of truth”).
- Microtask scheduler batching signal updates into one DOM flush.
- `template()` and `walk()` DOM helpers for cached templates and path-based traversal.
- `<List>` virtualization via `virtual` prop.
- FLIP reorder animations for lists.

### Changed

- Runtime logic consolidated; duplicate files removed across bundler/server.

---

## [0.13.0] - 2026-01-25

Reconstructed from blog post *Sokudo v0.13.0 Released* (“The Performance Update”).

### Added

- “Path Walker” / “Treasure Map” strategy to locate dynamic nodes without `querySelector`.
- Template hoisting: static trees cloned from `<template>` elements.
- Keyed reconciliation for `<List>` (move existing nodes on reorder).

### Fixed

- Event binding mismatch between server-generated handlers and client delegation.
- `<Show>` / `<List>` signal dependency tracking in more contexts.

---

## [0.12.0] - 2026-01-25

Reconstructed from blog post *Sokudo v0.12.0 Released*.

### Changed

- Unified reactivity runtime as a singleton (fixes split-core / multiple instances).
- Hydration rewritten with scoped traversal for nested List/Show.
- Dev server no-cache headers so components do not go stale.

### Fixed

- Nested List/Show inheriting the wrong hydration scope (broken event handlers).
- Template compilation so signals in `when` / `each` are tracked correctly.

---

## [0.11.0] - 2025-01-24

Reconstructed from blog post *Sokudo v0.11.0: Signal Hydration & Two-Way Binding*.

### Fixed

- Signal hydration for List/Show (SSR content no longer flashes away; getters invoked).
- Two-way form binding: property assignment (`el.value`), setter extraction from `createSignal`, input events no longer blocked by `preventDefault`, expression attributes serialized correctly.
- Template transformer wraps primitive attributes (`each="{items}"`, `when="{isVisible}"`).
- SSR evaluation of direct state variable names.

### Changed

- Embraces the `createSignal` destructuring pattern for templates.

---

## [0.10.0] - 2025-01-24

Reconstructed from blog post *Sokudo v0.10.0: The Eval Exorcism*.

### Security

- Removed `eval()` from the runtime bindings path.

### Changed

- Bindings moved to safer, scoped evaluation (`new Function` / `safeEvaluate`) with compilation cache.
- Aggressive minification (~40% smaller per blog), tree shaking, better chunk splitting.

---

## [0.9.0] - 2025-01-24

Reconstructed from blog post *Sokudo v0.9 Released*.

### Changed

- Extracted ~150 lines of per-component injected helpers into a shared `/runtime/dom.js` library.
- Cleaner generated code and TypeScript-maintained DOM logic.

---

## [0.8.0] - 2025-01-24

Reconstructed from blog post *Sokudo v0.8 Released* (“The Strict Update”).

### Added

- Bespoke `ScriptParser` (character-by-character token scanning; no regex extraction).
- Strict mode: component logic must live in explicit `<script>` tags.
- `TemplateTransformer` hydration markers (`data-pulse-component`) for nested imports.
- Standardized “Pulse Purple” visual language for default components.

### Changed

- Compilation pipeline moved from regex-based extraction to standards-compliant parsing.

---

## [0.7.0] - 2025-01-20

Reconstructed from blog post *Sokudo v0.7 Update*.

### Added

- Islands architecture with partial hydration (static HTML by default; interactive islands opt-in).
- Core control-flow primitives: `<List>` and `<Show>`.
- Automatic scoped CSS for `<style>` blocks.

---

## [0.6.0] - 2025-01-15

Reconstructed from blog post *Sokudo v0.6 Initial*.

### Added

- First public preview of Sokudo.
- Bun-native toolchain (bundler, dev server, tests).
- Signal-based fine-grained reactivity (`createSignal`).
- `.pulse` single-file components (HTML + logic + scoped CSS).

---

## Notes on tags

Only **v0.16.0** is expected to receive a Git tag when this release is cut.
Older versions (**v0.6.0–v0.15.0**) were never tagged on this repository; compare links for them are omitted.

[Unreleased]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.22.0...HEAD
[0.22.0]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.21.1...v0.22.0
[0.21.1]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.21.0...v0.21.1
[0.21.0]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.20.4...v0.21.0
[0.20.4]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.20.3...v0.20.4
[0.20.3]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.20.2...v0.20.3
[0.20.2]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.20.1...v0.20.2
[0.20.1]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.20.0...v0.20.1
[0.20.0]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/iam-mrkeyboard/pulse-js/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/iam-mrkeyboard/pulse-js/releases/tag/v0.16.0
