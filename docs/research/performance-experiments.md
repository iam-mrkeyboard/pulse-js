# Performance experiments: speed ideas tested in our own code

**Measured** 2026-12-22. **Status** Research input. Nothing here is a decision.

The other research documents describe what other frameworks do. This one tests the ideas on Sokudo. The prototypes are in [`benchmarks/lab`](../../benchmarks/lab) and can be re-run.

## Result

| What | Today | Prototype | Change | Solid 1.9 | Svelte 5 |
| --- | --- | --- | --- | --- | --- |
| Create and clear 1,000 rows | 17.7 ms | 6.8 ms | 2.6× faster | 8.7 ms | 11.9 ms |
| Update every 10th row | 1.93 ms | 0.14 ms | 14× faster | 0.33 ms | 0.57 ms |
| Select a row | 0.055 ms | 0.003 ms | 18× faster | 0.036 ms | 0.278 ms |
| Memory per row | 1,250 B | 489 B | 2.6× less | 937 B | 1,248 B |
| Hydrate 1,000 server rows, first run | 17.0 ms | 4.1 ms | 4× faster | not measured | not measured |
| Counter page JS, gzip | 4,643 B | 1,111 B | 4.2× smaller | not re-measured | not re-measured |

Hand-written vanilla code takes 6.9 ms to create and clear the rows, so the prototype has almost no overhead left there.

**Limits of these numbers:**

- They are script CPU time only. Layout and paint are excluded and cost the same for every variant. In an early run with layout on, creating 1,000 rows took about 55–65 ms in total, so a user sees a much smaller gain on that step than 2.6×. Update, select, hydration and memory gain more in practice.
- The prototype rows and counter are hand-written in the form the compiler would emit. The compiler does not emit this yet.
- The prototype has no error fallback or mismatch recovery, and the counter page has no nested parts. Those will add bytes. A finished counter page will be larger than 1,111 B.
- One laptop (Intel i5-5300U, Chrome 159, Bun 1.5.0) under other load. CPU, memory and hydration were repeated and agreed closely. CPU figures are the lowest of 8 samples; hydration is the median of 8 page loads.
- Solid uses one signal per label, its usual style. The other columns replace the row object.

## Where the time goes

Each step adds one change to the step before.

| Step | Create and clear | Update | Select | Bytes per row |
| --- | --- | --- | --- | --- |
| Today | 17.7 ms | 1.93 ms | 0.055 ms | 1,250 |
| 1. Compile rows to direct code | 10.9 ms | 1.48 ms | 0.053 ms | 1,129 |
| 2. New reactive core | 9.6 ms | 1.42 ms | 0.003 ms | 553 |
| 3. New list, one effect per row | 6.8 ms | 0.14 ms | 0.003 ms | 489 |

### 1. Compile rows to direct code

Today the compiler emits a JSON table of bindings, and `applyBindings` in `dom.ts` interprets it for every row: it walks a path from the row root for each binding and wraps each in `try`/`catch`. The compiler already knows the row's shape, so it can emit the walk:

```js
const n = tpl.cloneNode(true), a = n.firstChild, x = a.firstChild, y = a.nextSibling.firstChild.firstChild;
```

This is the largest single gain on create, and it also removes the interpreter from the bundle.

### 2. New reactive core

Linked lists instead of a `Set` per node, mark-then-compute updates, and an owner tree. 1,152 B gzip against 790 B today.

| Shape | Today | Prototype | alien-signals 3.2.1 |
| --- | --- | --- | --- |
| 10,000 signals with an effect each | 3.08 ms | 0.92 ms | 1.28 ms |
| 1 signal, 1,000 effects, 20 writes | 5.04 ms | 0.79 ms | 0.89 ms |
| Chain of 50 memos, 300 writes | 3.00 ms | 0.74 ms | 0.86 ms |
| 10 memos into 1 effect, 1,000 writes | 19.10 ms | 0.66 ms | 0.95 ms |

In the last shape, today's core runs the effect 10 times for one write. The prototype runs it once.

The prototype also passes tests for behavior that is broken today: #29 (nested effects leak), #30 (one throwing effect stops the rest), #31 (repeated runs) and #93 (`onCleanup` in a root). A test over 3,000 random graphs caught one bug in the prototype itself, so that test should come along with any real rewrite.

`createSelector` compares every subscribed row on each change today. Looking up only the old and new key makes selection independent of the row count.

### 3. New list, one effect per row

- **Update in place.** Today, replacing a row's object rebuilds its DOM, which also loses focus and typed text in that row. The prototype keeps the DOM and writes only the values that changed.
- **One effect per row.** All bindings of a row share one effect that remembers the last values. Today each binding is its own effect.
- **No bookkeeping when nothing moved.** Prefix and suffix rows are matched without building a `Map`.

Rows with components and nested parts are tested [below](#rows-with-components-show-and-nested-lists).

### Counter page and hydration

The compiler can emit only the bindings and import only the features a component uses. A static page around the counter then costs nothing. The 1,111 B version hydrates the real server HTML and passes a click test under `default-src 'self'`.

## Rows with components, Show and nested lists

The flat table is the easy case. Here each of 1,000 rows also has a component with its own counter, a `Show` (open in half the rows), and a keyed `List` of 3 tags inside the `Show`. Two designs were compared:

- **A, signal per row:** the row item is a signal, and each binding is its own effect.
- **B, one effect per row:** the row's effect compares values and passes changes down to the nested list and `Show`. Only component props are signals.

| What | Today | A | B | Solid 1.9 | Svelte 5 |
| --- | --- | --- | --- | --- | --- |
| Create and clear 1,000 rows | 84.6 ms | 21.1 ms | **17.0 ms** | 22.6 ms | 29.6 ms |
| Edit the label of every 10th row | 11.08 ms | 0.30 ms | **0.12 ms** | 0.24 ms | 0.99 ms |
| Toggle `Show` in every 10th row | 8.92 ms | 0.87 ms | **0.46 ms** | 0.64 ms | 1.26 ms |
| Edit a tag in every 10th row | 10.80 ms | 0.34 ms | **0.10 ms** | 0.42 ms | 0.73 ms |
| Memory per row | 4,212 B | 2,943 B | **1,771 B** | 4,520 B | 4,823 B |
| Component state after its row is edited | Reset | Kept | Kept | Kept | Kept |

Lowest of 6 samples, second of two runs. Both runs gave the same order on every line.

**What it shows:**

- The gap to today's runtime grows with nesting: 2.6× on flat rows, about 5× here for create.
- Today has no single slow function to patch. In a CPU profile, about half the create time is inside `mountPrimitives`, which searches each row's DOM for lists, shows and components.
- Design B wins every line. Design A loses to Solid on label edits and toggles.
- All prototype variants pass 120 random mixes of edits, inserts, removals, moves, toggles and tag changes, compared with the data. Today's runtime fails this check because of [#106](https://github.com/iam-mrkeyboard/pulse-js/issues/106).

**Costs of design B:**

- Any change in a row re-evaluates every expression in that row. That is cheap for `row.label`, but an expensive call such as `{format(row.body)}` would run again when an unrelated signal in the row changes. The compiler could give calls their own effect.
- An expression that builds a new object or array each time (`tags={row.tags.filter(…)}`) looks changed on every run.
- The compiler needs more work: it must emit the comparison code for each nested part.

## Bugs found on the way

1. **`List` shows stale rows** ([#106](https://github.com/iam-mrkeyboard/pulse-js/issues/106)). If one update edits a row and also adds or removes another, the edit is not shown. `[a, b]` → `[EDITED, b, c]` renders `a, b, c`. Rows matched at the start or end of the list skip the check for a changed item (`primitives/list.ts`).
2. **Passing a signal to a function passes its value** ([#107](https://github.com/iam-mrkeyboard/pulse-js/issues/107)). `createSelector(selected)` fails: the compiler rewrites it to `createSelector(get_selected())`, which passes the value, and the page throws `fn is not a function`. `createSelector(() => selected())` works.

Known issues also got in the way: #17 (shorthand properties), #51 (dropped statements) and #82 (`List` in `<tbody>`). #82 means the js-framework-benchmark table cannot be written in a `.pulse` file today.

## What this changes in the research

| Topic | Before | Now |
| --- | --- | --- |
| Counter size target | Under 2.5 KB gzip | Looks cautious. Under 2 KB may be possible once fallbacks are added back. |
| Reactive core | Spike, expected to cut memory | Tested: faster in every shape, but 1,152 B misses the "under 1 KB" goal |
| Order of work | Core first, then size | Direct row code gives the largest gain on create and helps size too |
| Immutable updates | Not covered | In-place row updates matter for both speed and keeping what the user typed |

## Still to test

- Expensive expressions in a row under design B, and components nested several levels deep
- Hydrating nested rows
- Memory and hydration against Solid 2, Vue Vapor and Preact
- Bytes added per extra component: generated code against data
- Real pages on a slow phone profile, with layout and paint included
- Navigation: speculation rules against a client router
