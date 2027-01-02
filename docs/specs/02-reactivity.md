# Specs 02: Reactivity

**Status** Describes `packages/sokudo/src/runtime/core.ts` on `master`. **Updated** 2026-12-30. The design is in [decision 0015](../decisions/0015-reactive-core.md).

**User story.** I change a value, and exactly the parts of the page that show it update, once, in a consistent state. Nothing I removed keeps running.

Requirements are numbered `RX-FR-n`. Sokudo's model is the same as Solid's: signals hold values, effects rerun when the signals they read change, and owners decide when effects are disposed. Solid 2 is the reference where this spec is silent ([research](../research/competitive-analysis.md)).

## API

All of these are exported from `sokudo/runtime`. They are also available in a `.soku` script without an import ([SFC-FR-11](01-sfc-format.md#script-block)).

| Function | Purpose |
| --- | --- |
| `createSignal(initial)` | Returns `[read, write]`. `write(value)` or `write(prev => next)`. |
| `always(fn)` | An effect: runs `fn` now, and again when something that it read is different. Its name before v0.21, `createEffect`, still works ([0023](../decisions/0023-always.md)). If `fn` returns a function, it is called before the next run and on disposal. |
| `createMemo(fn)` | A read-only signal holding the value of `fn`. It computes when read, then again only after an input changed. |
| `createRoot(fn)` | Runs `fn(dispose)` and collects the effects created inside it. `dispose()` stops them all. A rerun of the surrounding effect does not, and reads inside `fn` do not subscribe that effect. |
| `createSelector(source, equals?)` | Returns `isSelected(key)`. When `source` changes, only the readers whose result changed rerun (typically 2 rows out of 1,000). |
| `batch(fn)` | Defers effects until `fn` returns, then runs each affected effect once. |
| `untrack(fn)` | Reads signals inside `fn` without subscribing. |
| `when(value, run)` | Calls `run(value, signal)` each time `value` is really different. This is how a component writes it. In a `.js` file the first argument is a function, and only the signals that it reads are followed. |
| `onCleanup(fn)` | Registers `fn` to run when the current owner reruns or is disposed. |

## Requirements

### Signals

| ID | Requirement | Status |
| --- | --- | --- |
| RX-FR-1 | Reading a signal inside an effect or memo subscribes that effect. Reading outside one does not. | Met |
| RX-FR-2 | Writing a value equal (`===`) to the current one notifies nobody. | Met |
| RX-FR-3 | A signal can store any value, including a function. A setter calls a function it gets with the current value, so to store one, return it: `setHandler(() => handler)`. | Met (v0.19) |

### Effects and scheduling

| ID | Requirement | Status |
| --- | --- | --- |
| RX-FR-10 | An effect runs once when created, then after every change to a signal it read in its last run. Its dependencies are recollected on every run. | Met |
| RX-FR-11 | After one write, each affected effect runs **at most once**, after every memo it depends on is up to date. Diamond dependencies never show a mixed old and new state. | Met (v0.19) |
| RX-FR-12 | Inside `batch`, no effect runs until the outermost batch ends, and then each runs once. | Met |
| RX-FR-13 | An effect that writes a signal it reads runs again until the value settles. After 100 rounds it is reported as an endless loop and stopped, and the rest of the page keeps working. | Met (v0.19) |
| RX-FR-14 | An effect that throws does not stop other effects from running. The error is reported, not thrown into the code that wrote the signal: in a browser as an uncaught error (`reportError`), elsewhere with `console.error`. An error in an effect's first run reaches the code that created it. | Met (v0.19) |
| RX-FR-15 | A memo computes when it is read, at most once per change. If its new value equals the old one, its readers do not run. | Met (v0.19) |
| RX-FR-16 | A memo that throws does so for every reader, and works again once its inputs change. | Met (v0.19) |
| RX-FR-17 | A write inside an effect reaches other effects after the running effect finishes. | Met (v0.19) |

### Plain state

What a `let` in a script compiles to ([SFC-FR-21](01-sfc-format.md#script-block), [0020](../decisions/0020-plain-javascript-state.md)).

| ID | Requirement | Status |
| --- | --- | --- |
| RX-FR-40 | One event is one change. The page follows when the event's handlers have run. After other code (a timer, an `await`, the listener of `bind:`) it follows in a microtask, so before the browser paints. | Met (unreleased) |
| RX-FR-41 | A `const` that follows state is up to date whenever it is read, also in the middle of a handler. | Met (unreleased) |
| RX-FR-42 | An effect runs again when something that it read is different: `state.room.id`, and not when another part of `state` changes. Two values are compared as in RX-FR-47. `x += y` and `x++` do not make an effect or a `const` follow `x`. `list.push(x)` and other calls whose value nobody uses do not make them follow `list`, and neither does a function that gives back what `push`, `unshift`, `add`, `set`, `delete` or `clear` gives. | Met (unreleased) |
| RX-FR-43 | The server's HTML has every change that the script made while the page was rendered. | Met (unreleased) |
| RX-FR-44 | After a change inside an object, everything that reads an object is looked at, because it is not known who reads that one. Only what differs is written to the page. Ten changes in one event cost one look. | Met (unreleased) |
| RX-FR-53 | The page shows what code of another file did later, when a component started that: a promise that a call gives, also in a `const`, and a function that `.then(…)`, a timer, an observer or `forEach` gets. Not when that file started it, and not for a listener that is a function of that file. A page where only such a thing happens gets its JavaScript too. | Met (unreleased) |
| RX-FR-54 | What the page only compares with a `let` runs again when that gives another answer. After another row is selected, only the one before and the one now do: `row.id === selected`, `index !== current` and `tab === 'home'`, with the state on either side. | Met (unreleased) |
| RX-FR-45 | An effect does not run again for what it changes itself, also after an `await`, in `.then(…)` and in functions of the component that it calls there. It does when something else changes that: another effect, a handler, a timer or a message. Two that change each other's values forever stop with an error, and the page keeps working. | Met (unreleased) |

### Doing something after a change

| ID | Requirement | Status |
| --- | --- | --- |
| RX-FR-46 | `when(value, run)` calls `run` when `value` differs from what it was after the last run, and not at the start or on the server. A change that is undone in the same event does not count. | Met (unreleased) |
| RX-FR-47 | Two arrays, objects, Maps, Sets or Dates are the same when they have the same in them, and the same object in the same places. Objects of a class, elements and functions are only the same as themselves, and what is in an object of a class counts too, except its private `#names`. | Met (unreleased) |
| RX-FR-48 | The page shows the value that `run` gets, with what other effects made of it. Several run in the order they were made. When one changes what a later one watches, the later one runs after the page shows that too. | Met (unreleased) |
| RX-FR-49 | What `run` reads is not followed. What it changes in the value does not run it again, also after an `await` (RX-FR-45). Two that change each other's value forever stop with an error. | Met (unreleased) |
| RX-FR-50 | `signal` is an `AbortSignal`. It stops, and what `onCleanup` got in `run` is called, before the next run and when the component goes. An error or a failed promise is reported and stops nothing else, and nothing is reported for work whose signal stopped. | Met (unreleased) |

### Shared state

| ID | Requirement | Status |
| --- | --- | --- |
| RX-FR-51 | State of a file that shares it lives as long as the page in the browser. It has no owner, so its effects and each `when` in it run until then. | Met (unreleased) |
| RX-FR-52 | On the server every page starts with new state, so no page and no visitor sees what another one changed. The script runs there as a component does: timers do not fire, requests get no answer, and `when` does not run. | Met (unreleased) |

### Ownership and cleanup

| ID | Requirement | Status |
| --- | --- | --- |
| RX-FR-20 | Every effect belongs to the owner that was running when it was created: an enclosing effect, a component or a `createRoot`. Disposing or rerunning the owner disposes its children first. | Met (v0.19) |
| RX-FR-21 | `onCleanup` registers with the current owner, whether an effect or a root, and runs when the owner reruns or is disposed. Called with no owner, it warns in development. | Met |
| RX-FR-22 | A `<List>` row and a `<Show>` branch are owners. Removing a row or a `<Show>` disposes everything created inside it. | Met |
| RX-FR-23 | A disposed effect never runs again, even if it was already queued. | Met |
| RX-FR-25 | A cleanup that throws is reported and does not stop the others. | Met (v0.19) |
| RX-FR-26 | Nothing in a `<Show>` branch runs while it is hidden, so its condition protects what is in it: `<Show when={user()}>{user().name}</Show>`. State and what a visitor typed stay. When it shows again, each effect whose values changed runs once. Timers and listeners that a component started itself go on. | Met (v0.20.4), [#189](https://github.com/iam-mrkeyboard/pulse-js/issues/189). Tests: `tests/hidden-content.test.ts`, with 300 random pages |
| RX-FR-55 | What an `if={…}` hides ends: its effects stop, and what they returned and what `onCleanup` got is called while its elements are still on the page. When it shows again it is made again, with new state. Nothing in it runs in between, so the condition protects what is in it: `<p if={user}>{user.name}</p>`. A condition that is true before and after a change does nothing. | Met (unreleased), [0022](../decisions/0022-if-ends-what-it-hides.md), [#154](https://github.com/iam-mrkeyboard/pulse-js/issues/154). Tests: `tests/conditions.test.ts`, and `tests/hidden-content.test.ts` with 300 random pages |
| RX-FR-24 | After a `createSelector` reader is gone, or asks about another key, its old key costs nothing. | Met |

### Async (1.0)

| ID | Requirement | Status |
| --- | --- | --- |
| RX-FR-30 | There is a documented way to read async data into signals, with pending and error states. Server data loading is covered by `load()` in [specs 01](01-sfc-format.md#script-block). | Planned for 1.0: [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71). Solid 2 builds async into the reactive graph; see [research](../research/competitive-analysis.md) before choosing a design. |

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| Effect reads `a` and `memo(a * 2)`; `setA(2)` | The effect runs once and sees `2/4` | `tests/reactive-graph.test.ts` |
| Two effects on one signal, the first throws | The second still runs; the setter's caller does not throw | `tests/reactive-graph.test.ts` |
| Outer effect reruns three times, then the inner signal changes | The inner effect runs once | `tests/reactive-graph.test.ts` |
| `onCleanup` at the top of `createRoot`, then `dispose()` | The cleanup runs once | `tests/core.test.ts`, `tests/list.test.ts` |
| `batch(() => { setA(1); setB(2); })` with one effect reading both | The effect runs once, after the batch | `tests/core.test.ts` |
| `createSelector` read by 20 effects, selection moves | Only the effects for the old and new key rerun | `tests/core.test.ts` |
| Four rows with `row.id === selected` in a class, an `if` and a prop; another row is clicked | Only the rows before and now read their id again | `tests/plain-state.test.ts` |
| `when(list, run)`; `list[0].done = true`, then a new list with the same in it | `run` is called once | `tests/when.test.ts` |
| An effect or `when` that waits for a request and then changes what it read, in each form that we know | It runs once for each change that something else made | `tests/effect-runs.test.ts` |
| Random components with effects, objects, a store and a child component | After every click each effect has seen the current values, and it ran exactly when something that it reads is different | `tests/effects-fuzz.test.ts` |
| `when(query, …)` with an `await`; `query` changes twice, and the first answer comes last | The page shows the second answer, and the first `signal` has stopped | `tests/when.test.ts` |
| `export let n` in one file; one component shows `n`, and another one runs `n++` | The first shows the new number when the click returns | `tests/shared-state.test.ts` |
| 150 rows that each have a `when`, all changed in one event | Each runs once | `tests/when.test.ts` |
| List row removed | Its effects stop running, and so do those of a Show or List inside it | `tests/ownership-dom.test.ts` |
| 300 random programs with nested effects, roots, memos, selectors and errors | After every write, each live effect has seen the current values and no disposed effect has run | `tests/reactive-fuzz.test.ts` |

## Known gaps

- Hiding a `<Show>` branch does not run its `onCleanup`, so a timer in it goes on. It stays like that until `<Show>` is removed. `if={…}` ends what it hides ([0022](../decisions/0022-if-ends-what-it-hides.md)).
- Inside a `batch`, a memo that reads `isSelected(key)` shows the old result until the batch ends. `isSelected(key)` itself is current.

Check a change to the scheduler against `bun run core` in [`benchmarks/lab`](../../benchmarks/lab), which compares two versions of the runtime.
