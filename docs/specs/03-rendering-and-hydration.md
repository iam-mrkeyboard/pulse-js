# Specs 03: Rendering, events and hydration

**Status** Describes the code on `master` (`packages/sokudo/src/runtime/`, `server/ssr.ts`, `bundler/index.ts`). **Updated** 2026-12-30.

**User story.** My page arrives as complete HTML, so it shows instantly and search engines read it. Then it becomes interactive without flashing, rebuilding or losing what the user already typed.

Requirements are numbered `RN-FR-n`. The code the compiler prints and the markers in the page are specified in the [compiler–runtime contract](../architecture/compiler-runtime-contract.md).

## How a page renders today

1. **Build time.** `sokudo build` imports each page's compiled component inside a simulated DOM (happy-dom) and serializes the result into `<div id="app">`. Rows and rendered Show branches carry `data-p-*` markers ([decision 0006](../decisions/0006-adopt-and-bind-hydration.md)).
2. **Static page.** No component on the page has signals, effects, handlers or `bind:`. The page ships no JS ([decision 0007](../decisions/0007-zero-js-static-pages-page-level-hydration.md)).
3. **Interactive page.** One entry script per page runs `hydrate(Page, document.getElementById('app'))`. The page component walks the server's DOM and attaches its bindings, Lists, Shows and child components to the nodes it finds, with the same code that renders in the browser ([decision 0016](../decisions/0016-templates-as-dom-code.md)).
4. **Updates.** Each binding is an effect that writes one DOM node: `textContent`, an attribute, a property, or `style.cssText`. Nothing is diffed.

## Client rendering

| ID | Requirement | Status |
| --- | --- | --- |
| RN-FR-1 | A component builds its DOM by cloning a template parsed once per component, then finds bound nodes by child path. | Met ([decision 0004](../decisions/0004-template-cloning-with-path-walk.md)) |
| RN-FR-2 | A text binding writes the node's text, never HTML. | Met |
| RN-FR-3 | An attribute binding removes the attribute for `false`, `null` and `undefined`, sets it empty for `true`, and sets the state of form fields and media (`value`, `checked`, `selected`, `muted`) as properties. | Met (v0.19) |
| RN-FR-4 | A `style` binding writes through `style.cssText`, so it needs no `'unsafe-inline'`. | Met (v0.18) |
| RN-FR-5 | Bound URL attributes (`href`, `src`, `action`, `formaction`, `data`) never carry a `javascript:` URL, on the server or in the browser. Such a URL becomes `about:blank#blocked`. One written directly in the markup stays. | Met (v0.19) |

## Lists and conditionals

| ID | Requirement | Status |
| --- | --- | --- |
| RN-FR-10 | A keyed `<List>` reconciles with prefix and suffix skipping, reuses rows by key, and moves only the rows outside the longest increasing subsequence. | Met (v0.16) |
| RN-FR-11 | A row whose key is unchanged but whose item was replaced is updated in place: only values that differ are written, and typed text, focus and component state stay. | Met, in place (v0.19, [0017](../decisions/0017-list-updates-in-place.md)) |
| RN-FR-12 | `index` inside a row is live and updates when the row moves. | Met (v0.19, [0017](../decisions/0017-list-updates-in-place.md)) |
| RN-FR-17 | Filling an empty list, also by replacing all its rows, keeps focus, scroll position, animations and open dialogs and popovers around it. | Met: `list-filling.test.ts` |
| RN-FR-13 | Duplicate keys warn in development only. Production code contains no development checks. | Met (v0.19, [0017](../decisions/0017-list-updates-in-place.md)) |
| RN-FR-14 | `if` and `<Show>` re-render only when the condition changes between truthy and falsy, not when it changes from one truthy value to another. | Met (v0.19, [0016](../decisions/0016-templates-as-dom-code.md)) |
| RN-FR-15 | Lists, Shows and components add no elements to the page. Comments mark where they start and end. | Met (v0.20, [0019](../decisions/0019-no-wrapper-elements.md)) |
| RN-FR-16 | Lists, Shows and components work inside elements with restricted content models (`<table>`, `<tbody>`, `<ul>`, `<select>`, `<svg>`), on the server and after hydration. | Met (v0.20, [0019](../decisions/0019-no-wrapper-elements.md)) |

## Events

Handlers are not attached per element. The runtime listens once per event type on `document` and finds the handler from the event target ([decision 0011](../decisions/0011-event-delegation-on-document.md)). A compiled component registers the types that its markup uses. An event that does not bubble passes the document only on its way down to its element, so the runtime handles it there. All others are handled on their way up.

| ID | Requirement | Status |
| --- | --- | --- |
| RN-FR-20 | Every `on*` handler in the markup runs for its event, also for one that does not bubble, and for an event of its own. | Met (v0.21.1). Tests: `tests/events.test.ts` compares 40 random pages with listeners of the browser |
| RN-FR-21 | A bubbling event runs the handlers on the target and on each ancestor, innermost first, until one calls `stopPropagation()`. | Met (v0.19) |
| RN-FR-22 | `event.currentTarget` is the element that declared the handler. | Met (v0.19) |
| RN-FR-23 | A non-bubbling event (`focus`, `blur`, `mouseenter`, …) runs only the handler on the element it happened to. | Met (v0.19) |
| RN-FR-24 | A handler inside a List row receives the row item, the index and the enclosing rows, for rows rendered on the server and rows added later. | Met (v0.18) |
| RN-FR-25 | A handler in children passed to a component runs in the copy of the component that wrote it, also when that component passes them to itself. | Met (v0.20.4) |
| RN-FR-26 | A handler that throws does not stop the other handlers of the event. In a browser the error is an uncaught one, with its stack. Elsewhere it is logged, and a development build names the handler and its element. | Met (v0.20.4) |

## Server rendering

| ID | Requirement | Status |
| --- | --- | --- |
| RN-FR-30 | Every page is rendered to HTML at build time. Interpolated values are escaped. | Met |
| RN-FR-31 | Server rendering does not pretend to be a browser. `typeof window === 'undefined'` is true, and no simulated user agent, viewport size or `localStorage` leaks into the HTML. | Gap: [#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75) |
| RN-FR-32 | Server output for `bind:value`, `checked={false}` and boolean attributes matches what the browser would render. | Met (v0.19) |
| RN-FR-33 | A render error fails the build with the page and the error ([XCUT-6](00-overview.md#requirements-for-every-feature)). | Met (v0.19) |
| RN-FR-34 | Pages can set their `<head>` (title, meta, canonical, JSON-LD). | Planned for 1.0: [#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41). JSON-LD works in the page body. |
| RN-FR-35 | The script runs on the server like in the browser, effects included. While a page renders, timers do not start, `fetch` never answers, and connections (`WebSocket`, `EventSource`, `XMLHttpRequest`, `BroadcastChannel`, `Worker`) never open. `confirm()` is `false` and `prompt()` is `null`. So none of them can hold up or change the HTML. | Met (v0.19, [0018](../decisions/0018-scripts-as-javascript.md); connections and questions v0.21.1). Tests: `tests/opens-nothing.test.ts` |
| RN-FR-36 | The HTML of a page without a script has no markers: no `data-p-key`, and no comments around what a List, an `if` or a slot shows. Nothing would read them. | Met (unreleased), [#157](https://github.com/iam-mrkeyboard/pulse-js/issues/157). Tests: `static-html.test.ts` |

## Hydration

| ID | Requirement | Status |
| --- | --- | --- |
| RN-FR-40 | Hydration adopts the server DOM. It never replaces a node that the server rendered correctly. | Met (v0.16) |
| RN-FR-41 | A text binding whose server value was empty still updates after hydration. | Met (v0.18) |
| RN-FR-42 | A mismatch between server DOM and the component is recovered from by re-rendering only the mismatched part, warned about in development, and never crashes the page. | Met (v0.20) for the smallest part that knows about it: a List row, a Show, or a component, which is rendered again on its own. A component that fails in the browser too leaves the server's HTML on the page. |
| RN-FR-43 | Hydration keeps what the user did before it finished: typed input values, focus, scroll position. | Not verified; needs a test |

## Page-level hydration and islands

**Today** an interactive page hydrates as a whole: one entry per page, one `hydrate()` call on `#app`. The README's claim of an islands architecture is wrong ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)).

**For 1.0** ([product overview](00-overview.md#10-scope)):

| ID | Requirement | Status |
| --- | --- | --- |
| RN-FR-50 | Only interactive components hydrate. Static parts of an interactive page are never walked by the runtime. | Planned for 1.0: [#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77) |
| RN-FR-51 | An island can wait to hydrate until the browser is idle or the island is visible. | Planned for 1.0. Design questions are on the developer-flow mockups. |
| RN-FR-52 | The page loads only the code of the islands on it, and each island's code is shared between pages. | Planned for 1.0 |

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| Every page of the docs site, built, then loaded in a browser | Every page hydrates with 0 errors and 0 CSP violations | `bun run check:pages`, in CI |
| Keyed List, two rows swap places | Both row nodes are reused, not recreated | `tests/list.test.ts` |
| Hydrate a page whose List has a different number of rows than the data | The page stays interactive, with a dev warning | `tests/hydration.test.ts` |
| `onClick` on a `<li>` and on its `<ul>` | Clicking the `li` runs both, `li` first; `stopPropagation()` in the first stops the second | `tests/forms-events.test.ts` |
| `onFocus` on a form and on an input in it | Focusing the input runs only the input's handler | `tests/forms-events.test.ts` |
| A component renders itself and passes itself `<button onClick={…}>` | Clicking a button changes the copy that wrote it, and no other | `tests/passed-handlers.test.ts` |
| `<a href={url}>` with `url = "javascript:alert(1)"` | The rendered link does not run script | `tests/forms-events.test.ts` |
| Server-rendered text binding with value `''`, then updated | The new text appears | `tests/hydration-bindings.test.ts` |

## Known gaps

- A page that opens a `BroadcastChannel` keeps `sokudo build` from ending ([#254](https://github.com/iam-mrkeyboard/pulse-js/issues/254)).

The others are listed above.
