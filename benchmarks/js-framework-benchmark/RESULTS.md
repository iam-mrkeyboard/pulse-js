# Sokudo vs js-framework-benchmark (local measurements)

**All numbers below are local measurements on this machine. Nothing is invented or copied from published leaderboards.**

## v0.19 against v0.18 and Solid 2 (2026-12-23)

**Setup.** 2026-12-23, Intel i5-5300U on mains power, Linux, Chrome 159.0.8154.112 headless, [krausest/js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) at `b1b9f73` with its own CPU throttling. Three rounds of 4 runs per test (14 for select), so 12 runs of each (42 for select), all entries in the same run. A test was repeated when other programs were using the processor. Memory is the median of 3 runs. All entries pass the harness's keyed check.

| Test, median ms | Vanilla JS | Sokudo v0.18, by hand | Sokudo v0.19, `.pulse` | Solid 2.0.0-rc.18 | Sokudo v0.19, by hand |
| --- | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 121.8 | 143.8 (1.18×) | 130.1 (1.07×) | 137.6 (1.13×) | 136.7 (1.12×) |
| Replace all rows | 129.0 | 152.0 (1.18×) | 141.7 (1.10×) | 142.2 (1.10×) | 142.1 (1.10×) |
| Update every 10th row | 63.9 | 74.5 (1.17×) | 68.9 (1.08×) | 72.7 (1.14×) | 70.4 (1.10×) |
| Select a row | 15.9 | 18.9 (1.18×) | 16.6 (1.04×) | 17.6 (1.11×) | 15.5 (0.97×) |
| Swap two rows | 78.8 | 89.9 (1.14×) | 90.7 (1.15×) | 89.0 (1.13×) | 88.9 (1.13×) |
| Remove a row | 65.4 | 67.9 (1.04×) | 67.8 (1.04×) | 67.0 (1.02×) | 67.9 (1.04×) |
| Create 10,000 rows | 1268.7 | 1458.2 (1.15×) | 1388.3 (1.09×) | 1365.7 (1.08×) | 1396.2 (1.10×) |
| Append 1,000 rows | 132.4 | 158.6 (1.20×) | 145.9 (1.10×) | 146.0 (1.10×) | 145.6 (1.10×) |
| Clear all rows | 43.0 | 54.8 (1.27×) | 44.8 (1.04×) | 47.0 (1.10×) | 64.0 (1.49×) |
| **Geometric mean** | **1.00×** | **1.17×** | **1.08×** | **1.10×** | **1.12×** |
| Each round alone | 1.00× | 1.19, 1.14, 1.18× | 1.09, 1.06, 1.09× | 1.10, 1.08, 1.12× | 1.14, 1.09, 1.13× |

| | Vanilla JS | Sokudo v0.18, by hand | Sokudo v0.19, `.pulse` | Solid 2.0.0-rc.18 | Sokudo v0.19, by hand |
| --- | ---: | ---: | ---: | ---: | ---: |
| Memory, page ready | 0.57 MB | 0.60 MB | 0.62 MB | 0.74 MB | 0.59 MB |
| Memory, 1,000 rows | 1.86 MB | 2.89 MB | 2.50 MB | 2.91 MB | 2.45 MB |
| Memory, rows cleared | 0.66 MB | 0.81 MB | 0.79 MB | 1.16 MB | 0.81 MB |
| Script, compressed | 2.5 KB | 3.9 KB | 5.5 KB | 20.3 KB | 4.2 KB |

**What it shows.**

- **v0.19 takes about 7% less time than v0.18** (95% range: 6 to 9%). Swapping and removing a row did not change. The other seven tests are 5 to 18% faster.
- **v0.19 and Solid 2 are close.** Sokudo is 2% ahead overall (95% range: 0.4 to 3%).
- **v0.18 had to be written by hand** against the runtime API. Its compiler could not put rows in a `<tbody>` ([#82](https://github.com/iam-mrkeyboard/pulse-js/issues/82)).
- **Clearing rows is 17% slower when the same handwritten code runs on v0.19** (95% range: 7 to 21%). Compiled components are 18% faster at it. The cause is not known yet ([#125](https://github.com/iam-mrkeyboard/pulse-js/issues/125)).
- **Swapping rows spends the most time in our own code compared with vanilla JS**: 7.7 ms, against 6.2 ms in v0.18 and 5.8 ms in Solid 2 ([#124](https://github.com/iam-mrkeyboard/pulse-js/issues/124)).

---

## After v0.16 perf-and-fixes branch (this PR)

| Field | Value |
| --- | --- |
| Machine | Linux box (Africa/Dar_es_Salaam, UTC+3) |
| Browser | Google Chrome 151.0.7922.169 (`/usr/bin/google-chrome`) |
| Runner | js-framework-benchmark `webdriver-ts` / Puppeteer, `--headless true --count 10` |
| CPU iterations | **10** per test |
| Benchmarks | CPU only (`01_`–`09_`); memory/startup not run |
| Frameworks (same run) | vanillajs, solid 1.9.3, vue 3.5.39, pulse 0.16.0 |
| Pulse entry | `frameworks/keyed/pulse` — runtime API |
| Date | 2026-09-24 (evening, post remount-on-identity + rejected clear/merge experiments) |

Compared with the user's afternoon ratios (Chrome 153): create1k **1.14**, select **1.22**, swap **1.32**, create10k **1.20**, clear **1.20**, geom **~1.17**.

### CPU results — median **total** ms (same run)

| Test | vanilla JS | Solid | Vue | Pulse | Pulse / vanilla |
| --- | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 66.2 | 69.3 | 83.9 | 73.4 | **1.11** |
| Replace all rows | 72.0 | 77.2 | 93.4 | 83.1 | 1.15 |
| Update every 10th row | 45.9 | 51.0 | 59.9 | 54.4 | 1.19 |
| Select a row | 10.6 | 12.6 | 13.7 | 12.1 | **1.14** |
| Swap two rows | 51.0 | 59.1 | 62.0 | 57.6 | **1.13** |
| Remove a row | 35.6 | 38.7 | 46.8 | 37.8 | 1.06 |
| Create 10,000 rows | 717.5 | 797.5 | 881.3 | 842.5 | **1.17** |
| Append 1,000 rows | 76.4 | 85.0 | 91.7 | 89.0 | 1.16 |
| Clear all rows | 29.4 | 39.7 | 51.0 | 40.6 | **1.39** |
| **Geom mean vs vanilla** | **1.00** |  |  |  | **1.16** |

### CPU results — median **script** ms

| Test | vanilla JS | Pulse |
| --- | ---: | ---: |
| Create 1,000 rows | 6.0 | 11.2 |
| Replace all rows | 10.4 | 20.6 |
| Update every 10th row | 1.6 | 3.6 |
| Select a row | 1.1 | 2.1 |
| Swap two rows | 0.7 | 3.2 |
| Remove a row | 0.9 | 1.0 |
| Create 10,000 rows | 51.9 | 111.3 |
| Append 1,000 rows | 5.2 | 12.1 |
| Clear all rows | 23.8 | 34.7 |

### Perf experiment keep/reject (measured, count 10)

| Experiment | Result | Evidence |
| --- | --- | --- |
| (a) Clear via `textContent=''` when list owns host | **Rejected** | Clear median total 37.0 ms vs `replaceChildren` 32.9 ms |
| (b) Merge label+select into one `createEffect` | **Rejected** | Select median total 39.5 ms vs two effects 12.0 ms (~3× worse) |
| (c) Remount row when item identity changes under same key | **Kept** | Correctness for immutable plain-object updates; jsfb hot path uses same object refs + signals (no remount) |

Bundle: `dist/main.js` minified **~9.4 KB**.

---

## After LIS + createSelector + shared listener (this round)

| Field | Value |
| --- | --- |
| Machine | Linux box (Africa/Dar_es_Salaam, UTC+3) |
| Browser | Google Chrome 153.0.8010.36 (`/usr/bin/google-chrome-stable`) |
| Runner | js-framework-benchmark `webdriver-ts` / Puppeteer, `--headless true --count 10` |
| CPU iterations | **10** per test |
| Benchmarks | CPU only (`01_`–`09_`) |
| Pulse entry | `frameworks/keyed/pulse` — runtime API (`createSignal` / `batch` / `createEffect` / `createSelector` / keyed `List`) |
| Sokudo version | 0.16.0 + this round's runtime |
| isKeyed | **PASSED** — keyed for run / remove / swap |
| Date | 2026-09-24 (afternoon re-run) |

Vanilla JS was re-run on the **same** runner, Chrome, and flags so the ratios below are comparable. Absolute milliseconds are higher than the morning table (Chrome 153 + this jsfb snapshot); use the ratios.

### CPU results — median **total** ms

| Test | vanilla JS | Pulse | Pulse / vanilla |
| --- | ---: | ---: | ---: |
| Create 1,000 rows | 155.1 | 176.2 | 1.14 |
| Replace all rows | 153.0 | 171.9 | 1.12 |
| Update every 10th row | 79.5 | 91.7 | 1.15 |
| Select a row | 17.8 | 21.8 | 1.22 |
| Swap two rows | 91.5 | 121.0 | **1.32** |
| Remove a row | 80.2 | 84.3 | 1.05 |
| Create 10,000 rows | 1422.2 | 1704.2 | 1.20 |
| Append 1,000 rows | 156.2 | 177.9 | 1.14 |
| Clear all rows | 52.8 | 63.3 | 1.20 |
| **Geom mean vs vanilla** | **1.00** |  | **1.17** |
| Geom mean without swap | 1.00 |  | 1.15 |

### CPU results — median **script** ms

| Test | vanilla JS | Pulse |
| --- | ---: | ---: |
| Create 1,000 rows | 12.8 | 29.1 |
| Replace all rows | 18.3 | 40.7 |
| Update every 10th row | 2.2 | 6.4 |
| Select a row | 1.3 | 3.0 |
| Swap two rows | 1.1 | **6.8** |
| Remove a row | 1.6 | 1.5 |
| Create 10,000 rows | 102.1 | 261.6 |
| Append 1,000 rows | 11.1 | 27.1 |
| Clear all rows | 46.1 | 55.4 |

Swap **script** went from 33.5 ms in the morning to **6.8 ms**. Swap **total** went from 303.6 ms to **121.0 ms** (1.32× vanilla on this runner; morning was 6.3×).

Morning geom mean vs vanilla among the four requested frameworks was **1.39**. This round vs vanilla on the same runner is **1.17** (Solid's morning geom vs vanilla was 1.13).

Bundle: `dist/main.js` minified **8.71 KB** (LIS + `createSelector` + `createRoot`).

Raw JSON: [`results/`](https://github.com/iam-mrkeyboard/pulse-js/tree/v0.19.0/benchmarks/js-framework-benchmark/results) in the v0.19.0 tag.

---

## Morning run (before this round)

The table below is the first local run (Chrome 151, 10 iterations). Pulse ranked 4th of the four requested frameworks; swap caused almost all of that.

| Field | Value |
| --- | --- |
| Machine | Linux box (Africa/Dar_es_Salaam, UTC+3) |
| Browser | Google Chrome 151.0.7922.169 (`/usr/bin/google-chrome-stable`) |
| Runner | js-framework-benchmark `webdriver-ts` / Puppeteer, `--headless true` |
| CPU iterations | **10** per test (default is 15; reduced for wall-clock; labelled) |
| Benchmarks | CPU only (`01_`–`09_`). Memory / startup / size **not run to completion** (stopped after steering request; partial `21_ready-memory` for pulse+solid only — omitted from ranking). |
| Pulse entry | `frameworks/keyed/pulse` — **runtime API fallback** (see below) |
| Sokudo version | 0.16.0 (measured against a 0.15.0-era runtime snapshot — see note) |
| Runtime snapshot | `pulse-runtime/` vendored from the `3770a68`-era tree, before the v0.16.0 host-mode hydration refinements (`ssr-markers`, List/Show host mode). This CPU bench creates rows fresh client-side (no SSR), so host-mode does not affect these numbers. |
| isKeyed | **PASSED** — keyed for run / remove / swap |
| Date | 2026-09-24 |

## Implementation note (compiler vs runtime)

**Shipped bundle uses the Pulse runtime API directly** (`createSignal`, `batch`, `createEffect`, keyed `List`, template clone) in `src/main.js`, **not** a `.pulse` SFC compiled by Pulse’s compiler.

Attempted path: idiomatic `src/App.pulse` → Pulse SFC compiler. That path is **not** what was benchmarked. Failures (evidence in `src/App.compiled.js`; the old `COMPILER_NOTES.md` was removed in December 2026 and is in git history):

1. List-item `class={...}` binding incorrectly hoisted to a top-level effect referencing unbound `row`.
2. List `data-bindings` contained only text nodes (`row.id`, `row.label`) — no `class` attribute binding.
3. No fine-grained nested reactivity for row fields: keyed `List` reuses DOM by key and does not re-invoke children when the same key’s plain object mutates, so “update every 10th” cannot work without per-row signals.
4. Compiler emits absolute `/runtime/*.js` imports unsuitable for a standalone browser bundle without rewrite.

So: **fallback = Pulse runtime API** (same runtime compiled SFCs would call), clearly labelled in source — not hand-rolled vanilla DOM diffing.

## Ranking (4 requested + extras)

Among the **four requested** keyed entries (vanillajs, solid, vue, pulse), by unweighted geometric mean of **total** median ms vs the fastest of those four on each test:

| Rank | Framework | Geom mean (total) |
| --- | --- | --- |
| 1 | vanillajs | 1.00 (baseline among the four*) |
| 2 | solid-v1.9.3 | ~1.13 vs vanillajs geom |
| 3 | vue-v3.5.39 | ~1.22 vs vanillajs geom |
| 4 | **pulse-v0.15.0** | **~1.39 vs vanillajs geom** |

\*Exact geom-vs-fastest across **all six** local entries (including vanillajs-lite + vue-vapor) is in the table below; Pulse ranks **6th of 6** locally (geom **1.453** vs fastest overall = vanillajs-lite).

Among just vanillajs / solid / vue / pulse: **Pulse ranks 4th (last)**.

## CPU results — median **total** ms (include layout/paint)

| framework | create 1k | replace 1k | partial update | select row | swap rows | remove row | create 10k | append 1k | clear rows | geom mean vs fastest |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| vanillajs-lite | 62.3 | 69.4 | 39.1 | 7.8 | 41.4 | 31.2 | 678.7 | 73.2 | 29.0 | **1.004** |
| vanillajs | 62.5 | 67.5 | 38.9 | 8.9 | 48.1 | 31.4 | 712.8 | 76.4 | 29.6 | **1.047** |
| vue-vapor-v3.6.0-rc.5 | 67.2 | 73.0 | 43.3 | 9.3 | 47.7 | 34.1 | 715.6 | 85.0 | 32.1 | **1.116** |
| solid-v1.9.3 | 64.8 | 73.0 | 40.5 | 12.6 | 53.2 | 32.1 | 769.8 | 84.0 | 42.2 | **1.189** |
| vue-v3.5.39 | 75.6 | 82.0 | 47.7 | 11.4 | 48.2 | 39.0 | 823.8 | 88.0 | 47.5 | **1.281** |
| **pulse-v0.15.0** | **70.5** | **78.1** | **42.0** | **11.4** | **303.6** | **33.0** | **843.5** | **80.0** | **38.2** | **1.453** |

## CPU results — median **script** ms (JS time only)

| framework | create 1k | replace 1k | partial update | select row | swap rows | remove row | create 10k | append 1k | clear rows | geom mean vs fastest |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| vanillajs-lite | 3.5 | 8.6 | 1.4 | 0.5 | 0.6 | 0.2 | 33.5 | 3.3 | 22.5 | **1.021** |
| vanillajs | 5.2 | 10.7 | 1.3 | 1.1 | 0.6 | 0.8 | 51.2 | 5.2 | 24.5 | **1.531** |
| vue-vapor-v3.6.0-rc.5 | 8.4 | 13.9 | 2.6 | 1.0 | 1.9 | 0.9 | 69.6 | 10.5 | 26.6 | **2.339** |
| solid-v1.9.3 | 8.4 | 13.8 | 2.8 | 2.9 | 3.1 | 1.1 | 73.6 | 9.1 | 34.8 | **2.873** |
| **pulse-v0.15.0** | **9.7** | **16.0** | **2.9** | **2.8** | **33.5** | **0.6** | **89.6** | **9.6** | **32.5** | **3.719** |
| vue-v3.5.39 | 18.3 | 22.8 | 5.7 | 2.9 | 3.2 | 7.5 | 147.9 | 17.8 | 40.4 | **5.292** |

Raw JSON: [`results/`](https://github.com/iam-mrkeyboard/pulse-js/tree/v0.19.0/benchmarks/js-framework-benchmark/results) in the v0.19.0 tag.

## Weakest tests vs vanillajs / solid (evidence-based)

### 1. Swap rows — **worst by far** (total 303.6 vs vanillajs 48.1 = **6.3×**; script 33.5 vs 0.6 = **~56×**)

**Cause:** `List` reconciles with common-prefix / common-suffix + Map (`pulse-runtime/primitives/list.ts`). Swapping indices 1 and 998 leaves only a 1-element prefix and 1-element suffix, so the middle range is ~997 keys. The algorithm then `insertBefore`s every node in that range even though only two nodes moved.

**Suggestions:**
- Detect pure swaps / moves (or use LIS / longest increasing subsequence keyed reconcile like Solid’s `mapArray`) so a 2-row swap is O(1) DOM moves.
- Short-term bench workaround: special-case swap in the app (manual `insertBefore` of the two `<tr>`s) — not done here; we measured the real `List` path.

### 2. Select row (script 2.8 vs vanillajs 1.1 = **2.4×**; still slightly faster than Solid total)

**Cause:** Each row installs `createEffect(() => { tr.className = selected() === row.id ? "danger" : "" })`. Changing `selected` notifies **all** row effects (O(n)), not just the previously/newly selected rows.

**Suggestions:** Add a `createSelector`-style primitive (Solid), or keep a `selectedEl` ref and toggle two classNames imperatively on click (vanillajs pattern).

### 3. Create 10k / create 1k (script ~1.75–1.9× vanillajs; ~1.15–1.22× Solid)

**Cause:** Per-row work is heavier than vanilla: signal allocation for every label, `createEffect` for label text + selected class, event listeners per row, and List bookkeeping. Not a correctness bug — baseline overhead of the fine-grained model as implemented.

**Suggestions:** Clone a single row template (already done) but attach one delegated click handler on `<tbody>`; consider lazy selected-class updates; pool/reuse label signals more carefully; ensure `batch` covers create paths.

### Honourable mention: clear rows (script 1.33× vanillajs)

List clears via per-node `removeChild` while walking the cache; vanilla can assign `textContent = ""` on tbody. A fast path for empty `each` would help.

## Bundle size (local dist / main)

| framework | JS size (approx) |
| --- | --- |
| pulse | 6.0 KB (`dist/main.js`, minified) |
| vanillajs-lite | 2.3 KB |
| vanillajs | 9.5 KB |
| solid | 11.6 KB |
| vue-vapor | 54 KB |
| vue | 65 KB |

## Memory / startup

**Not completed.** Runner killed after steering request. Partial ready-memory JSON may exist for pulse/solid only; excluded from tables and ranking.
