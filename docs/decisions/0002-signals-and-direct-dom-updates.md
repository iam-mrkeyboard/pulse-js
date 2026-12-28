# 0002 Signals and direct DOM updates, no virtual DOM

**Status** Accepted since v0.6.0 (2025-01-15). Confirmed by measurement in v0.16.0 (2026-09-24). From v0.21, people write plain variables and not signals ([0020](0020-plain-javascript-state.md)).

**Context.** A UI framework either re-renders a component and diffs the result (a virtual DOM, as in React and Preact without signals) or tracks which values each DOM node depends on and updates only those nodes (fine-grained reactivity, as in Solid and Svelte 5). Fine-grained updates do the least work per change and need no diffing code in the runtime, which matters for Sokudo's speed and size targets ([product overview](../specs/00-overview.md#where-sokudo-must-lead)).

The v0.16 micro benchmarks compared one effect per binding writing `textContent` directly against a microtask-batched scheduler. Batching was slower: 0.8 ms against 0.1 ms for a partial update of 10,000 rows. Set bookkeeping and the microtask added cost without saving any DOM writes ([micro results](../../benchmarks/micro/RESULTS.md)).

**Decision.** State lives in signals (`createSignal`, `createMemo`). Every binding in a compiled template is its own effect that writes one DOM node directly. There is no virtual DOM and no diffing. Effects run synchronously, and `batch()` is the explicit way to group writes.

**Consequence.**

- Updates cost one write per changed binding. A component function runs once, not on every change.
- Correctness depends on the reactive core: ownership, glitch-free ordering and error isolation ([specs 02](../specs/02-reactivity.md)). v0.18 had gaps in all three ([#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29), [#30](https://github.com/iam-mrkeyboard/pulse-js/issues/30), [#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31)). [0015](0015-reactive-core.md) closes them and keeps direct writes on the hot path.
- React components cannot be used in Sokudo (a non-goal in the [product overview](../specs/00-overview.md#not-goals)).
