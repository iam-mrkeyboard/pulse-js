# Compiler–runtime contract

**Updated** 2026-12-18 for v0.18.0. **Source** `server/template-transformer.ts`, `server/component-compiler.ts`, `runtime/dom.ts`, `runtime/ssr-markers.ts`.

## Why it matters

The compiler and the runtime meet in the markup: attributes and host elements in the HTML, and the expression table a compiled component builds. Server-rendered HTML carries the same markup, so hydration depends on it too. If the compiler emits something the runtime reads differently, hydration fails or handlers run the wrong code, and no type checker catches it. This document is the single description of that interface. Changing it needs a [decision record](../decisions/README.md) and follows the [versioning policy](../decisions/0013-versioning-before-1-0.md).

## The expression table

Every compiled component instance builds one table of closures:

```js
const __px = { t: 'k3x9a1', x: [
  () => count(),
  (e) => setCount(count() + 1),
  (todo, index, $p) => todo.done ? 'done' : '',
] };
container.__px = __px;
```

| Field | Meaning |
| --- | --- |
| `t` | The component's expression tag: the hash part of its scope id `data-v-<hash>` |
| `x` | The closures, in the order the compiler met them |

A reference in markup is `"<tag>:<index>"`, for example `data-on-click="k3x9a1:1"`. The runtime resolves it by walking up from the element to the nearest ancestor whose `__px.t` equals the tag, so a reference always runs in the component that wrote it. This holds even when the markup was passed into a child component.

Closure signatures:

| Kind | Top level | Inside a List row |
| --- | --- | --- |
| Value (binding, `each`, `when`, `key`, props) | `()` | `(item, index, $p)` |
| Handler (`on*`, `bind:` events) | `(e)` | `(e, item, index, $p)` |

`$p` is the array of enclosing rows' items, outermost first. A handler that returns a function has that function called with the event, so `onClick={handler}` and `onClick={() => handler()}` both work.

## Attributes

| Attribute | On | Value |
| --- | --- | --- |
| `data-on-<event>` | Any element with a handler | `"<tag>:<index>"`, or a bare name for hand-written roots that set `__pulseHandlers` (legacy) |
| `each` | `pulse-list` | `"<tag>:<index>"`, the array |
| `key` | `pulse-list` | `"<index>"`, the key closure |
| `when` | `pulse-show` | `"<tag>:<index>"`, the condition |
| `fallback` | `pulse-show` | `"<tag>:<index>"`, the fallback text |
| `data-bindings` | `pulse-list`, `pulse-show` | JSON array of row or branch bindings (below), HTML-escaped |
| `data-template-id` | `pulse-list` | Name of the row template the component registered |
| `data-pulse-component` | Component placeholder `<div>` | Component name, resolved against the parent's imports |
| `data-pulse-props` | Component placeholder | `"<tag>:<index>"`, a closure returning the props object (getters keep signals live) |

A row or branch binding in `data-bindings`:

```json
{ "type": "text" | "attribute", "path": [0, 2, 1], "name": "class", "x": 4 }
```

`path` is the list of child indexes from the row or branch root to the node. `x` is the index of the value closure in the table. Bindings outside rows and branches are not in the markup: the compiled module walks to them itself with `nodeAt` and `textAt`.

## Elements

| Element | Purpose |
| --- | --- |
| `<div class="data-v-<hash> pulse-component-<name>">` | The root of every component instance. Carries the scope class and `__px`. |
| `<pulse-list>` | Host of a List. Rows are its children. Has `display: contents`. |
| `<pulse-show>` | Host of a Show. Contains `<template data-pulse-template>` with the branch, then the rendered branch. Has `display: contents`. |
| `<div data-pulse-component>` | Placeholder a parent leaves for a child component. Children passed to the component are in a `<template data-pulse-template>` inside it. |
| `<!---->` | Separator between adjacent text and `{expr}` interpolations, so each stays its own text node |

`display: contents` comes from the base rule in each page stylesheet in production (`pulse-list,pulse-show,[data-pulse-component]{display:contents}`). In development it is an inline `style`.

These names are renamed to Sokudo names with one release of compatibility ([0012](../decisions/0012-rename-to-sokudo.md), [#83](https://github.com/iam-mrkeyboard/pulse-js/issues/83)). The wrapper `<div>` around every component is what breaks components inside `<table>` and `<ul>` ([#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81)).

## SSR markers

Added by the server render and read by hydration ([0006](../decisions/0006-adopt-and-bind-hydration.md)):

| Marker | On | Meaning |
| --- | --- | --- |
| `data-p-h="1"` | Component root | Rendered on the server; adopt it |
| `data-p-c="<Name>"` | Child component root | Which imported component hydrates here |
| `data-p-pr` | Child component root | Reference to its props closure |
| `data-p-list` | `pulse-list` | Adopt the rows inside |
| `data-p-key="<key>"` | List row root | The row's key |
| `data-p-show` | `pulse-show` | Adopt the rendered branch |
| `pd-<hash>` class | Any element | A style the server rendered for a `style` binding. The binding removes the class when it first runs. |
| `ps-<hash>` class | Any element | A static `style="…"` compiled to a class ([0010](../decisions/0010-strict-style-csp.md)) |

## Properties set on DOM nodes

| Property | On | Meaning |
| --- | --- | --- |
| `__px` | Component root | The expression table |
| `__pctx` | List row root | `{ t, v, i, p }`: tag, item, index, enclosing rows. Used to give delegated events their row. |
| `__pulseHandlers` | Hand-written root | Named handlers (legacy, for markup not produced by the compiler) |
| `document.__pulseEvents` | `document` | Event types already delegated |

## Versioning the contract

- Any change to a name, shape or signature in this document is a breaking change under [0013](../decisions/0013-versioning-before-1-0.md). It is listed in the CHANGELOG with a migration note.
- When a name changes, the runtime accepts both the old and new names for one minor release.
- The compiled output and the runtime always come from the same `sokudo` version, because the build bundles both. Pages built by one version are never hydrated by another.
- A conformance test should compile fixtures and assert this markup exactly, so an accidental change fails CI ([#25](https://github.com/iam-mrkeyboard/pulse-js/issues/25)).
