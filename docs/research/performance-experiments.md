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

These are script-only numbers. [On a real page](#a-real-page-on-a-slow-phone) the differences between frameworks are much smaller, and how the CSS loads matters more than the runtime.

**Limits of these numbers:**

- They are script CPU time only. Layout and paint are excluded and cost the same for every variant. In an early run with layout on, creating 1,000 rows took about 55–65 ms in total, so a user sees a much smaller gain on that step than 2.6×. Update, select, hydration and memory gain more in practice.
- The prototype rows and counter are hand-written in the form the compiler would emit. The compiler emits direct code since [0016](../decisions/0016-templates-as-dom-code.md), but not one effect per row.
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

**In the framework (2026-12-22).** [Decision 0016](../decisions/0016-templates-as-dom-code.md), with the new core already in both versions. `bun run core` builds the same apps with each version's compiler and runtime.

| What | Before | Direct code |
| --- | --- | --- |
| Create and clear 1,000 rows | 14.7 ms | 9.3 ms |
| Update every 10th row | 1.72 ms | 1.50 ms |
| Replace 1,000 rows | 13.1 ms | 8.2 ms |
| Select, swap | 0.003, 0.28 ms | 0.003, 0.28 ms |
| Create and clear 1,000 nested rows | 86.8 ms | 32.5 ms |
| Nested: edit every 10th label | 10.3 ms | 5.0 ms |
| Nested: toggle `Show` in every 10th row | 7.4 ms | 3.1 ms |
| Nested: edit a tag in every 10th row | 9.6 ms | 3.7 ms |
| Memory per row, flat | 674 B | 683 B |
| Memory per row, nested | 2,286 B | 1,927 B |
| Hydrate 1,000 rows, first run (lowest / median) | 14.9 / 19.7 ms | 10.1 / 11.2 ms |
| Counter page, gzip | 5,522 B | 3,372 B |
| Flat / nested rows app, gzip | 9,234 / 9,547 B | 7,206 / 7,781 B |
| Docs site, all JS, minified | 59,321 B | 48,217 B |

CPU figures are the lowest sample, and the medians agree. Creating and clearing 80,000 nested rows leaves the heap where it started. Edits are still far from the prototype because a changed row is rebuilt: that needs the new list (step 3).

Two versions of 700 random programs were compared step by step. They agreed except in 12, where the version before was wrong after hydration. 1,700 more random pages were hydrated in Chrome, and each matched what the browser renders itself.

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

**In the framework (2026-12-22).** The real core ([decision 0015](../decisions/0015-reactive-core.md)) replaces the old one under today's List and compiler. `bun run core` compares the two runtimes with the same compiled app.

| What | v0.18 core | New core |
| --- | --- | --- |
| Create and clear 1,000 rows | 17.4 ms | 15.2 ms |
| Update every 10th row | 1.89 ms | 1.75 ms |
| Select a row | 0.044 ms | 0.003 ms |
| Create and clear 1,000 nested rows | 86 ms | 89 ms (within noise) |
| Memory per row, flat | 1,281 B | 675 B |
| Memory per row, nested | 4,297 B | 2,287 B |
| Hydrate 1,000 rows, first run (lowest) | 16.1 ms | 14.0 ms |
| 10 memos into 1 effect, 1,000 writes | 18.6 ms | 0.8 ms |
| Core, gzip | 895 B | 1,629 B |
| Counter page, gzip | 4,835 B | 5,648 B |

CPU figures are the lowest sample. By the median, creating rows is 5% faster and replacing them is the same. As the prototype predicted, the large gains on rows need the new list and direct row code. The real core is bigger than the prototype because it also handles failed memos, disposal during a run, endless loops and error reporting. Random tests found two bugs in those parts before release.

### 3. New list, one effect per row

- **Update in place.** Today, replacing a row's object rebuilds its DOM, which also loses focus and typed text in that row. The prototype keeps the DOM and writes only the values that changed.
- **One effect per row.** All bindings of a row share one effect that remembers the last values. Today each binding is its own effect.
- **No bookkeeping when nothing moved.** Prefix and suffix rows are matched without building a `Map`.

Rows with components and nested parts are tested [below](#rows-with-components-show-and-nested-lists).

**In the framework (2026-12-22).** [Decision 0017](../decisions/0017-list-updates-in-place.md), measured in one run with the version before it and the prototypes.

| What | Before | New List | Prototype |
| --- | --- | --- | --- |
| Create and clear 1,000 rows | 9.7 ms | 8.3 ms | 7.9 ms |
| Update every 10th row | 1.49 ms | 0.17 ms | 0.16 ms |
| Swap two rows | 0.27 ms | 0.23 ms | 0.16 ms |
| Replace 1,000 rows | 8.4 ms | 9.0 ms | 7.7 ms |
| Create and clear 1,000 nested rows | 34.7 ms | 31.5 ms | 19.8 ms |
| Nested: edit every 10th label | 4.8 ms | 0.23 ms | 0.12 ms |
| Nested: toggle `Show` in every 10th row | 3.1 ms | 0.54 ms | 0.43 ms |
| Nested: edit a tag in every 10th row | 3.7 ms | 0.26 ms | 0.10 ms |
| Memory per row, flat / nested | 683 / 1,927 B | 484 / 2,266 B | 489 / 1,771 B |
| Flat rows app, gzip | 7,206 B | 6,420 B | — |

Replacing all rows varied between 8.2 and 9.0 ms for both versions across runs. 1,300 random pages with edits were hydrated in Chrome, and each matched what the browser renders itself.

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

- Any change in a row re-evaluates every expression in that row. Design C [below](#slow-expressions-in-a-row) fixes this for function calls.
- An expression that builds a new object or array each time (`tags={row.tags.filter(…)}`) looks changed on every run.
- The compiler needs more work: it must emit the comparison code for each nested part.

## Slow expressions in a row

Each row calls a slow function, `{fmt(row.body)}` (a few microseconds per call), and also reads a signal that belongs to the page. **Design C** is design B with a guard: each function call gets its own effect, which re-runs only when an argument or a signal it read has changed.

| 1,000 rows | Today | A | B | C | Solid 1.9 | Svelte 5 |
| --- | --- | --- | --- | --- | --- | --- |
| Calls to `fmt` when 100 labels change | 100 | 100 | 100 | **0** | 0 | 100 |
| Calls to `fmt` when the page signal changes | 0 | 0 | 1,000 | **0** | 0 | 0 |
| Create and clear | 21.70 ms | 11.25 ms | 10.97 ms | 11.03 ms | 12.62 ms | 17.18 ms |
| Change 100 labels | 2.22 ms | 0.52 ms | 0.58 ms | **0.07 ms** | 0.10 ms | 0.75 ms |
| Change the page signal | 0.51 ms | 0.41 ms | 3.88 ms | **0.40 ms** | 0.58 ms | 0.66 ms |
| Memory per row | 1,559 B | 1,195 B | 658 B | 689 B | 1,533 B | 1,538 B |

Design B's weakness is real: nearly 10 times slower than A when a page signal changes. Design C removes it for 31 bytes per row. The guard compares arguments by identity, so a function that reads an object changed in place would not re-run. Row data is already expected to be replaced, not changed in place.

## A real page on a slow phone

A server-rendered page with an article, a filter box and 300 product cards, each with an Add button. All four versions show the same text and pass the same interaction checks. Conditions: 412 px screen, slow 4G as in Lighthouse's DevTools settings (562.5 ms latency, 1.47 Mbps), CPU slowed 4×. Median of 7 loads. The interaction rows are the browser's own event durations, the measure behind INP, and include layout and paint.

| | Today | Prototype (C) | Solid 1.9 | Svelte 5 |
| --- | --- | --- | --- | --- |
| First and largest contentful paint | 1,360 ms | 1,352 ms | 1,348 ms | 1,356 ms |
| Page is interactive | 1,437 ms | **1,361 ms** | 1,425 ms | 1,443 ms |
| Long-task time over 50 ms | 46 ms | **0 ms** | 19 ms | 51 ms |
| Type a letter (300 to 126 cards) | 48 ms | 40 ms | 40 ms | 56 ms |
| Delete it (back to 300 cards) | 136 ms | **96 ms** | 152 ms | 120 ms |
| Tap Add | 64 ms | 56 ms | 56 ms | 64 ms |
| JavaScript, gzip | 8,060 B | **2,771 B** | 7,351 B | 26,972 B |

**What it shows:**

- First paint does not depend on the framework here. All four pages show server HTML and wait for the same CSS file.
- The prototype is interactive 76 ms sooner than today, with no long tasks.
- Interactions gain 8 to 40 ms, not 10×. For the heaviest one, today's script takes 16 ms and layout 25 ms, measured without the slowdown. The prototype cuts the script to 3.5 ms, but the layout stays.
- Every version is already under the 200 ms INP target on this page. Event durations come in steps of 8 ms, so the smallest gaps are within one step.

### Two page-level changes gain more

| Median of 4 loads | Today | Today, CSS inlined | Today, `content-visibility` | Prototype | Prototype, CSS inlined | Prototype, `content-visibility` |
| --- | --- | --- | --- | --- | --- | --- |
| First paint | 1,396 ms | **708 ms** | 1,264 ms | 1,360 ms | 780 ms | 1,264 ms |
| Interactive | 1,475 ms | 1,320 ms | 1,361 ms | 1,369 ms | **1,215 ms** | 1,269 ms |
| Delete the filter letter | 144 ms | 136 ms | 96 ms | 96 ms | 96 ms | **80 ms** |

- **Inline the critical CSS.** First paint is about twice as fast with today's runtime unchanged, because the page no longer waits a full round trip for a stylesheet. Strict CSP needs a hash for the inline block ([SEO and loading](seo-and-loading.md), [big idea 7](big-ideas.md#7-security-headers-generated-for-the-host)). This page's CSS is very small, so real sites would inline only part of theirs.
- **`content-visibility: auto` on list items.** The browser skips layout for cards off screen. With today's runtime, that gives the same 96 ms as the new runtime does. It needs a size estimate per item, and a wrong estimate makes the scroll bar jump, so it should be an option on `List` and not automatic.

## Inline CSS on the docs site, under strict CSP

The page above had almost no CSS. This test uses the built docs site (26 pages) with a changed server, not a changed framework. Each page already has its own stylesheet of 0.6 to 2 KB gzip, so the whole file goes in a `<style>` element. There is no "critical" part to work out. The CSP allows that one block by its SHA-256 hash: `style-src 'self' 'sha256-…'`.

**Safe and identical.** On all 26 pages there are 0 CSP violations, and full-page screenshots match the linked version exactly.

**Faster on every page a visitor has not opened before.** First contentful paint, median of 5, CPU slowed 4×. Largest contentful paint was the same in every case, and layout shift was 0.

| | Slow 4G: linked → inline | Faster 4G (150 ms): linked → inline | Broadband (40 ms): linked → inline |
| --- | --- | --- | --- |
| First visit to `/` | 1,360 → **760 ms** | 532 → **348 ms** | 280 → **252 ms** |
| Then go to `/docs/components` | 1,256 → **692 ms** | 428 → **272 ms** | 204 → **164 ms** |
| First visit to `/blog` | 1,256 → **692 ms** | 440 → **296 ms** | 224 → **180 ms** |
| First visit to `/blog` with 30 KB gzip of extra CSS | 1,488 → **824 ms** | 644 → **396 ms** | 252 → **216 ms** |

- The gain is about one network round trip. It shows up again on the next page, because every page has its own stylesheet and nothing is shared from the cache.
- Returning to a page already visited gains nothing: 664 ms linked and 680 ms inline for `/` on slow 4G. With the 30 KB stylesheet, inlining is **slower** there (648 against 780 ms), because the CSS is sent again. Inlining suits small stylesheets, so it needs a size limit.
- The average page's HTML grows from 1,687 to 2,611 B gzip, and one request of 1,015 B goes away.

**What can go wrong:**

| Case | Result |
| --- | --- |
| The site also sends today's strict header, `default-src 'self'`, without the hash | **The page has no styles.** The browser enforces every policy it receives. |
| A host or CDN changes the CSS inside the HTML after the build | **The page has no styles**, because the hash no longer matches. |

So this can't simply be switched on for everyone: sites that already send the strict header would lose their styles.

**Ways to send the hash:**

| Way | For | Against |
| --- | --- | --- |
| A header per page, written by the build | Strongest, keeps `frame-ancestors` | The host must support a header per path |
| One header with every page's hash | One rule for the whole site | 1,440 B for 26 pages, and grows with each page |
| A `<meta>` policy in each page | Works on any host | No `frame-ancestors`, and no stricter header may be sent as well |

**Suggested shape, for discussion:** an opt-in build option first, with a size limit and the generated header file beside it. The [styling spec](../specs/04-styling-and-csp.md) defines strict CSP as having no hashes, so adopting this means changing that definition and [0010](../decisions/0010-strict-style-csp.md). The existing `criticalCSS` option does nothing today ([#43](https://github.com/iam-mrkeyboard/pulse-js/issues/43)) and could become that switch.

**Limits:** the network is emulated per request, so connection setup and TCP slow start are not modeled. With a large stylesheet, slow start would reduce the gain. Return visits are the median of 4 loads.

## Bugs found on the way

1. **`List` shows stale rows** ([#106](https://github.com/iam-mrkeyboard/pulse-js/issues/106)). If one update edits a row and also adds or removes another, the edit is not shown. `[a, b]` → `[EDITED, b, c]` renders `a, b, c`. Rows matched at the start or end of the list skip the check for a changed item (`primitives/list.ts`).
2. **Passing a signal to a function passes its value** ([#107](https://github.com/iam-mrkeyboard/pulse-js/issues/107)). `createSelector(selected)` fails: the compiler rewrites it to `createSelector(get_selected())`, which passes the value, and the page throws `fn is not a function`. `createSelector(() => selected())` works.

Known issues also got in the way: #17 (shorthand properties), #51 (dropped statements) and #82 (`List` in `<tbody>`). #82 is fixed since, so the js-framework-benchmark table can be a `.pulse` file.

## What this changes in the research

| Topic | Before | Now |
| --- | --- | --- |
| Counter size target | Under 2.5 KB gzip | Built: 3,372 B, from 5,522 B. The core is 1,629 B of that, so 2.5 KB needs a smaller core or fewer warnings. |
| Reactive core | Spike, expected to cut memory | Built: half the memory per row, but 1,629 B misses the "under 1 KB" goal |
| Order of work | Core first, then size | Direct row code gives the largest gain on create and helps size too |
| First paint | Idea 7, planned for v0.22 | Inlining critical CSS is the largest user-visible gain measured so far, and needs no runtime work |
| Runtime rewrite | Expected to make pages feel faster | Mostly saves JavaScript size, memory and long tasks. Interactions improve by tens of milliseconds on heavy lists. |
| Immutable updates | Not covered | In-place row updates matter for both speed and keeping what the user typed |

## Still to test

- Components nested several levels deep
- A real phone, to check the emulated numbers
- Hydrating nested rows
- Memory and hydration against Solid 2, Vue Vapor and Preact
- Bytes added per extra component: generated code against data
- Navigation: speculation rules against a client router
