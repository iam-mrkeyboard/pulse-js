# Specs 03: Rendering, events and hydration

**Status** Describes v0.18.0 (`packages/sokudo/src/runtime/`, `server/ssr.ts`, `bundler/index.ts`). **Updated** 2026-12-18.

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
| RN-FR-3 | An attribute binding removes the attribute for `false`, `null` and `undefined`, sets it empty for `true`, and sets DOM properties (`value`, `checked`, `selected`) as properties. | Partly met: `value`, `checked` and `disabled` (unreleased, [0016](../decisions/0016-templates-as-dom-code.md)). Gap for other attributes: [#14](https://github.com/iam-mrkeyboard/pulse-js/issues/14) |
| RN-FR-4 | A `style` binding writes through `style.cssText`, so it needs no `'unsafe-inline'`. | Met (v0.18) |
| RN-FR-5 | Bound URL attributes (`href`, `src`, `action`, `formaction`) never carry a `javascript:` URL, on the server or in the browser. | Gap: written as-is, [#94](https://github.com/iam-mrkeyboard/pulse-js/issues/94) |

## Lists and conditionals

| ID | Requirement | Status |
| --- | --- | --- |
| RN-FR-10 | A keyed `<List>` reconciles with prefix and suffix skipping, reuses rows by key, and moves only the rows outside the longest increasing subsequence. | Met (v0.16) |
| RN-FR-11 | A row whose key is unchanged but whose item object was replaced is re-rendered, so immutable updates show. | Met (v0.16) |
| RN-FR-12 | `index` inside a row is live and updates when the row moves. | Gap: [#33](https://github.com/iam-mrkeyboard/pulse-js/issues/33) |
| RN-FR-13 | Duplicate keys warn in development only. Production code contains no development checks. | Gap: the check ships to production, [#36](https://github.com/iam-mrkeyboard/pulse-js/issues/36) |
| RN-FR-14 | `<Show>` re-renders only when the condition changes between truthy and falsy, not when it changes from one truthy value to another. | Met (unreleased, [0016](../decisions/0016-templates-as-dom-code.md)) |
| RN-FR-15 | List and Show host elements (`pulse-list`, `pulse-show`) do not affect layout (`display: contents`). They are renamed to Sokudo names with one release of compatibility. | Met. Rename planned, [#83](https://github.com/iam-mrkeyboard/pulse-js/issues/83) |
| RN-FR-16 | Lists, Shows and components work inside elements with restricted content models (`<table>`, `<tbody>`, `<ul>`, `<select>`, `<svg>`), on the server and after hydration. | Met for Lists (unreleased, [0016](../decisions/0016-templates-as-dom-code.md)). Gap for components: [#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81) |

## Events

Handlers are not attached per element. The runtime listens once per event type on `document` and finds the handler from the event target ([decision 0011](../decisions/0011-event-delegation-on-document.md)). The default types are click, input, change, submit, keydown, keyup, focus and blur. A compiled component registers any other type its markup uses.

| ID | Requirement | Status |
| --- | --- | --- |
| RN-FR-20 | Every `on*` handler in the markup runs for its event, including types outside the default set. | Met (v0.18) |
| RN-FR-21 | A bubbling event runs the handlers on the target and on each ancestor, innermost first, until one calls `stopPropagation()`. | Gap: only the innermost handler runs, [#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64) |
| RN-FR-22 | `event.currentTarget` is the element that declared the handler. | Gap: [#65](https://github.com/iam-mrkeyboard/pulse-js/issues/65) |
| RN-FR-23 | A non-bubbling event (`focus`, `blur`, `mouseenter`, …) runs only the handler on the element it happened to. | Gap: ancestors' handlers run too, [#11](https://github.com/iam-mrkeyboard/pulse-js/issues/11) |
| RN-FR-24 | A handler inside a List row receives the row item, the index and the enclosing rows, for rows rendered on the server and rows added later. | Met (v0.18) |

## Server rendering

| ID | Requirement | Status |
| --- | --- | --- |
| RN-FR-30 | Every page is rendered to HTML at build time. Interpolated values are escaped. | Met |
| RN-FR-31 | Server rendering does not pretend to be a browser. `typeof window === 'undefined'` is true, and no simulated user agent, viewport size or `localStorage` leaks into the HTML. | Gap: [#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75) |
| RN-FR-32 | Server output for `bind:value`, `checked={false}` and boolean attributes matches what the browser would render. | `checked={false}` is met (unreleased, [0016](../decisions/0016-templates-as-dom-code.md)). Gap: [#39](https://github.com/iam-mrkeyboard/pulse-js/issues/39), and other boolean attributes, [#14](https://github.com/iam-mrkeyboard/pulse-js/issues/14) |
| RN-FR-33 | A render error fails the build with the page and the error ([XCUT-6](00-overview.md#requirements-for-every-feature)). | Gap: [#54](https://github.com/iam-mrkeyboard/pulse-js/issues/54) |
| RN-FR-34 | Pages can set their `<head>` (title, meta, canonical, JSON-LD). | Planned for 1.0: [#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41), [#67](https://github.com/iam-mrkeyboard/pulse-js/issues/67) |

## Hydration

| ID | Requirement | Status |
| --- | --- | --- |
| RN-FR-40 | Hydration adopts the server DOM. It never replaces a node that the server rendered correctly. | Met (v0.16) |
| RN-FR-41 | A text binding whose server value was empty still updates after hydration. | Met (v0.18) |
| RN-FR-42 | A mismatch between server DOM and the component is recovered from by re-rendering only the mismatched part, warned about in development, and never crashes the page. | Gap: any mismatch crashes or re-renders the whole page, [#88](https://github.com/iam-mrkeyboard/pulse-js/issues/88) |
| RN-FR-43 | Hydration keeps what the user did before it finished: typed input values, focus, scroll position. | Not verified; needs a test |

## Page-level hydration and islands

**Today** an interactive page hydrates as a whole: one entry per page, one `hydrate()` call on `#app`. The README's claim of an islands architecture is wrong ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)).

**For 1.0** ([product overview](00-overview.md#10-scope)):

| ID | Requirement | Status |
| --- | --- | --- |
| RN-FR-50 | Only interactive components hydrate. Static parts of an interactive page are never walked by the runtime. | Planned for 1.0: [#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77) |
| RN-FR-51 | An island can wait to hydrate until the browser is idle or the island is visible. | Planned for 1.0. Design questions are on the developer-flow mockups. |
| RN-FR-52 | The page loads only the code of the islands on it, and each island's code is shared between pages. | Planned for 1.0 |

An older islands loader (`hydrateAll`, the `data-island` attribute, `/islands/*.js`) is still in `runtime/hydration.ts`, but nothing generates `data-island`. The islands work replaces it.

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| All 30 docs pages built, then loaded in a browser | Every page hydrates with 0 errors and 0 CSP violations | Manual today (run for the [December audit](../reviews/2026-12-audit.md)); to automate ([#28](https://github.com/iam-mrkeyboard/pulse-js/issues/28)) |
| Keyed List, two rows swap places | Both row nodes are reused, not recreated | `tests/list.test.ts` |
| Hydrate a page whose List has a different number of rows than the data | The page stays interactive, with a dev warning | None yet ([#88](https://github.com/iam-mrkeyboard/pulse-js/issues/88)) |
| `onClick` on a `<li>` and on its `<ul>` | Clicking the `li` runs both, `li` first; `stopPropagation()` in the first stops the second | None yet ([#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64)) |
| `onFocus` on a form and on an input in it | Focusing the input runs only the input's handler | None yet ([#11](https://github.com/iam-mrkeyboard/pulse-js/issues/11)) |
| `<a href={url}>` with `url = "javascript:alert(1)"` | The rendered link does not run script | None yet ([#94](https://github.com/iam-mrkeyboard/pulse-js/issues/94)) |
| Server-rendered text binding with value `''`, then updated | The new text appears | `tests/hydration-bindings.test.ts` |

## Known gaps

All listed above. The event gaps ([#11](https://github.com/iam-mrkeyboard/pulse-js/issues/11), [#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64), [#65](https://github.com/iam-mrkeyboard/pulse-js/issues/65)) are one change to the delegation loop: walk all ancestors, set `currentTarget`, honor `stopPropagation`, and dispatch non-bubbling events only to their target. The [roadmap](../roadmap.md) puts it in v0.19, together with the hydration crash ([#88](https://github.com/iam-mrkeyboard/pulse-js/issues/88)).
