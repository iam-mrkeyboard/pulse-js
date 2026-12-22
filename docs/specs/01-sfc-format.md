# Specs 01: The `.pulse` single-file component format

**Status** Describes v0.18.0 plus the planned 1.0 additions. **Updated** 2026-12-18. **Tracks** [#25](https://github.com/iam-mrkeyboard/pulse-js/issues/25).

**User story.** I write a component as HTML. I add a `<script>` for state and a `<style>` for its look. Sokudo turns it into fast DOM code without me learning a second template language.

Requirements are numbered `SFC-FR-n`. The *Status* column says whether v0.18.0 meets each one. A gap links to the issue that tracks it. Rendering behavior is in [specs 03](03-rendering-and-hydration.md), styling in [specs 04](04-styling-and-csp.md).

## File structure

A `.pulse` file has up to three parts, in any order:

```html
<script>
  const [count, setCount] = createSignal(0);
</script>

<button onClick={() => setCount(count() + 1)}>Clicked {count} times</button>

<style>
  button { font-weight: 600; }
</style>
```

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-1 | Setup code is the first inline JavaScript or TypeScript `<script>` that is not inside another element. Component CSS is the first such `<style>`. Everything else is the template, including other scripts and styles, which stay as written. Setup code can also stand before the first tag, without a `<script>`. | Met |
| SFC-FR-2 | Comments before the first markup (`// …`, `/* … */`, `<!-- … -->`) are file headers and never render. HTML comments inside the template never render. | Met (v0.17) |
| SFC-FR-3 | A file under `src/pages/` is a page. Any other `.pulse` file is a component, used by importing it. | Met |
| SFC-FR-4 | Whitespace collapses the way HTML does, keeping one space next to inline content. `<pre>` and `<textarea>` keep it verbatim. | Met (v0.17) |
| SFC-FR-5 | A malformed file (unclosed tag, unterminated `{`) fails the build with the file, line and reason. | Gap: [#47](https://github.com/iam-mrkeyboard/pulse-js/issues/47) |

## Script block

The script runs once per component instance. The template reads its top-level names.

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-10 | `import` statements are kept. Components are imported by default import from a `.pulse` path. | Met |
| SFC-FR-11 | The runtime functions `createSignal`, `createEffect`, `createMemo`, `batch`, `onCleanup`, `untrack`, `createSelector` and `createRoot` are available without an import. Importing them from `sokudo/runtime` also works. | Met |
| SFC-FR-12 | `const [value, setValue] = createSignal(initial)` declares state. The template reads it as `{value}` or `{value()}`. | Met |
| SFC-FR-13 | `const name = createMemo(() => …)` declares derived state that the template can read. | Met |
| SFC-FR-14 | Functions (`function f() {}` and `const f = () => …`) and plain constants are available to the template and to handlers. | Partial: template calls to script functions fail, [#52](https://github.com/iam-mrkeyboard/pulse-js/issues/52) |
| SFC-FR-15 | Every top-level statement runs in source order, including bare calls (`createEffect(…)`, `console.log(…)`, `if` blocks). | Partial: declarations run in order. Other statements are dropped, [#51](https://github.com/iam-mrkeyboard/pulse-js/issues/51) |
| SFC-FR-16 | Any valid name works for state, including names that start with `set` (`settings`). | Gap: [#16](https://github.com/iam-mrkeyboard/pulse-js/issues/16) |
| SFC-FR-17 | A local name that shadows state (a parameter, an inner `const`) is never rewritten as state. | Gap: [#17](https://github.com/iam-mrkeyboard/pulse-js/issues/17) |
| SFC-FR-18 | The script is parsed as JavaScript, with a real parser, so any valid syntax works. | Gap: regex-based extraction, [#80](https://github.com/iam-mrkeyboard/pulse-js/issues/80) (root cause of FR-14 to FR-17) |
| SFC-FR-19 | `<script lang="ts">` accepts TypeScript, and `sokudo check` reports type errors with file and line, including in templates. | Planned for 1.0: [#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68) |
| SFC-FR-20 | `<script server>` runs only at build time, never ships to the browser, and can export `load()` and `paths()` for data and dynamic routes. | Proposed for 1.0: [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71), [#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44). Design sketch in the developer-flow mockups. |

**The `state` object (legacy).** The parser also accepts `const state = { … }` and `state.name = value`. Each property becomes a signal with a getter and setter. The docs site's `list.pulse` page uses it. It is not in any guide, and the package README describes it incompletely ([#53](https://github.com/iam-mrkeyboard/pulse-js/issues/53)). Whether to keep it, document it or remove it is an open question in the [roadmap](../roadmap.md#open-questions).

## Template expressions

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-30 | `{expr}` in text renders the value of any JavaScript expression and stays live when the signals it reads change. | Met |
| SFC-FR-31 | `attr={expr}` sets an attribute from an expression and keeps it live. `class={…}` can be combined with a static class. | Met |
| SFC-FR-32 | `null`, `undefined` and `false` in text render nothing. | Met (unreleased, [0016](../decisions/0016-templates-as-dom-code.md)). As a constant, `{false}` is still literal text, [#37](https://github.com/iam-mrkeyboard/pulse-js/issues/37) |
| SFC-FR-33 | Constant expressions (`{1 + 1}`, `{'hi'}`) render their value. | Gap: emitted as literal text, [#37](https://github.com/iam-mrkeyboard/pulse-js/issues/37) |
| SFC-FR-34 | A boolean attribute (`disabled={x}`, `checked={x}`) is present when truthy and absent when false, `null` or `undefined`, both in server output and in the browser. | Partly met: `checked` and `disabled` (unreleased, [0016](../decisions/0016-templates-as-dom-code.md)). Others still get `"false"` or `"undefined"`, [#14](https://github.com/iam-mrkeyboard/pulse-js/issues/14) |
| SFC-FR-35 | `class` and `style` accept objects (`class={{ active: on }}`). | Gap: [#70](https://github.com/iam-mrkeyboard/pulse-js/issues/70) |
| SFC-FR-36 | An expression that is not valid JavaScript fails the build with `Sokudo Error: cannot compile template expression {…}`. | Met (v0.18) |
| SFC-FR-37 | Expressions compile to closures. No expression is ever evaluated from a string in the browser. | Met (v0.18), see [decision 0009](../decisions/0009-compiled-closures-instead-of-eval.md) |
| SFC-FR-38 | `{expr}` inside `<pre>`, `<code>`, `<textarea>` and `<title>` interpolates. `is:raw` on an element keeps its children literal, braces included. | Met (v0.17) |

## Events and form bindings

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-40 | `onEvent={handler}` (any case, for example `onClick`, `onclick`, `onKeydown`) attaches a handler for that DOM event. The handler gets the event. Inside a `<List>` row it also gets the row item, the index and the parent rows. | Met |
| SFC-FR-41 | A handler sees the same propagation as a native listener: `stopPropagation()` works, handlers on ancestors run, `event.currentTarget` is the element with the handler. | Gap: [#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64), [#65](https://github.com/iam-mrkeyboard/pulse-js/issues/65), [#11](https://github.com/iam-mrkeyboard/pulse-js/issues/11) |
| SFC-FR-42 | `bind:value={signal}` and `bind:checked={signal}` keep a form control and a signal in sync both ways, in rows and Show branches too. | Met for text values. Gap: numbers, [#66](https://github.com/iam-mrkeyboard/pulse-js/issues/66). Server output, [#39](https://github.com/iam-mrkeyboard/pulse-js/issues/39) |
| SFC-FR-43 | `bind:` on something that is not a signal, or on an unsupported property, fails the build instead of being ignored. | Gap: silently ignored, [#92](https://github.com/iam-mrkeyboard/pulse-js/issues/92) |

## Primitives: `<List>` and `<Show>`

```html
<List each={todos} as="todo" key="id">
  <li class={todo.done ? 'done' : ''}>{index + 1}. {todo.text}</li>
</List>

<Show when={todos().length === 0} fallback="Loading…">
  <p>Nothing to do.</p>
</Show>
```

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-50 | `<List each={array}>` renders its children once per item. `as="name"` names the item (default `item`), and `index` is available in rows. | Met |
| SFC-FR-51 | `key={expr}` identifies rows, and `key="id"` is shorthand for `key={item.id}`. Rows with the same key are reused and moved, never rebuilt. | Met. A row keeps its nodes and state when its item is replaced by a newer version (unreleased, [0017](../decisions/0017-list-updates-in-place.md)) |
| SFC-FR-52 | Without `key`, a row follows its item, and an item replaced in the same place updates the row there. Repeated values are separate rows. `each` accepts an array or any other iterable. | Met (unreleased, [0017](../decisions/0017-list-updates-in-place.md)) |
| SFC-FR-53 | Lists nest, and inner rows can read outer row items by name. | Met (v0.18) |
| SFC-FR-54 | `<Show when={expr}>` renders its children while the expression is truthy. `fallback="text"` or `fallback={expr}` renders otherwise. | Met |
| SFC-FR-55 | A fallback can be markup (`<Show>…<Fallback>…</Fallback></Show>` or similar). | Gap: [#73](https://github.com/iam-mrkeyboard/pulse-js/issues/73) |
| SFC-FR-56 | `<List>` works where HTML allows only certain children, such as `<tbody>`, `<ul>` and `<select>`. | Met (unreleased, [0016](../decisions/0016-templates-as-dom-code.md)), also in `<svg>`. A `<Show>` or `<List>` that is a row's only content fails the build in a table or select |

## Components and props

| ID | Requirement | Status |
| --- | --- | --- |
| SFC-FR-60 | `<Name attr="text" other={expr} />` renders an imported component. `{expr}` props are live values: a signal passed in stays reactive. | Met (v0.18) |
| SFC-FR-61 | A component reads props as `props.name`, or as `{name}` in a component without a script. | Met |
| SFC-FR-62 | `class` and `style` given to a component apply to its root element. | Gap: `style` dropped, [#12](https://github.com/iam-mrkeyboard/pulse-js/issues/12) |
| SFC-FR-63 | Children passed between a component's tags render where the component puts `<slot />`. Named slots are supported. | Partly met: one `<slot />`, or `{props.children}`, works (unreleased, [0016](../decisions/0016-templates-as-dom-code.md)). Named slots are missing |
| SFC-FR-64 | Destructured props (`const { title } = props`) stay reactive. | Gap: [#69](https://github.com/iam-mrkeyboard/pulse-js/issues/69) |
| SFC-FR-65 | A component works inside `<table>`, `<ul>`, `<select>` and other elements with restricted content. | Gap: [#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81) |
| SFC-FR-66 | Props are declared once, with types in TypeScript components (`defineProps<Props>()`, proposal). The object form (`const props = { label: { type: String } }`) keeps working until a decision record retires it. | Proposed for 1.0: [#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68) |

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| Counter component with a signal and a button | The display shows 0, then 1 and 2 after two clicks | `tests/counter.test.ts` |
| Template with `{1 + 1}`, `{null}`, `{false}` | Renders `2` and nothing, nothing | `null`: `direct-code.test.ts`. The others: none yet ([#37](https://github.com/iam-mrkeyboard/pulse-js/issues/37)) |
| `{a +}` in a template | Build fails, naming the file and expression | `tests/no-eval.test.ts` |
| `const base = 5; const [n, setN] = createSignal(base)`, and signals that start from a memo or a function | The server renders the right values, and the page hydrates | `tests/script-order.test.ts` |
| JSON-LD in the markup, with and without setup code | It is in the page unchanged | `tests/sections.test.ts` |
| A script with `createEffect(() => …)` at top level | The effect runs on mount and reruns on change | None yet ([#51](https://github.com/iam-mrkeyboard/pulse-js/issues/51)) |
| State named `settings` | Template renders the value, not the function source | None yet ([#16](https://github.com/iam-mrkeyboard/pulse-js/issues/16)) |
| `<List each={rows} key="id">` reordered | Row DOM nodes are moved, not recreated; `{index}` shows the new position | `tests/list.test.ts` (move); index: none yet ([#33](https://github.com/iam-mrkeyboard/pulse-js/issues/33)) |
| `<Card><p>Hi</p></Card>` with `<slot />` in Card | `<p>Hi</p>` renders inside Card, on the server and after hydration | `direct-code.test.ts` |
| `<pre>{code}</pre>` and `<code is:raw>{x}</code>` | First interpolates; second shows `{x}` literally | `tests/compiler-v017.test.ts` |

## Known gaps

All gaps are listed in the tables above with their issues. The root cause of most script gaps is [#80](https://github.com/iam-mrkeyboard/pulse-js/issues/80): replacing the regex extraction with an AST-based script compiler fixes [#16](https://github.com/iam-mrkeyboard/pulse-js/issues/16), [#17](https://github.com/iam-mrkeyboard/pulse-js/issues/17), [#51](https://github.com/iam-mrkeyboard/pulse-js/issues/51) and [#52](https://github.com/iam-mrkeyboard/pulse-js/issues/52) together. The [roadmap](../roadmap.md) places it first in v0.19.
