# 0019 Nothing is added around a component

**Status** Proposed (2026-12-23). Replaces the host elements of [0016](0016-templates-as-dom-code.md) and the rule of [0017](0017-list-updates-in-place.md) that a row is one node.

**Context.** Every component was rendered in a `<div class="pulse-component-…">`, every List and Show in a `<pulse-list>` or `<pulse-show>`, and children in a `<slot>`. A component could therefore not be a table row, a list item or an option: the browser moved the `<div>` out of the table, and the page broke ([#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81)). The extra elements also came between a grid or flex container and its items, and broke selectors such as `ul > li` and `:first-child`. The runtime needs to find where such a part starts and ends, to hydrate, move and remove it, and it found that through the element.

**Decision.** A component, a row, a List, a Show and passed children add no element.

- **One element stays one element.** A component or row whose template is a single element is that element. This is by far the most common case, and costs nothing.
- **Everything else is a range**: its nodes between the comments `<!--[-->` and `<!--]-->`. HTML allows comments everywhere, also in tables, and CSS does not see them.
- **The compiler decides which.** Generated code differs only in how it takes its nodes. A component that renders only another component gets a range of its own, so both can keep their event handlers on their own first node.
- **A row knows its component's handlers.** An event finds them at the row and does not have to search among its siblings for the component's range.
- **The build looks at the rendered page.** Whether `<Row />` may be in a `<p>` depends on what is in `Row.pulse`. After rendering, the same rules that check a template check the page, and name the element that a browser would move.
- **`class` and `style` on a component stay props.** There is no element of ours to put them on, and a component can have several. It writes `class={props.class}` where it wants them.

Alternatives considered:

- **Keep the wrapper, but choose its tag** (`<tr>` for a component that starts with `<td>`). It fixes only some cases, and the extra element stays.
- **Keep a List's host element where HTML allows it.** Cheaper to walk past, but it is two formats instead of one, and `ul > li` stays broken.
- **Mark the first node instead of adding comments.** Works for elements, not for text, and not for an empty List.

**Consequence.** Measured on a page with 1,000 table rows and 1,000 components, in Chrome 159, against the version before it:

- The HTML is 26% smaller.
- Hydration takes 12% less time, creating rows 15% less, and creating components 13% less.
- A click takes the same time.
- The runtime for this page is 0.2 KB gzip larger.

All 27 pages of the docs site look the same as before, pixel by pixel, at two widths. The random component test covers all of this, in happy-dom and once, with 450 programs, in Chrome.

- CSS and tests that select `.pulse-component-…`, `pulse-list`, `pulse-show` or `slot` stop working.
- `mountPrimitives`, which read those elements in hand-written markup, is removed as announced.
- A row that is not one element has no place for its key. It is hydrated by position.
