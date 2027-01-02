# Specs 01: The `.soku` single-file component format

**Status** Describes the code on `master`, plus the planned 1.0 additions. **Updated** 2026-12-30. **Tracks** [#25](https://github.com/iam-mrkeyboard/pulse-js/issues/25).

**User story.** I write a component as HTML. I add a `<script>` for state and a `<style>` for its look. Sokudo turns it into fast DOM code without me learning a second template language.

Requirements are numbered `SFC-FR-n`. The *Status* column says whether the code meets each one, and since which version. A gap links to the issue that tracks it. Rendering behavior is in [specs 03](03-rendering-and-hydration.md), styling in [specs 04](04-styling-and-csp.md).

## File structure

A component is a file that ends in `.soku`, or in the older `.pulse`, which gives a warning and stops working in the release after v0.21 ([0021](../decisions/0021-soku-file-extension.md)). It has up to three parts, in any order:

```html
<script>
  let count = 0;
</script>

<button onClick={() => count++}>Clicked {count} times</button>

<style>
  button { font-weight: 600; }
</style>
```

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-1 | Setup code is the first inline JavaScript or TypeScript `<script>` that is not inside another element. Component CSS is every such `<style>`, in their order, and `media="print"` on one goes around its rules. Everything else is the template, including other scripts and styles, which stay as written. Setup code can also stand before the first tag, without a `<script>`. | Met |
| SFC-FR-2 | Comments before the first markup (`// …`, `/* … */`, `<!-- … -->`) are file headers and never render. HTML comments inside the template never render. | Met (v0.17) |
| SFC-FR-3 | A file under `src/pages/` is a page. Any other component file is used by importing it. The same name with both endings in one folder stops the build, except in a package. | Met (`.soku` in v0.21). Tests: `tests/soku-files.test.ts` |
| SFC-FR-4 | Whitespace collapses the way HTML does, keeping one space next to inline content, also at the edge inside an inline element, a component, `<List>`, `<Show>` or `<slot>`. Other than in HTML, a line break at such an edge only lays out the source and shows no space. `<pre>` and `<textarea>` keep it verbatim. | Met (v0.21.1). Tests: `tests/inline-spaces.test.ts` |
| SFC-FR-5 | A malformed file (an unclosed tag, quote or `{`, a closing tag too many) fails the build with the file, line, column and reason. Closing tags that HTML lets you leave out, such as `</li>`, stay optional. | Met (v0.19) |
| SFC-FR-6 | Sokudo writes `<html>`, `<head>` and `<body>`. A component's own ones are left out, and what is in them stays where it was, as in a browser. A warning names the file, the line and the attributes that are lost. | Met (v0.20.1), [#162](https://github.com/iam-mrkeyboard/pulse-js/issues/162) |

## Script block

The script runs once per component instance. The template reads its top-level names.

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-10 | `import` statements are kept as written: default, named, renamed, namespace and side-effect imports. Components are imported by default import from the path of their file, and shared state by name (SFC-FR-28). | Met (v0.19) |
| SFC-FR-11 | The runtime functions `when`, `always`, `onCleanup`, `untrack`, `batch`, `createRoot`, `createSignal`, `createMemo` and `createSelector` are available without an import. So is `createEffect`, the name of `always` before v0.21. Importing them from `sokudo` or `sokudo/runtime` also works. | Met |
| SFC-FR-12 | `const [value, setValue] = createSignal(initial)` declares state. The name is its value: `value` and `value()` mean the same in the script and in the template. Assigning to it fails the build and names the setter. | Met (v0.19, [0018](../decisions/0018-scripts-as-javascript.md)) |
| SFC-FR-13 | `const name = createMemo(() => …)` declares derived state, read in the same two ways. | Met |
| SFC-FR-21 | A top-level `let` that changes after the script ran is state: what shows it follows. The script does what the same plain JavaScript does, with any way to declare (patterns too) and to assign (`+=`, `++`, `[a, b] = [b, a]`, `for (a of …)`). A `let` that only event handlers use, or only one effect changes, stays an ordinary variable. | Met (v0.21, [0020](../decisions/0020-plain-javascript-state.md)) |
| SFC-FR-22 | A top-level `const` made from state, props or another such `const` follows them, also when it reads them through functions and objects. It is made at once and in its place, and again only when what it read changed. What it changes itself it does not follow, so `const id = nextId++` stays. `setTimeout`, `setInterval`, `requestAnimationFrame`, `requestIdleCallback`, `fetch` and `new` of anything that is not a plain value start something, so those run once. | Met (v0.21, [0020](../decisions/0020-plain-javascript-state.md)) |
| SFC-FR-23 | A component that calls `createSignal`, `createMemo` or `createSelector` works as before, the whole file: nothing plain in it is state or follows. | Met (v0.21) for one release, [0020](../decisions/0020-plain-javascript-state.md) |
| SFC-FR-24 | A change inside an object or array updates everything that shows it: assignments, `++`, `delete`, patterns, methods such as `push`, `set` and `sort`, and any call of code that is not in the component. It does not matter whether a `let`, a `const`, a prop or an import holds the object, or which component changes it. When a function of another file gives a promise, as `cart.load()` does, the page looks again when it ends. What a `.js` file changes later by itself, in a timer or a connection of its own, is not seen, unless it calls a function of a component. | Met (v0.21, [0020](../decisions/0020-plain-javascript-state.md)) |
| SFC-FR-25 | A `const` keeps what the component changed in an object that the `const` made: `const form = { name: user.name }` and `form.name = text`. It is made again when `user` is another object. | Met (v0.21, [0020](../decisions/0020-plain-javascript-state.md)) |
| SFC-FR-26 | A `const` does not follow what a call out of sight reads by itself, or `const id = ids.next()` would be another id after every change. It does follow what the call gets: `const text = format(list)`. What a store works out follows as a getter: `get total() { … }`, and then `cart.total` in the template or a `const`. | Met (v0.21, [0020](../decisions/0020-plain-javascript-state.md)) |
| SFC-FR-14 | Everything the script declares or imports is available to the template and to handlers: functions, constants, classes, JSON. | Met (v0.19) |
| SFC-FR-15 | Every top-level statement runs in source order, including bare calls (`always(…)`, `console.log(…)`, `if` blocks). | Met (v0.19, [0018](../decisions/0018-scripts-as-javascript.md)) |
| SFC-FR-16 | Any valid name works for state, including names that start with `set` (`settings`). | Met (v0.19) |
| SFC-FR-17 | A local name that shadows state (a parameter, an inner `const`, a caught error) is never rewritten as state, in the script and in the template. Names that start with `_$` are for compiled code: one in a component stops the build, with its place. | Met (v0.19), `_$` unreleased ([#300](https://github.com/iam-mrkeyboard/pulse-js/issues/300)) |
| SFC-FR-18 | The script is parsed as JavaScript, with a real parser, so any valid syntax works. | Met (v0.19). `await` works in async functions, not at the top |
| SFC-FR-19 | `<script lang="ts">` accepts TypeScript in the script and in the expressions of the template. The types are taken out, and every other character stays where it was, so errors name the line and column of the file. The same component with and without `lang="ts"` compiles to the same code. Types are not checked. | Met (v0.21), [#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68) |
| SFC-FR-70 | TypeScript that makes code of its own (`enum`, `namespace`, `constructor(private x)`, `import a = …`), `<Type>value` and decorators stop the build, and the message says what to write instead. A script with types and without `lang="ts"` says to add it. | Met (v0.21) |
| SFC-FR-71 | `sokudo check` reports type errors with file, line and column, including in templates. `if`, `else`, `<Show>` and `<List>` are read as in a script, so `user` is not null inside `<p if={user}>` and in its handlers. A `const` or `when` that reads a `let` sees every value its type allows. `this` and `event` have the type of their element. Props are checked where a component is used, against `interface Props` or the type on `const { … }: … = props`. | Met (v0.21) |
| SFC-FR-27 | `when(value, run)` in a script calls `run` after `value` changed. `value` is written as it is, without `() =>` around it, and can be any expression. A function, a missing part or a `when` in the template stops the build and says what to write. A `when` in which nothing can change gives a warning. | Met (v0.21, [0020](../decisions/0020-plain-javascript-state.md)) |
| SFC-FR-28 | A component file with only a `<script>` that exports names shares them: `let`, `const`, functions and classes. It is not a component and not a page, and has no `<style>` and no default. Its script follows the rules of a component, without `props`, and runs once for each page, before the components that import from it. `import './save.soku'` runs it without taking a name. Two such files can import from each other. | Met (v0.21, [0020](../decisions/0020-plain-javascript-state.md)) |
| SFC-FR-29 | An imported `let` works like one of the component: it can be read, assigned, changed inside, bound to a field and watched, and everything that shows it follows, in every component. An imported `const` or function that reads state follows it too. | Met (v0.21, [0020](../decisions/0020-plain-javascript-state.md)) |
| SFC-FR-69 | Shared names are imported by name, at the top of a component or of another file that shares state. The build stops, with the place and what to write, for a name that is not exported, a default or `* as` import, `import()`, an import in a `.js` or `.ts` file, and a component that also calls `createSignal`, `createMemo` or `createSelector`. | Met (v0.21, [0020](../decisions/0020-plain-javascript-state.md)) |
| SFC-FR-20 | `<script server>` runs only at build time, never ships to the browser, and can export `load()` and `paths()` for data and dynamic routes. | Proposed for 1.0: [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71), [#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44). Design sketch in the developer-flow mockups. |

**Passing a signal itself.** The first argument of `createSelector`, `createMemo`, `always` and `untrack` may be a signal's name, because they call it: `createSelector(selected)`. For any other function, write `() => count`. Signals created inside functions are ordinary JavaScript, read with `count()`.

**The `state` object is gone** ([0018](../decisions/0018-scripts-as-javascript.md)). `const state = { … }` used to become signals because of its name. It is an ordinary object now.

## Template expressions

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-30 | `{expr}` in text renders the value of any JavaScript expression and stays live when the signals it reads change. | Met |
| SFC-FR-31 | `attr={expr}` sets an attribute from an expression and keeps it live. `class={…}` can be combined with a static class, and `style={…}` with a static style. Of anything else that is written twice the last one is used, with a warning. | Met. Tests: `tests/own-names.test.ts` |
| SFC-FR-32 | `null`, `undefined` and `false` in text render nothing. | Met (v0.19, [0016](../decisions/0016-templates-as-dom-code.md)) |
| SFC-FR-33 | Constant expressions (`{1 + 1}`, `{'hi'}`) render their value, written into the markup at build time. | Met (v0.19) |
| SFC-FR-34 | A boolean attribute (`disabled={x}`, `hidden={x}`) is present when true and absent when false, `null` or `undefined`, both in server output and in the browser. `aria-*`, `data-*` and attributes whose values are words (`draggable`, `contenteditable`, `spellcheck`) get `"true"` or `"false"`, because both say something there, and only `null` and `undefined` leave them out: `data-open={isOpen \|\| null}`. | Met (v0.19) |
| SFC-FR-35 | `class` and `style` accept objects (`class={{ active: on }}`, `style={{ fontSize: size }}`), and `class` accepts arrays. A value in a style object cannot add another property. | Met (v0.20.4). Tests: `tests/style-class-values.test.ts` |
| SFC-FR-36 | An expression that is not valid JavaScript, that is empty (`{}`), or that uses a name nothing declares, fails the build with its file, line and column. In handlers, unknown names are allowed: another script on the page can declare them. | Met (v0.19) |
| SFC-FR-37 | Expressions compile to closures. No expression is ever evaluated from a string in the browser. | Met (v0.18), see [decision 0009](../decisions/0009-compiled-closures-instead-of-eval.md) |
| SFC-FR-38 | `{expr}` inside `<pre>`, `<code>`, `<textarea>` and `<title>` interpolates. In the last two everything else is text, tags too, as in a browser. A component, `{children}` or `<slot />` in them fails the build. `is:raw` on an element keeps its children literal, braces included. `{/* comment */}` renders nothing. Braces in a quoted attribute are text, and a declared name in them fails the build with the right way to write it. | Met (v0.19) |

## Events and form bindings

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-40 | `onEvent={handler}` (any case, for example `onClick`, `onclick`, `onKeydown`) attaches a handler for that DOM event. The handler gets the event. `this` in the handler's own code is the element, as in plain HTML. Inside a `<List>` row it also gets the row item, the index and the parent rows. | Met (v0.19) |
| SFC-FR-41 | A handler sees the same propagation as a native listener: `stopPropagation()` works, handlers on ancestors run, `event.currentTarget` is the element with the handler. | Met (v0.19) |
| SFC-FR-42 | `bind:value={signal}` and `bind:checked={signal}` keep a form control and a signal in sync both ways, in rows and Show branches too. `type="number"` and `type="range"` give a number, or `null` when empty. A `<select>` gives a number when the chosen option has one (`<option value={2}>`, v0.20.2). What the visitor typed before the script ran is kept. A value that no option of a `<select>` has yet stays, and is chosen when that option comes (v0.21). A reset of its form brings the state and the field back to what the state was when the field was made (v0.21.1). | Met (v0.19; resets v0.21.1) |
| SFC-FR-43 | `bind:` on something that is not a `let` or a signal, or on a field or property it cannot work with, fails the build and says what to use instead. | Met (v0.19) |
| SFC-FR-44 | An expression in quotes (`onclick="save(&quot;a&quot;)"`, `title="{…}"`) is HTML text: its character references are decoded first. In `{…}` without quotes they are code. An object in quotes, such as `x-data="{ open: false }"` or JSON in `data-options`, is text when the name has a `-` or `:` in it, as other libraries read those. On another attribute it stops the build, and the message says what to write. | Met (v0.20.4), objects unreleased ([#303](https://github.com/iam-mrkeyboard/pulse-js/issues/303)). Tests: `tests/handler-mistakes.test.ts`, `tests/quoted-objects.test.ts` |
| SFC-FR-45 | `on…` with a name that is almost a browser event (`onChnage`, `onDoubleClick`, `on:click`) gives a warning with the right name and its file, line and column. Other names are for events of your own. Custom elements get no warning. | Met (v0.20.4). Tests: `tests/handler-mistakes.test.ts` |
| SFC-FR-72 | What does nothing in a template gives a warning with its file, line and column, and what to write instead: a component that the script does not import, an attribute of another framework (`className`, `v-if`, `@click`), `{{ name }}`, `<>`, `key` on a row's element, a `<List>` without `each`. Custom elements, and the props of a component, are left alone. A page that shows `[object Object]` or a promise gives a warning with its element. | Met (v0.21.1). Tests: `tests/template-mistakes.test.ts` |

## Conditions and lists

```html
<List each={todos} as="todo" key="id">
  <li class={todo.done ? 'done' : ''}>{index + 1}. {todo.text}</li>
</List>

<p if={todos.length === 0}>Nothing to do.</p>
<p else if={left === 0}>All done.</p>
<p else>{left} left</p>
```

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-50 | `<List each={array}>` renders its children once per item. `as="name"` names the item (default `item`), and `index` is available in rows. `index="i"` gives that another name, so that a list in a list can read both. Any other attribute gives a warning. | Met. `index`: unreleased |
| SFC-FR-51 | `key={expr}` identifies rows, and `key="id"` is shorthand for `key={item.id}`. Rows with the same key are reused and moved, never rebuilt. | Met. A row keeps its nodes and state when its item is replaced by a newer version (v0.19, [0017](../decisions/0017-list-updates-in-place.md)) |
| SFC-FR-52 | Without `key`, a row follows its item, and an item replaced in the same place updates the row there. Repeated values are separate rows. `each` accepts an array or any other iterable. | Met (v0.19, [0017](../decisions/0017-list-updates-in-place.md)) |
| SFC-FR-53 | Lists nest, and inner rows can read outer row items by name. | Met (v0.18) |
| SFC-FR-57 | `if={expr}` on an element or component shows it while the expression is truthy. `else if={expr}` and `else` go on the elements right after it, with only spaces or comments between them, and one of them is on the page at a time. What it hides ends ([RX-FR-55](02-reactivity.md)). `else` anywhere else, a condition without braces and `else` with a value fail the build. | Met (v0.21, [0020](../decisions/0020-plain-javascript-state.md)): `conditions.test.ts` |
| SFC-FR-54 | `<Show when={expr}>` renders its children while the expression is truthy. `fallback="text"` or `fallback={expr}` renders otherwise. | Met |
| SFC-FR-55 | What is shown instead can be markup. Elements inside braces fail the build and say how to write it. | Met (v0.21, [#73](https://github.com/iam-mrkeyboard/pulse-js/issues/73)): `else` |
| SFC-FR-56 | `<List>` works where HTML allows only certain children, such as `<tbody>`, `<ul>` and `<select>`. | Met (v0.19, [0016](../decisions/0016-templates-as-dom-code.md)), also in `<svg>`, and with rows of several elements (v0.20) |

## Components and props

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-60 | `<Name attr="text" other={expr} />` renders an imported component. `{expr}` props are live values: a signal passed in stays reactive. A prop is the value itself, so the component reads `value`. Calling it runs a function that is in it, and the build says so when there is none (`called-props.test.ts`). | Met (v0.18) |
| SFC-FR-61 | A component reads props as `props.name`, or as `{name}` when its script declares nothing. A page has no parent, so an unknown name there is an error. | Met (v0.19) |
| SFC-FR-62 | `class` and `style` given to a component are props like any other. The component puts them on an element of its own (`class={props.class}`), and the CSS of the component that gave the class applies there. | Met (v0.20) |
| SFC-FR-73 | A prop that the component never reads gives a warning with its place, and what to do about it. A component that passes `props` on as a whole, or takes the rest of them, can read any. | Met (unreleased), [#192](https://github.com/iam-mrkeyboard/pulse-js/issues/192). Tests: `tests/props-nobody-reads.test.ts` |
| SFC-FR-63 | Children passed between a component's tags render where the component puts `<slot />`, or `{props.children}`. An element with `slot="title"` goes to `<slot name="title">`, together with its `if`, and a `<template slot="title">` gives only what is in it. What is in a `<slot>` shows when nothing is passed for it. Content for a slot that the component does not have gives a warning. | Met. Named slots: unreleased, [#165](https://github.com/iam-mrkeyboard/pulse-js/issues/165). Tests: `tests/named-slots.test.ts` |
| SFC-FR-64 | Props destructured with `const` stay reactive, with defaults, renames, nested patterns and `...rest`. With `let` they are copies. | Met (v0.19, [0018](../decisions/0018-scripts-as-javascript.md)) |
| SFC-FR-65 | A component works inside `<table>`, `<ul>`, `<select>` and other elements with restricted content. A component in a place where a browser would move its elements fails the build. | Met (v0.20, [0019](../decisions/0019-no-wrapper-elements.md)) |
| SFC-FR-68 | A prop without a value is `true`: `<Card featured />` is `<Card featured={true} />`. `featured=""` is an empty string, and `class` without a value adds no class. | Met (v0.20.2), [#163](https://github.com/iam-mrkeyboard/pulse-js/issues/163) |
| SFC-FR-67 | A component is the markup in its template. No element is added around it, and it can have any number of elements at the top, text, or nothing. | Met (v0.20, [0019](../decisions/0019-no-wrapper-elements.md)) |
| SFC-FR-66 | Props are declared once, with types in TypeScript components (`defineProps<Props>()`, proposal). The object form (`const props = { label: { type: String } }`) keeps working until a decision record retires it. | Proposed for 1.0: [#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68) |

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| Counter component with a signal and a button | The display shows 0, then 1 and 2 after two clicks | `tests/counter.test.ts` |
| Template with `{1 + 1}`, `{null}`, `{false}` | Renders `2` and nothing, nothing | `tests/script.test.ts` |
| `{a +}` in a template, an unclosed `{` or tag, a script with a syntax error | Build fails, naming the file, line, column and reason | `tests/script.test.ts` |
| `const base = 5; const [n, setN] = createSignal(base)`, and signals that start from a memo or a function | The server renders the right values, and the page hydrates | `tests/script-order.test.ts` |
| JSON-LD in the markup, with and without setup code | It is in the page unchanged | `tests/sections.test.ts` |
| A script with an effect, `if`, loops and calls at top level | They run in order, and the effect reruns on change | `tests/script.test.ts` |
| Random scripts with plain `let` and `const`, functions, patterns, effects, handlers, and changes in objects, lists, a store file that also changes them later, and a child component | The page always shows what the same plain JavaScript gives, from the server and in the browser | `tests/plain-state-fuzz.test.ts` |
| Random scripts with functions that call each other, promises, timers, `new` and parentheses | The compiled code is valid JavaScript | `tests/compile-fuzz.test.ts` |
| The TypeScript files of this package, with and without semicolons, and each form where a line could join the next one when its type is gone | The same code as from Bun's transpiler, and every line as long as before | `tests/typescript.test.ts` |
| An app with every form of the syntax, and 122 mistakes planted in it one at a time | The app has no errors with the strictest options. Each mistake is reported at its place. | `tests/check.test.ts` |
| `list.push(x)`, `list[0].done = true`, `for (o.a of all)`, `cart.add(x)` from a file, a child that changes a prop | The page follows, the same in a list, a condition, a `const` and another component | `tests/changes-inside.test.ts` |
| `await fetch(url)`, `text.trim()`, `[...list].sort()`, `document.title = x` | Not a change inside an object, so nothing is looked at | `tests/changes-inside.test.ts` |
| `const id = nextId++`, `const get = make()`, `[a, b] = [b, a]`, `old = text++` | As in JavaScript, and the page follows | `tests/plain-state.test.ts` |
| State named `settings`, and locals named like state | Each reads its own value | `tests/script.test.ts`, `tests/scope-fuzz.test.ts` (random code compared with plain JavaScript) |
| `const { label, variant = 'primary' } = props` with a signal passed in | The default shows, and a new value replaces it | `tests/script.test.ts` |
| `<List each={rows} key="id">` reordered | Row DOM nodes are moved, not recreated; `{index}` shows the new position | `tests/list.test.ts`, `tests/list-rows.test.ts` |
| `<Card><p>Hi</p></Card>` with `<slot />` in Card | `<p>Hi</p>` renders inside Card, on the server and after hydration | `direct-code.test.ts` |
| `<pre>{code}</pre>` and `<code is:raw>{x}</code>` | First interpolates; second shows `{x}` literally | `tests/compiler-v017.test.ts` |

## Known gaps

The others are listed in the tables above with their issues.

- `<select value={x}>` does not choose an option that comes after `x` ([#255](https://github.com/iam-mrkeyboard/pulse-js/issues/255)).
- `bind:value` is not told when a form is reset ([#256](https://github.com/iam-mrkeyboard/pulse-js/issues/256)).
- Common mistakes such as `className`, `v-if` or a misspelled component give no message ([#257](https://github.com/iam-mrkeyboard/pulse-js/issues/257)).
