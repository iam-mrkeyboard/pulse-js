# Specs 02: Reactivity

**Status** Describes v0.18.0 (`packages/sokudo/src/runtime/core.ts`). **Updated** 2026-12-18.

**User story.** I change a value, and exactly the parts of the page that show it update, once, in a consistent state. Nothing I removed keeps running.

Requirements are numbered `RX-FR-n`. Sokudo's model is the same as Solid's: signals hold values, effects rerun when the signals they read change, and owners decide when effects are disposed. Solid 2 is the reference where this spec is silent ([research](../research/competitive-analysis.md)).

## API

All of these are exported from `sokudo/runtime`. They are also available in a `.pulse` script without an import ([SFC-FR-11](01-sfc-format.md#script-block)).

| Function | Purpose |
| --- | --- |
| `createSignal(initial)` | Returns `[read, write]`. `write(value)` or `write(prev => next)`. |
| `createEffect(fn)` | Runs `fn` now and again whenever a signal it read changes. If `fn` returns a function, it is called before the next run and on disposal. |
| `createMemo(fn)` | A read-only signal holding the value of `fn`, recomputed when its inputs change. |
| `createRoot(fn)` | Runs `fn(dispose)` and collects the effects created inside it. `dispose()` stops them all. |
| `createSelector(source, equals?)` | Returns `isSelected(key)`. When `source` changes, only the readers whose result changed rerun (typically 2 rows out of 1,000). |
| `batch(fn)` | Defers effects until `fn` returns, then runs each affected effect once. |
| `untrack(fn)` | Reads signals inside `fn` without subscribing. |
| `onCleanup(fn)` | Registers `fn` to run when the current owner reruns or is disposed. |

## Requirements

### Signals

| ID | Requirement | Status |
| --- | --- | --- |
| RX-FR-1 | Reading a signal inside an effect or memo subscribes that effect. Reading outside one does not. | Met |
| RX-FR-2 | Writing a value equal (`===`) to the current one notifies nobody. | Met |
| RX-FR-3 | A signal can store any value, including a function. Storing a function must not call it as an updater. The API to do so is documented. | Gap: [#32](https://github.com/iam-mrkeyboard/pulse-js/issues/32) |

### Effects and scheduling

| ID | Requirement | Status |
| --- | --- | --- |
| RX-FR-10 | An effect runs once when created, then after every change to a signal it read in its last run. Its dependencies are recollected on every run. | Met |
| RX-FR-11 | After one write, each affected effect runs **at most once**, after every memo it depends on is up to date. Diamond dependencies never show a mixed old and new state. | Gap: effects run once per path, [#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31) |
| RX-FR-12 | Inside `batch`, no effect runs until the outermost batch ends, and then each runs once. | Met |
| RX-FR-13 | An effect that writes a signal it reads is detected and reported, instead of overflowing the stack. | Gap: [#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31) |
| RX-FR-14 | An effect that throws does not stop other effects from running. The error is reported, not thrown into the code that wrote the signal. | Gap: [#30](https://github.com/iam-mrkeyboard/pulse-js/issues/30) |
| RX-FR-15 | Memos compute lazily or at least never compute a value nobody reads twice per write. | Gap: eager memos, [#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31) |

### Ownership and cleanup

| ID | Requirement | Status |
| --- | --- | --- |
| RX-FR-20 | Every effect belongs to the owner that was running when it was created: an enclosing effect or a `createRoot`. Disposing or rerunning the owner disposes its children first. | Gap: effects inside effects are never disposed, [#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29) |
| RX-FR-21 | `onCleanup` registers with the current owner, whether an effect or a root, and runs when the owner reruns or is disposed. Called with no owner, it warns in development. | Gap: ignored outside effects, [#93](https://github.com/iam-mrkeyboard/pulse-js/issues/93) |
| RX-FR-22 | A `<List>` row and a `<Show>` branch are owners. Removing a row or hiding a branch disposes everything created inside it. | Met for List rows (v0.16). Gap for Show branches, [#34](https://github.com/iam-mrkeyboard/pulse-js/issues/34) |
| RX-FR-23 | A disposed effect never runs again, even if it was already queued. | Met |
| RX-FR-24 | `createSelector` drops a key's subscribers when the reading effect is disposed. | Met |

### Async (1.0)

| ID | Requirement | Status |
| --- | --- | --- |
| RX-FR-30 | There is a documented way to read async data into signals, with pending and error states. Server data loading is covered by `load()` in [specs 01](01-sfc-format.md#script-block). | Planned for 1.0: [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71). Solid 2 builds async into the reactive graph; see [research](../research/competitive-analysis.md) before choosing a design. |

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| Effect reads `a` and `memo(a * 2)`; `setA(2)` | The effect runs once and sees `2/4` | None yet ([#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31)) |
| Two effects on one signal, the first throws | The second still runs; the setter's caller does not throw | None yet ([#30](https://github.com/iam-mrkeyboard/pulse-js/issues/30)) |
| Outer effect reruns three times, then the inner signal changes | The inner effect runs once | None yet ([#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29)) |
| `onCleanup` at the top of `createRoot`, then `dispose()` | The cleanup runs once | None yet ([#93](https://github.com/iam-mrkeyboard/pulse-js/issues/93)) |
| `batch(() => { setA(1); setB(2); })` with one effect reading both | The effect runs once, after the batch | `tests/core.test.ts` |
| `createSelector` read by 20 effects, selection moves | Only the effects for the old and new key rerun | `tests/core.test.ts` |
| List row removed | Its effects stop running | None yet (behavior exists since v0.16, untested) |

## Known gaps

The scheduler and ownership gaps ([#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29), [#30](https://github.com/iam-mrkeyboard/pulse-js/issues/30), [#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31), [#34](https://github.com/iam-mrkeyboard/pulse-js/issues/34), [#93](https://github.com/iam-mrkeyboard/pulse-js/issues/93)) share one fix: an owner tree plus a two-phase scheduler (mark dirty, then run in order). That is how Solid and Preact signals avoid these problems. The [roadmap](../roadmap.md) puts it in v0.19. Any scheduler change must be checked against the js-framework-benchmark results first, because `select` and `update every 10th` depend on its speed ([benchmarks](../research/benchmarks.md)).
