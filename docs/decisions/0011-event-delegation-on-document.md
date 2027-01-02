# 0011 Event delegation on the document

**Status** Accepted in v0.18.0 (2026-10-05). The propagation semantics are to be fixed in v0.19 ([#11](https://github.com/iam-mrkeyboard/pulse-js/issues/11), [#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64), [#65](https://github.com/iam-mrkeyboard/pulse-js/issues/65)).

**Context.** Attaching a listener to every element with a handler costs memory and setup time, especially in long lists. The js-framework-benchmark entry already used one delegated click listener on `<tbody>` (v0.16). Server-rendered rows also need handlers without the runtime visiting each one. Before v0.18, rows used per-row listeners for some event types and missed others (CHANGELOG, v0.18.0 Changed and Fixed).

**Decision.** The runtime adds one listener per event type to `document`, once per document: click, input, change, submit, keydown, keyup, focus and blur by default. A compiled component registers any other type its markup uses (`delegate()`). Non-bubbling events are listened for in the capture phase. When an event arrives, the runtime walks up from the target to the nearest element with `data-on-<type>`, finds the component that owns the closure by its expression tag, and calls it with the event. Inside a List row it also passes the row item, the index and the enclosing rows.

**Since v0.21.1** there is no list of events that do not bubble. The runtime listens twice for each type: on the way down it takes only events that do not bubble, and on the way up all others. The browser says which is which (`event.bubbles`), also for a `CustomEvent`, which comes in both kinds ([#252](https://github.com/iam-mrkeyboard/pulse-js/issues/252)).

**Consequence.**

- No per-element listeners: hydration and row creation attach nothing. Rows added later work automatically.
- In v0.18 the walk stops at the first handler, so ancestors' handlers never run ([#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64)). `event.currentTarget` is `document` ([#65](https://github.com/iam-mrkeyboard/pulse-js/issues/65)). Capture-phase delegation runs non-bubbling handlers on ancestors as well ([#11](https://github.com/iam-mrkeyboard/pulse-js/issues/11)). The fix keeps delegation but emulates native propagation ([RN-FR-21–23](../specs/03-rendering-and-hydration.md#events)). Solid's delegation is the reference.
- Handlers cannot be attached to nodes outside a Sokudo root, and `stopPropagation()` inside a Sokudo handler cannot stop a native listener that runs before `document`.
