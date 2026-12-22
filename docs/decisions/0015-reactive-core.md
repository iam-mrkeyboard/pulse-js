# 0015 Reactive core: mark, then compute, with owners

**Status** Proposed (2026-12-22). Implements the correctness that [0002](0002-signals-and-direct-dom-updates.md) asked for.

**Context.** The v0.18 core kept a `Set` per signal and per effect, and ran each subscriber as soon as a signal changed. That caused three bugs: effects inside effects were never disposed ([#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29)), one throwing effect stopped the rest ([#30](https://github.com/iam-mrkeyboard/pulse-js/issues/30)), and an effect could run once per path to a signal ([#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31)). A [prototype](../research/performance-experiments.md#2-new-reactive-core) showed that one design fixes all three and is faster.

**Decision.** Rewrite `runtime/core.ts` behind the same functions, using the approach of alien-signals and Solid:

- **Mark, then compute.** A write marks what depends on it, then runs the affected effects. Each effect first updates the memos it reads. Effects still run before the setter returns.
- **Linked subscriptions.** A rerun that reads the same signals allocates nothing.
- **Owners.** An effect, memo or root disposes what was created inside it.
- **Errors stay in their effect.** They are reported, and every other effect still runs.

We wrote our own instead of importing alien-signals 3.2.1 (1,772 B gzip). There, a throwing effect still reaches the setter and stops the others, and it has no `onCleanup` or selector. Adding those on top would be larger than this core.

**Consequence.**

- Memos are lazy. Code that relied on a memo running without being read must use `createEffect`.
- An error in an effect no longer reaches the `try` around the setter.
- The core grows from 895 B to 1,629 B gzip, and a page by about 700 to 800 B. That misses the 1 KB goal in [big ideas](../research/big-ideas.md#8-a-faster-correct-reactive-core). Solid's equivalent is 3,167 B.
- Memory per list row is about half. Rows are created only slightly faster, because List and the compiled bindings take most of that time.
- Show and List hold rows and branches in their own owners. New runtime parts that keep DOM across reruns must do the same (`createScope`).
