# Benchmarks: method and results

**Updated** 2027-01-02. Every number here was measured on this project's development machine unless a source is linked. Leaderboard numbers are never copied in as Sokudo results.

## Rules

1. **State the setup.** Every result gives its date, machine, browser or runtime, versions, and how it was run.
2. **Same run, same tools.** Compare frameworks only within one run, built with the same minifier and compression settings, or with each framework's own recommended production build, stated as such.
3. **Report what loses.** A result that makes Sokudo look worse is kept and explained, not dropped.
4. **Medians, after warm-up.** Micro benchmarks report the median of repeated runs after warm-up.
5. **No claims without a check.** Public claims (README, website) must link to a result in this file.

**Machine used below:** Intel Core i5-5300U (2 cores, 4 threads), Linux, Bun 1.4.5, Node for Vite builds, Vite 8.4.4. Compression: gzip level 9 and brotli quality 11 (`node:zlib`).

## Size: a counter in each framework

A button that counts clicks, built for production. Sokudo's counter is `examples/counter` (two buttons plus a derived value), built with `sokudo build`. It also includes the code that hydrates server-rendered HTML. The others render on the client only, so their hydration builds would be larger.

| Framework (version) | Build | Minified | gzip | brotli |
| --- | --- | ---: | ---: | ---: |
| Vanilla JS | Vite 8 | 172 B | 145 B | 87 B |
| **Sokudo** (0.18 + rename) | `sokudo build` (Bun) | 11,754 B | **4,642 B** | **4,116 B** |
| Preact 11.3.0 with hooks | Vite 8 | 12,949 B | 5,441 B | 4,956 B |
| Svelte 5.61.1 | Vite 8 + vite-plugin-svelte 7.3.3 | 27,612 B | 10,905 B | 9,986 B |
| Solid 2.0.5 | Vite 8 + vite-plugin-solid 3.0.0-next.27 | 28,412 B | 11,546 B | 10,581 B |
| Imba 2.0.0-alpha.254 | `imba build --web`, re-minified by Bun | 37,008 B | 12,353 B | 11,157 B |

**What it shows.**

- Sokudo's smallest interactive page is already the smallest of the five frameworks, even though it carries hydration code.
- Solid 2 and Svelte 5 now ship over 10 KB gzip for a counter. Both moved features into the core runtime: async handling and transitions in Solid 2, and the runes runtime in Svelte 5.
- Imba's runtime includes its router and CSS system whether a page uses them or not.

**The same apps built with `Bun.build` instead of Vite:**

| Framework | Vite 8 (Rolldown) gzip | Bun 1.4.5 gzip | Difference |
| --- | ---: | ---: | ---: |
| Preact | 5,441 B | 5,631 B | Bun +3% |
| Solid 2 | 11,546 B | 14,165 B | Bun +23% |
| Svelte 5 | 10,905 B | 22,189 B | Bun +103% |

Bun's tree-shaking kept large parts of Svelte's runtime that Rolldown removed. This matters to Sokudo users who import npm libraries. It is tracked in [big ideas](big-ideas.md#11-watch-buns-bundle-quality) and in the [Bun-versus-Vite research](bun-vs-vite.md).

### A server-rendered page with a counter, against Astro

The page of `examples/counter` (a heading, two buttons, the count and its double), rendered on the server and made interactive in the browser. Astro has no components of its own that run in the browser: a page uses another framework for that, or a script written by hand. Measured on 2026-12-23: all JavaScript that Chrome 159 loads for the page, files and inline scripts, from each framework's production build. In all four, the counter was clicked and counted. All four were compressed with Node's zlib, because tools differ by about 1%: Sokudo's file is 2,924 B with Node, and 2,913 B with Bun, which `sokudo build` uses.

| Page | Minified | gzip | brotli |
| --- | ---: | ---: | ---: |
| Astro 7.5.3, script by hand | 216 B | 155 B | 115 B |
| **Sokudo** (v0.20, not released) | 6,958 B | **2,924 B** | **2,608 B** |
| Astro 7.5.3 with a Svelte 5.63.0 component | 38,869 B | 15,670 B | 14,225 B |
| Astro 7.5.3 with a Solid 2.0.6 component | 78,527 B | 30,214 B | 27,500 B |

- **The script by hand is the smallest, and always will be.** It finds its elements and writes their text itself, which is fine for a counter and gets hard to keep right as a page grows.
- **Astro's Solid integration** loads most of Solid's runtime, 26.6 KB of the 30.2 KB. A Solid page without Astro is smaller, see the table above.
- **A page without interactivity** has no JavaScript in Astro and in Sokudo.

## Size: the whole runtime, by release

Every module and export in one bundle, measured on 2026-12-23, v0.20.3 and v0.20.4 on 2026-12-30, and v0.21 and v0.21.1 on 2027-01-02, with Bun 1.5.0 (`bun benchmarks/runtime-size.ts`).

| Release | Minified | gzip |
| --- | ---: | ---: |
| v0.18.0 | 18,062 B | 7,041 B |
| v0.19 | 22,121 B | 8,660 B |
| v0.20 | 13,447 B | 5,580 B |
| v0.20.3 | 13,576 B | 5,629 B |
| v0.20.4 | 14,242 B | 5,928 B |
| v0.21 | 18,420 B | 7,517 B |
| v0.21.1 | 18,468 B | 7,536 B |

The new reactive core and List are larger. Pages load less, because they no longer carry code that interprets the markup: `examples/counter`'s page went from 4,657 to 3,432 B gzip.

In v0.20 the islands loader, helpers and options that nothing used are gone, `hydrate` uses the same code as a component inside a page, warnings for developers stay in development, and a page listens only for its own events ([#96](https://github.com/iam-mrkeyboard/pulse-js/issues/96)). `examples/counter`'s page is 2,913 B gzip (6,958 B minified). Shorter names for internal properties and terser were measured again: 2.5% and 2% less, not worth another build step.

v0.20.4 adds 299 B gzip, for objects and arrays in `class` and `style` ([#70](https://github.com/iam-mrkeyboard/pulse-js/issues/70), [#198](https://github.com/iam-mrkeyboard/pulse-js/issues/198)) and for hidden parts that wait ([#189](https://github.com/iam-mrkeyboard/pulse-js/issues/189)). `examples/counter`'s page uses neither, and is 2,934 B gzip (6,961 B minified), 21 B more.

v0.21 adds 1,589 B gzip, for changes inside objects, effects that compare what they read, `when` and shared state ([review](../reviews/0.21.0.md#size)). A page loads only the parts that it uses: `examples/counter`'s page is 2,895 B gzip, 39 B less.

v0.21.1 adds 19 B gzip, and the counter page became 10 B smaller ([review](../reviews/0.21.1.md#size)).

## Size: runtime modules

Each module bundled alone with `Bun.build --minify`:

| Module | Minified | gzip | Ships on |
| --- | ---: | ---: | --- |
| Sokudo `core`, all exports | 1,644 B | 789 B | Every interactive page |
| Sokudo `core`: `createSignal`, `createEffect`, `createMemo` only | 737 B | 406 B | — |
| Sokudo `dom` | 10,474 B | 4,267 B | Every interactive page |
| Sokudo `list` | 5,931 B | 2,709 B | Pages with `<List>` |
| Sokudo `show` | 1,777 B | 821 B | Pages with `<Show>` |
| Sokudo `hydration`, `hydrate()` only | 1,809 B | 914 B | Every interactive page |
| alien-signals 3.2.1, all exports | 5,525 B | 1,935 B | (reference) |
| @preact/signals-core 1.15.0, all exports | 6,757 B | 2,470 B | (reference) |
| Preact 11.3.0 core, all exports | 12,109 B | 5,077 B | (reference) |

**Where the counter's 4.6 KB goes.** The reactive core is under 1 KB. Most of the page is `dom.ts`: one `mountPrimitives` function that contains the List, Show, component-placeholder and hydration-adoption paths. It ships whole even on a page with no List, Show or child component. The counter bundle also contains the dead islands loader (`hydrateAll`, which runs on every page) and about ten development warning strings.

**Quick experiment on the shipped counter bundle (no source changes):**

| Change | gzip | Saving |
| --- | ---: | ---: |
| As shipped (Bun minify) | 4,642 B | — |
| terser, 3 compress passes | 4,354 B | −6% |
| terser + drop `console.*` in production | 4,072 B | −12% |

The structural fix (compile only the paths a page uses) is larger and is described in [performance techniques](performance-techniques.md#size).

## js-framework-benchmark

Sokudo has a keyed entry in `benchmarks/js-framework-benchmark` for [krausest/js-framework-benchmark](https://github.com/krausest/js-framework-benchmark).

### v0.22 against v0.21.1, Solid 2, Svelte 5 and Astro

**Setup.** 2027-01-02, in the evening, the same machine, browser, harness, entries and versions as [v0.21.1 below](#v0211-against-v021-solid-2-svelte-5-and-astro), on mains power. Three rounds of 5 runs per test (15 for select), in an order that changes with every test and round. A second, identical copy of v0.22 ran along, to show how exact the run is. No run failed. Another Chrome window was open, and idle.

| Test, median ms | Vanilla JS | Sokudo v0.22 | v0.22, identical copy | Sokudo v0.21.1 | Solid 2.0.6 | Svelte 5.64.0 | Astro 7.5.8, script by hand |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 120.9 | 125.2 (1.04×) | 124.5 (1.03×) | 127.2 (1.05×) | 131.2 (1.09×) | 135.4 (1.12×) | 124.7 (1.03×) |
| Replace all rows | 127.4 | 131.2 (1.03×) | 132.2 (1.04×) | 131.6 (1.03×) | 143.9 (1.13×) | 152.1 (1.19×) | 130.5 (1.02×) |
| Update every 10th row | 62.7 | 65.1 (1.04×) | 66.2 (1.06×) | 66.0 (1.05×) | 69.5 (1.11×) | 72.3 (1.15×) | 66.1 (1.05×) |
| Select a row | 15.9 | 17.1 (1.08×) | 17.2 (1.08×) | 17.2 (1.08×) | 17.1 (1.08×) | 28.1 (1.77×) | 15.0 (0.94×) |
| Swap two rows | 73.1 | 76.6 (1.05×) | 76.1 (1.04×) | 78.0 (1.07×) | 79.9 (1.09×) | 84.5 (1.16×) | 72.3 (0.99×) |
| Remove a row | 63.0 | 64.7 (1.03×) | 63.1 (1.00×) | 65.4 (1.04×) | 66.7 (1.06×) | 68.4 (1.09×) | 63.1 (1.00×) |
| Create 10,000 rows | 1229.4 | 1280.8 (1.04×) | 1284.7 (1.04×) | 1270.6 (1.03×) | 1337.5 (1.09×) | 1367.6 (1.11×) | 1252.1 (1.02×) |
| Append 1,000 rows | 128.9 | 133.4 (1.03×) | 136.6 (1.06×) | 137.1 (1.06×) | 142.2 (1.10×) | 148.2 (1.15×) | 135.1 (1.05×) |
| Clear all rows | 41.5 | 44.4 (1.07×) | 44.2 (1.07×) | 44.7 (1.08×) | 47.6 (1.15×) | 50.1 (1.21×) | 42.7 (1.03×) |
| **Geometric mean** | **1.00×** | **1.04×** | **1.05×** | **1.06×** | **1.10×** | **1.20×** | **1.01×** |
| Each round alone | 1.00× | 1.03, 1.04, 1.04× | 1.04, 1.05, 1.05× | 1.04, 1.05, 1.06× | 1.08, 1.11, 1.09× | 1.19, 1.21, 1.20× | 1.03, 1.01, 1.02× |

Both copies of v0.22 together, which is 30 runs per test and 90 for select, are at **1.05×** (95% range: 1.04 to 1.06×). That is the number to use for v0.22.

| Median of 3 runs | Vanilla JS | Sokudo v0.22 | Sokudo v0.21.1 |
| --- | ---: | ---: | ---: |
| Memory, page ready | 0.57 MB | 0.55 MB | 0.60 MB |
| Memory, 1,000 rows | 1.86 MB | 2.11 MB | 2.11 MB |
| Memory, rows cleared | 0.66 MB | 0.75 MB | 0.75 MB |

**What it shows.**

- **v0.22 is as fast as v0.21.1.** It was 0.8% faster in this run (95% range: 0.1 to 1.7%), but nothing in v0.22 was made to be faster, so do not count on it. With both copies together, no test is more than 1.0% slower or 2.2% faster.
- **Compare versions only within a run.** v0.21.1 was at 1.04× this afternoon and is at 1.06× here, with the same code.
- **Solid 2 takes 5% more time than Sokudo** (95% range: 4 to 6%).
- **Svelte takes 15% more time than Sokudo** (95% range: 14 to 16%). Selecting a row alone is more than a third of that.
- **The script by hand of Astro's entry is ahead of Sokudo**, by 3% (95% range: 2 to 4%).

### v0.21.1 against v0.21, Solid 2, Svelte 5 and Astro

**Setup.** 2027-01-02, in the afternoon, the same machine, browser, harness, entries and versions as [v0.21 below](#v021-against-v0204-solid-2-svelte-5-and-astro), on mains power. Three rounds of 5 runs per test (15 for select), in an order that changes with every test and round. A second, identical copy of v0.21.1 ran along, to show how exact the run is. No run failed. A first try stopped after 10 results, and none of them is used.

| Test, median ms | Vanilla JS | Sokudo v0.21.1 | v0.21.1, identical copy | Sokudo v0.21 | Solid 2.0.6 | Svelte 5.64.0 | Astro 7.5.8, script by hand |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 121.1 | 121.8 (1.01×) | 121.6 (1.00×) | 122.7 (1.01×) | 128.2 (1.06×) | 134.2 (1.11×) | 122.0 (1.01×) |
| Replace all rows | 126.7 | 131.3 (1.04×) | 132.2 (1.04×) | 130.9 (1.03×) | 140.0 (1.10×) | 159.0 (1.25×) | 130.5 (1.03×) |
| Update every 10th row | 61.7 | 66.2 (1.07×) | 65.3 (1.06×) | 64.8 (1.05×) | 67.9 (1.10×) | 70.9 (1.15×) | 66.3 (1.07×) |
| Select a row | 15.5 | 16.6 (1.07×) | 16.6 (1.07×) | 16.9 (1.09×) | 16.4 (1.06×) | 27.5 (1.77×) | 14.3 (0.92×) |
| Swap two rows | 72.0 | 75.9 (1.05×) | 75.5 (1.05×) | 75.8 (1.05×) | 79.5 (1.10×) | 81.3 (1.13×) | 71.6 (0.99×) |
| Remove a row | 62.9 | 63.1 (1.00×) | 63.0 (1.00×) | 64.0 (1.02×) | 66.9 (1.06×) | 67.4 (1.07×) | 61.8 (0.98×) |
| Create 10,000 rows | 1229.4 | 1258.0 (1.02×) | 1263.1 (1.03×) | 1255.8 (1.02×) | 1313.8 (1.07×) | 1378.8 (1.12×) | 1245.9 (1.01×) |
| Append 1,000 rows | 129.0 | 134.0 (1.04×) | 133.9 (1.04×) | 132.2 (1.02×) | 140.8 (1.09×) | 147.1 (1.14×) | 133.6 (1.04×) |
| Clear all rows | 42.1 | 44.1 (1.05×) | 43.1 (1.02×) | 42.8 (1.02×) | 47.2 (1.12×) | 49.4 (1.17×) | 42.7 (1.01×) |
| **Geometric mean** | **1.00×** | **1.04×** | **1.03×** | **1.04×** | **1.09×** | **1.20×** | **1.01×** |
| Each round alone | 1.00× | 1.04, 1.04, 1.04× | 1.04, 1.03, 1.03× | 1.03, 1.03, 1.03× | 1.09, 1.07, 1.09× | 1.20, 1.19, 1.21× | 1.00, 1.00, 1.01× |

Both copies of v0.21.1 together, which is 30 runs per test and 90 for select, are at **1.04×** (95% range: 1.03 to 1.04×). That is the number to use for v0.21.1.

| Median of 3 runs | Vanilla JS | Sokudo v0.21.1 | Sokudo v0.21 |
| --- | ---: | ---: | ---: |
| Memory, page ready | 0.57 MB | 0.60 MB | 0.60 MB |
| Memory, 1,000 rows | 1.86 MB | 2.12 MB | 2.11 MB |
| Memory, rows cleared | 0.65 MB | 0.75 MB | 0.75 MB |

**What it shows.**

- **v0.21.1 is as fast as v0.21:** 0.1% apart (95% range: 0.6% faster to 1.0% slower). With both copies together, no test is more than 1.8% apart.
- **v0.21.1 did not make anything faster.** v0.21 was at 1.06× this morning, and is at 1.04× in this run. The laptop was calmer, and the two identical copies are 0.4% apart, against 2% this morning.
- **Solid 2 takes 5% more time than Sokudo** (95% range: 4 to 5%), and more in every round.
- **Svelte takes 16% more time than Sokudo** (95% range: 15 to 17%).
- **The script by hand of Astro's entry is ahead of Sokudo**, by 3% (95% range: 2 to 4%).

### v0.21 against v0.20.4, Solid 2, Svelte 5 and Astro

**Setup.** 2027-01-02, the same machine, browser, harness and entries as [below](#v020-against-v019-solid-2-svelte-5-and-astro), with newer versions of Svelte and Astro, on mains power. Sokudo's entry is the same component, written with a plain `let`. Three rounds of 5 runs per test (15 for select), in an order that changes with every test and round. A second, identical copy of v0.21 ran along, to show how exact the run is. No run failed.

| Test, median ms | Vanilla JS | Sokudo v0.21 | v0.21, identical copy | Sokudo v0.20.4 | Solid 2.0.6 | Svelte 5.64.0 | Astro 7.5.8, script by hand |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 129.5 | 129.8 (1.00×) | 127.3 (0.98×) | 133.7 (1.03×) | 137.2 (1.06×) | 147.6 (1.14×) | 133.9 (1.03×) |
| Replace all rows | 136.4 | 143.2 (1.05×) | 142.5 (1.04×) | 150.3 (1.10×) | 153.8 (1.13×) | 164.6 (1.21×) | 141.2 (1.04×) |
| Update every 10th row | 66.0 | 78.2 (1.18×) | 69.9 (1.06×) | 75.6 (1.15×) | 77.9 (1.18×) | 80.5 (1.22×) | 74.5 (1.13×) |
| Select a row | 15.8 | 18.6 (1.18×) | 18.0 (1.14×) | 17.7 (1.12×) | 18.5 (1.17×) | 30.8 (1.95×) | 14.9 (0.94×) |
| Swap two rows | 81.3 | 85.4 (1.05×) | 84.3 (1.04×) | 88.3 (1.09×) | 88.7 (1.09×) | 93.0 (1.14×) | 84.6 (1.04×) |
| Remove a row | 68.8 | 69.0 (1.00×) | 67.8 (0.99×) | 74.3 (1.08×) | 73.4 (1.07×) | 73.5 (1.07×) | 70.3 (1.02×) |
| Create 10,000 rows | 1334.9 | 1406.1 (1.05×) | 1361.7 (1.02×) | 1468.9 (1.10×) | 1447.5 (1.08×) | 1493.4 (1.12×) | 1362.3 (1.02×) |
| Append 1,000 rows | 146.6 | 145.8 (0.99×) | 139.5 (0.95×) | 149.5 (1.02×) | 155.2 (1.06×) | 161.0 (1.10×) | 136.7 (0.93×) |
| Clear all rows | 42.3 | 45.9 (1.09×) | 49.4 (1.17×) | 43.6 (1.03×) | 50.3 (1.19×) | 52.1 (1.23×) | 42.7 (1.01×) |
| **Geometric mean** | **1.00×** | **1.07×** | **1.04×** | **1.08×** | **1.11×** | **1.22×** | **1.02×** |
| Each round alone | 1.00× | 1.04, 1.09, 1.07× | 1.04, 1.05, 1.02× | 1.08, 1.09, 1.08× | 1.10, 1.11, 1.12× | 1.19, 1.23, 1.23× | 1.01, 1.02, 1.02× |

Both copies of v0.21 together, which is 30 runs per test and 90 for select, are at **1.06×** (95% range: 1.04 to 1.08×). That is the number to use for v0.21.

| Median of 3 runs | Vanilla JS | Sokudo v0.21 | Sokudo v0.20.4 |
| --- | ---: | ---: | ---: |
| Memory, page ready | 0.55 MB | 0.60 MB | 0.54 MB |
| Memory, 1,000 rows | 1.86 MB | 2.12 MB | 2.50 MB |
| Memory, rows cleared | 0.65 MB | 0.75 MB | 0.78 MB |

**What it shows.**

- **v0.21 is a little faster than v0.20.4:** 2% (95% range: 1 to 4%), and ahead in every round. Lists use 15% less memory.
- **Chance is still 2%.** The two identical copies are that far apart, and 11% in one test, for updating every 10th row. Do not read a difference of a few percent in one row of the table as a result.
- **Clearing rows is probably a little slower than in v0.20.4.** In this run it looked 5% and 13% slower in the two copies. Measured alone, 180 times for v0.21 and 90 times for v0.20.4, it is 4% slower, which is 1.7 ms. How sure that is depends on the way to calculate it: 2% faster to 8% slower with every run counted alone, and 0 to 6% slower with every round counted as one. Measured inside one page, without the time that Chrome takes to send the click, v0.21 is not slower: 7.3 and 7.4 ms, against 7.5 for v0.20.4 and 7.1 for plain JavaScript.
- **Solid 2 takes 5% more time than Sokudo** (95% range: 4 to 8%), and more in every round.
- **Svelte takes 16% more time than Sokudo** (95% range: 13 to 18%).
- **The script by hand of Astro's entry is ahead of Sokudo**, by 4% (95% range: 2 to 6%).

### v0.20.4 against v0.20.3, Solid 2, Svelte 5 and Astro

**Setup.** 2026-12-30, the same machine, browser, harness and entries as [below](#v020-against-v019-solid-2-svelte-5-and-astro), with newer versions of Svelte and Astro, on mains power. Three rounds of 5 runs per test (15 for select), in an order that changes with every test and round. A second, identical copy of v0.20.4 ran along, to show how exact the run is. Other programs used about a third of a processor core all the time, and a web browser was open during parts of rounds 2 and 3. Round 1 and the first 11 tests of round 2 ran on battery at first. They are not used, and were repeated on mains: on battery, the two copies differed by up to 36% in one test.

| Test, median ms | Vanilla JS | Sokudo v0.20.4 | v0.20.4, identical copy | Sokudo v0.20.3 | Solid 2.0.6 | Svelte 5.63.1 | Astro 7.5.5, script by hand |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 137.2 | 143.9 (1.05×) | 149.5 (1.09×) | 147.0 (1.07×) | 161.1 (1.17×) | 147.0 (1.07×) | 139.5 (1.02×) |
| Replace all rows | 151.9 | 150.2 (0.99×) | 166.3 (1.09×) | 149.8 (0.99×) | 162.5 (1.07×) | 168.7 (1.11×) | 142.8 (0.94×) |
| Update every 10th row | 72.2 | 75.8 (1.05×) | 76.1 (1.05×) | 78.3 (1.08×) | 79.5 (1.10×) | 82.8 (1.15×) | 74.9 (1.04×) |
| Select a row | 17.4 | 17.8 (1.02×) | 17.8 (1.02×) | 18.4 (1.06×) | 19.2 (1.10×) | 32.6 (1.87×) | 16.3 (0.94×) |
| Swap two rows | 82.0 | 96.4 (1.18×) | 88.8 (1.08×) | 93.0 (1.13×) | 90.8 (1.11×) | 99.5 (1.21×) | 100.4 (1.22×) |
| Remove a row | 70.8 | 76.1 (1.07×) | 75.9 (1.07×) | 73.4 (1.04×) | 82.9 (1.17×) | 78.8 (1.11×) | 68.7 (0.97×) |
| Create 10,000 rows | 1406.5 | 1602.1 (1.14×) | 1545.8 (1.10×) | 1538.9 (1.09×) | 1543.7 (1.10×) | 1616.8 (1.15×) | 1429.8 (1.02×) |
| Append 1,000 rows | 140.5 | 161.2 (1.15×) | 168.6 (1.20×) | 155.1 (1.10×) | 165.9 (1.18×) | 171.0 (1.22×) | 154.6 (1.10×) |
| Clear all rows | 50.3 | 48.3 (0.96×) | 50.9 (1.01×) | 48.5 (0.96×) | 54.4 (1.08×) | 53.1 (1.06×) | 47.0 (0.93×) |
| **Geometric mean** | **1.00×** | **1.07×** | **1.08×** | **1.06×** | **1.12×** | **1.20×** | **1.02×** |
| Each round alone | 1.00× | 1.06, 1.10, 1.09× | 1.06, 1.11, 1.09× | 1.05, 1.09, 1.11× | 1.07, 1.19, 1.13× | 1.18, 1.27, 1.19× | 1.04, 1.06, 0.99× |

| Median of 3 runs | Vanilla JS | Sokudo v0.20.4 | Sokudo v0.20.3 |
| --- | ---: | ---: | ---: |
| Memory, page ready | 0.52 MB | 0.60 MB | 0.54 MB |
| Memory, 1,000 rows | 1.86 MB | 2.50 MB | 2.50 MB |
| Memory, rows cleared | 0.66 MB | 0.77 MB | 0.78 MB |

**What it shows.**

- **v0.20.4 is level with v0.20.3.** They are 0.7% apart (95% range: v0.20.3 is 4% faster to 3% slower), and the two identical copies are 1.4% apart.
- **This run is less exact than the one of v0.20.3.** The identical copies differ by up to 11% in one test, for replacing all rows. Do not read a difference of a few percent in one row of the table as a result.
- **A longer test of only the two versions is more exact.** Same day, same file, mains power, taking turns, 30 runs per test and 90 for selecting a row. v0.20.4 against v0.20.3: create −1.0%, update −0.5%, select −1.1%, swap +0.9%, remove 0.0%, create 10,000 0.0%, append −0.5%. Replacing (+5.3%) and clearing (+4.1%) looked slower at first, and were measured again with 90 runs each: +0.2% and −0.2%.
- **Solid 2 takes 5% more time than Sokudo** (95% range: 1 to 8%), and more in every round. Against the identical copy it is 4%.
- **Svelte takes 12% more time than Sokudo** (95% range: 9 to 16%).
- **The script by hand of Astro's entry is ahead of Sokudo**, by about 5% (95% range: 1 to 8%).

### v0.20.3 against v0.20.2, Solid 2, Svelte 5 and Astro

**Setup.** 2026-12-29, the same machine, browser, harness and entries as [below](#v020-against-v019-solid-2-svelte-5-and-astro), on mains power. Three rounds of 5 runs per test (15 for select), in an order that changes with every test and round. One other program used about a third of a processor core all the time. No run failed. Memory was not measured again.

| Test, median ms | Vanilla JS | Sokudo v0.20.3 | Sokudo v0.20.2 | Solid 2.0.6 | Svelte 5.63.0 | Astro 7.5.3, script by hand |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 126.9 | 132.1 (1.04×) | 135.2 (1.07×) | 137.9 (1.09×) | 145.4 (1.15×) | 133.7 (1.05×) |
| Replace all rows | 136.6 | 149.4 (1.09×) | 147.5 (1.08×) | 154.2 (1.13×) | 159.4 (1.17×) | 139.8 (1.02×) |
| Update every 10th row | 68.3 | 73.6 (1.08×) | 71.6 (1.05×) | 74.8 (1.10×) | 78.6 (1.15×) | 71.4 (1.05×) |
| Select a row | 16.6 | 17.5 (1.05×) | 16.9 (1.02×) | 18.1 (1.09×) | 29.5 (1.78×) | 15.2 (0.92×) |
| Swap two rows | 79.0 | 83.4 (1.06×) | 82.3 (1.04×) | 86.4 (1.09×) | 89.7 (1.14×) | 76.1 (0.96×) |
| Remove a row | 67.1 | 71.6 (1.07×) | 73.3 (1.09×) | 72.0 (1.07×) | 73.6 (1.10×) | 67.4 (1.00×) |
| Create 10,000 rows | 1329.1 | 1451.3 (1.09×) | 1453.7 (1.09×) | 1428.2 (1.07×) | 1494.9 (1.12×) | 1349.9 (1.02×) |
| Append 1,000 rows | 140.1 | 152.6 (1.09×) | 155.1 (1.11×) | 152.3 (1.09×) | 162.8 (1.16×) | 141.7 (1.01×) |
| Clear all rows | 46.1 | 45.9 (1.00×) | 46.5 (1.01×) | 52.0 (1.13×) | 52.6 (1.14×) | 46.1 (1.00×) |
| **Geometric mean** | **1.00×** | **1.06×** | **1.06×** | **1.10×** | **1.20×** | **1.00×** |
| Each round alone | 1.00× | 1.09, 1.06, 1.06× | 1.07, 1.05, 1.07× | 1.11, 1.09, 1.11× | 1.23, 1.19, 1.21× | 1.00, 1.01, 1.01× |

**What it shows.**

- **v0.20.3 is as fast as v0.20.2.** Their file for this benchmark is the same, byte for byte, so this also shows how exact the run is: 0.1% apart overall, and up to 4% in one test.
- **Sokudo is a little ahead of Solid 2**, by 3% (95% range: 1.7 to 4.6%), and in every round. Creating 10,000 rows is 1.6% faster in Solid.
- **Svelte takes 13% more time than Sokudo** (95% range: 11 to 14%).
- **1.05× in v0.20 and 1.06× here is not a difference.** The code is the same, and Solid moved in the same way, from 1.08× to 1.10×.

### v0.20 against v0.19, Solid 2, Svelte 5 and Astro

**Setup.** 2026-12-23, Intel i5-5300U on mains power, Linux, Chrome 159.0.8154.112 headless, [krausest/js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) at `b1b9f73` with its own CPU throttling. Three rounds of 5 runs per test (15 for select), so 15 runs of each (45 for select), in an order that changes with every test and round. A run started only when the processor was idle. Memory is the median of 3 runs. All entries pass the harness's keyed check. The entries of Solid, Svelte and Astro are the official ones with newer versions.

| Test, median ms | Vanilla JS | Sokudo v0.20 | Sokudo v0.19 | Solid 2.0.6 | Svelte 5.63.0 | Astro 7.5.3, script by hand |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 120.7 | 126.2 (1.05×) | 127.5 (1.06×) | 131.2 (1.09×) | 137.3 (1.14×) | 121.8 (1.01×) |
| Replace all rows | 128.6 | 137.1 (1.07×) | 138.6 (1.08×) | 141.9 (1.10×) | 154.8 (1.20×) | 133.2 (1.04×) |
| Update every 10th row | 63.6 | 65.9 (1.04×) | 68.1 (1.07×) | 67.6 (1.06×) | 71.3 (1.12×) | 65.2 (1.03×) |
| Select a row | 15.2 | 15.8 (1.04×) | 15.5 (1.02×) | 16.6 (1.09×) | 27.4 (1.80×) | 14.1 (0.93×) |
| Swap two rows | 72.7 | 78.8 (1.08×) | 84.2 (1.16×) | 79.4 (1.09×) | 83.3 (1.15×) | 72.2 (0.99×) |
| Remove a row | 63.9 | 66.1 (1.03×) | 65.6 (1.03×) | 66.9 (1.05×) | 67.6 (1.06×) | 62.5 (0.98×) |
| Create 10,000 rows | 1226.2 | 1314.6 (1.07×) | 1332.1 (1.09×) | 1319.4 (1.08×) | 1372.3 (1.12×) | 1260.3 (1.03×) |
| Append 1,000 rows | 129.6 | 142.8 (1.10×) | 143.2 (1.10×) | 143.3 (1.11×) | 151.3 (1.17×) | 134.4 (1.04×) |
| Clear all rows | 43.9 | 43.6 (0.99×) | 45.2 (1.03×) | 46.8 (1.07×) | 50.3 (1.15×) | 42.0 (0.96×) |
| **Geometric mean** | **1.00×** | **1.05×** | **1.07×** | **1.08×** | **1.20×** | **1.00×** |
| Each round alone | 1.00× | 1.06, 1.06, 1.05× | 1.08, 1.06, 1.08× | 1.09, 1.09, 1.08× | 1.20, 1.20, 1.20× | 1.00, 1.01, 0.99× |

| | Vanilla JS | Sokudo v0.20 | Sokudo v0.19 | Solid 2.0.6 | Svelte 5.63.0 | Astro 7.5.3, script by hand |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Memory, page ready | 0.57 MB | 0.54 MB | 0.62 MB | 0.68 MB | 0.67 MB | 0.50 MB |
| Memory, 1,000 rows | 1.86 MB | 2.50 MB | 2.51 MB | 2.89 MB | 3.14 MB | 1.72 MB |
| Memory, rows cleared | 0.66 MB | 0.78 MB | 0.79 MB | 1.17 MB | 1.10 MB | 0.63 MB |
| Script, compressed | 2.5 KB | 4.8 KB | 5.5 KB | 19.8 KB | 13.1 KB | 1.0 KB |

**What it shows.**

- **No test is more than 5% slower than in v0.19.** The largest is selecting a row: 0.3 ms or 2%, and it can be chance (95% range: 1% faster to 7% slower).
- **Swapping two rows takes 6% less time** (95% range: 2 to 10%). Our own code went from 8.1 to 2.9 ms ([#124](https://github.com/iam-mrkeyboard/pulse-js/issues/124)). The rest is Chrome's layout and painting. The other eight tests do not show a clear difference.
- **Overall v0.20 is at least as fast as v0.19.** It measured 1.6% ahead (95% range: 0.1 to 3%), but in the second round the two were equal.
- **Sokudo is a little ahead of Solid 2**, by 2.7% (95% range: 1.4 to 3.9%), and in every round.
- **Svelte takes 14% more time than Sokudo.** Without selecting a row, where it is furthest behind, it is 8%.
- **Astro's entry is not made with a framework.** Astro has no components of its own that run in the browser, so the entry creates and moves its rows with plain JavaScript in a `<script>` tag. The harness marks it with [#772](https://github.com/krausest/js-framework-benchmark/issues/772), [#801](https://github.com/krausest/js-framework-benchmark/issues/801) and [#1139](https://github.com/krausest/js-framework-benchmark/issues/1139). Interactive parts of a real Astro site use another framework, such as Solid or Svelte.

Five runs of "create 10,000 rows" stopped because the harness could not read Chrome's recording. They gave no numbers and were repeated.

The same comparison on a shared cloud machine was not usable: two identical copies of v0.19 differed by up to 9%.

### v0.19 against v0.18 and Solid 2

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
- **Clearing rows was 17% slower when the same handwritten code ran on v0.19** (95% range: 7 to 21%). Compiled components were 18% faster at it. **Fixed for v0.20** ([#125](https://github.com/iam-mrkeyboard/pulse-js/issues/125)). Every effect called `unlink` after each run, nearly always with nothing to unsubscribe. V8 compiled the function for that case alone, and dropped the compiled code when the first row was cleared. Now it is only called when there is something to do. The same test afterwards, 20 runs each in alternating order: v0.18 60.4 ms, v0.19 65.0 ms, v0.20 47.4 ms.
- **Most of the time to clear rows is Chrome's.** `replaceChildren` takes 40 to 49 ms of it, and differs by up to 10 ms between runs of the same page. Compare entries in alternating order, and not from one round.
- **Swapping rows spent the most time in our own code compared with vanilla JS**: 7.7 ms, against 6.2 ms in v0.18 and 5.8 ms in Solid 2. **Fixed for v0.20** ([#124](https://github.com/iam-mrkeyboard/pulse-js/issues/124)): `List` recognizes two rows that trade places. In the same test, 12 runs each in alternating order, script time went from 8.2 to 3.3 ms.

Summarize the raw results of any run with `bun benchmarks/js-framework-benchmark/summary.ts <results folder> …`.

### Earlier runs

| Run | Result |
| --- | --- |
| 2026-09-24, Chrome 151 headless, count 10, 9 CPU tests, v0.16 with vanillajs, Solid 1.9.3 and Vue | Sokudo geometric mean **1.16×** vanilla. Solid 1.9.3 **1.13×** in the same run. |

**Still to do.** The folder still holds the old copy of the runtime, which nothing uses now ([#23](https://github.com/iam-mrkeyboard/pulse-js/issues/23)). A later run should add Preact 11 with signals and Vue 3.6 Vapor.

### What the benchmark's results and issues teach

Studied 2026-12-19 from the benchmark's [README](https://github.com/krausest/js-framework-benchmark), its rule issues, and the results data behind the [current snapshot](https://krausest.github.io/js-framework-benchmark/current.html) (`webdriver-ts-results/src/results.ts`, 222 keyed entries).

**How to read the numbers below.** The ratios are an unweighted geometric mean of each entry's median duration on the nine CPU tests, divided by vanillajs. The official table uses a *weighted* geometric mean against the fastest entry. Its weights are 1 / (90th-percentile slowdown) per test, so select row (0.19) and swap rows (0.13) count least ([wiki](https://github.com/krausest/js-framework-benchmark/wiki/Computation-of-the-weighted-geometric-mean)). The snapshot may mix browser versions. The ranks are therefore close to, but not the same as, the official page.

**The rules, and the notes an entry gets for breaking them:**

| Rule or note | What it marks | Effect |
| --- | --- | --- |
| [#634](https://github.com/krausest/js-framework-benchmark/issues/634) | HTML differs from vanillajs, including `aria-hidden` | Error |
| [#694](https://github.com/krausest/js-framework-benchmark/issues/694) | Fails `npm run isKeyed`; swap must move the two existing rows, not recreate them | Error |
| Non-keyed | Non-keyed entries were retired with the Chrome 156 run (2026-10-26) | Not accepted |
| [#772](https://github.com/krausest/js-framework-benchmark/issues/772) | Manual DOM manipulation in the entry's own code | Note |
| [#796](https://github.com/krausest/js-framework-benchmark/issues/796) | `requestAnimationFrame` in client code, especially for some operations only | Note, or cheating |
| [#800](https://github.com/krausest/js-framework-benchmark/issues/800) | Selection stored as a flag on each row instead of one id in state | Note |
| [#801](https://github.com/krausest/js-framework-benchmark/issues/801) | Explicit event delegation in the entry's code. A framework doing it internally is fine. | Note |
| [#1139](https://github.com/krausest/js-framework-benchmark/issues/1139) | Fails a strict CSP. The server sends `Content-Security-Policy: default-src 'self'; report-uri /csp` ([server code](https://github.com/krausest/js-framework-benchmark/blob/master/server/src/static/staticRouter.ts)). Checked with `npm run checkCSP keyed/<name>`. | Note |
| [#1261](https://github.com/krausest/js-framework-benchmark/issues/1261) | Manual caching of DOM or virtual DOM nodes | Note |
| "Please don't over-optimize" | The README asks for the framework's idiomatic style | Review |

**What the results show:**

- **The very top is vanillajs-style code.** Of the 10 fastest entries, 9 carry note #772. Of the 20 fastest, 15 carry #772 and 6 carry #801. Only three of the top 20 have no notes at all: thane, solarite and mikado, at 1.00–1.04× vanilla.
- **Fine-grained, compiled frameworks lead among idiomatic entries.**

  | Entry | CPU × vanilla | Memory × vanilla | Compressed size | First paint (ms) |
  | --- | ---: | ---: | ---: | ---: |
  | vanillajs (reference) | 1.00 | 1.00 | 2.5 KB | 58.7 |
  | mikado 0.8 | 1.04 | 1.17 | 4.9 KB | 50.6 |
  | Vue Vapor 3.6 RC | 1.08 | 1.60 | 18.7 KB | 85.1 |
  | Inferno 10 | 1.09 | 1.30 | 9.3 KB | 67.7 |
  | Solid 1.9.3 | 1.12 | 1.26 | 4.5 KB | 47.5 |
  | ivi 5 | 1.13 | 1.22 | 4.0 KB | 48.4 |
  | Solid 2.0 RC | 1.13 | 1.56 | 20.3 KB | 86.6 |
  | Svelte 5.42 | 1.20 | 1.45 | 9.7 KB | 61.8 |
  | Preact 11 with signals | 1.36 | 3.65 | 8.3 KB | 52.0 |
  | React 19 hooks | 1.81 | 2.54 | — | — |

  Solid 2 kept Solid 1's speed but its entry is 4.5× larger and paints first 39 ms later. Vue Vapor is faster than Solid but just as large. Speed and size are now separate races. Among widely used frameworks only ivi, mikado and Solid 1 are near the front in both.
- **Strict CSP is measured, and many fail it.** 49 of the 222 entries carry #1139, including Astro, Marko, Qwik, Alpine, Leptos, Dioxus, Yew and Knockout. Sokudo's CSP lead can be shown on this public table.
- **Memory separates frameworks more than CPU does.** CPU ratios of idiomatic entries cluster between 1.04 and 1.30, while memory ranges from 1.17 to 3.65. Sokudo v0.20 is at 1.34× with 1,000 rows, measured here.

**What maintainers and contributors flagged as wrong (from the issues):**

- **Tricks for this benchmark only:** manual DOM ([#772](https://github.com/krausest/js-framework-benchmark/issues/772)), per-row selection flags ([#800](https://github.com/krausest/js-framework-benchmark/issues/800)), hand-written delegation ([#801](https://github.com/krausest/js-framework-benchmark/issues/801)), node caches ([#1261](https://github.com/krausest/js-framework-benchmark/issues/1261)), and imperative "help" inside a declarative framework ([#1121](https://github.com/krausest/js-framework-benchmark/issues/1121)).
- **Fine-grained stores sidestep the test's intent.** Swap rows was meant to stress list reconciliation, but signal stores map the swap straight to two DOM moves. A test that forces general reconciliation has been proposed ([#1198](https://github.com/krausest/js-framework-benchmark/issues/1198)).
- **Measurement noise:**
  - a fixed number of warm-up runs can trigger garbage collection on the timed run ([#1565](https://github.com/krausest/js-framework-benchmark/issues/1565))
  - random labels change layout cost between runs ([#1845](https://github.com/krausest/js-framework-benchmark/issues/1845))
  - first paint fluctuates between runs ([#1963](https://github.com/krausest/js-framework-benchmark/issues/1963))
  - a local run once showed a toy framework "8.54× faster than vanilla" ([#1442](https://github.com/krausest/js-framework-benchmark/issues/1442))
- **Hidden cost:** one entry used a service worker so its measured size looked like 1 KB ([#1340](https://github.com/krausest/js-framework-benchmark/issues/1340)).
- **The isKeyed test can be wrong** for unusual frameworks such as Qwik ([#1496](https://github.com/krausest/js-framework-benchmark/issues/1496)).
- **Inactive entries are retired** after 180 to 730 days depending on stars ([#2092](https://github.com/krausest/js-framework-benchmark/issues/2092)). An entry needs a maintained, published package.

**What this means for Sokudo's own entry.** The September entry built rows with `createElement`, set `className` by hand and added its own click listener on `<tbody>`. It would have carried notes #772 and #801, and its 1.16× result measured hand-written code, not the framework. The plan:

1. **Done in v0.19.** Build the entry from `src/App.pulse` with the real compiler and the workspace package, so delegation and DOM updates come from the framework.
2. Keep selection as one signal plus `createSelector`, which is already idiomatic and avoids #800.
3. Check it with the benchmark's own tools before submitting: `npm run rebuild-ci keyed/sokudo`, `npm run isKeyed keyed/sokudo` and `npm run checkCSP keyed/sokudo`.
4. Submit only after the package is on npm with fixed versions, so it isn't retired ([#2092](https://github.com/krausest/js-framework-benchmark/issues/2092)).
5. Target: no notes at all, CPU at or below Solid 1.9.3 (1.12×), compressed size at or below ivi (4.0 KB), memory at or below 1.25×. Five small entries already meet all four (thane 1.00× / 3.9 KB, thyn, roqa, michijs and malina); no widely used framework does. None of the five also renders on the server with zero-JS pages, which is where Sokudo can stand alone.

## Micro benchmarks

`benchmarks/micro/run.mjs` loads `bench.html` in headless Chrome through Puppeteer and reports medians. Run with `bun run bench` from the repository root. Results are in [benchmarks/micro/RESULTS.md](../../benchmarks/micro/RESULTS.md). The decisions they settled:

| Question | Result | Decision |
| --- | --- | --- |
| Clone a `<template>` or call `createElement`? | `createElement` 2.9 ms, clone 3.4 ms per 1,000 rows | Clone for compiled markup ([0004](../decisions/0004-template-cloning-with-path-walk.md)) |
| Batch DOM writes on a microtask? | Batching was slower: 0.8 ms against 0.1 ms on a 10,000-row partial update | Direct writes ([0002](../decisions/0002-signals-and-direct-dom-updates.md)) |
| Which keyed reconcile? | Prefix and suffix skip with a Map: append 2.7 ms, against 5.9 ms always-insertBefore and 3.9 ms LIS | Prefix and suffix with a Map |
| Hydrate or remount 1,000 rows? | Hydrate 0.2 ms, remount 1.0 ms | Adopt ([0006](../decisions/0006-adopt-and-bind-hydration.md)) |

## Build speed

| Project | Pages | Time | Date |
| --- | ---: | ---: | --- |
| `examples/counter` | 2 | about 115 ms | 2026-12-18 |
| `apps/docs` | 30 (13 interactive) | 1.6 s wall | 2026-12-18 |

## Not yet measured

- **Real page loading:** LCP, INP and CLS on the docs site, under a throttled mobile profile, cold and warm.
- **Memory:** heap after creating and clearing 10,000 rows, and retained memory after unmounting (relates to owner disposal, [#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29)).
- **Hydration cost per page:** time from script start to interactive on the docs pages.
- **Build-time scaling:** 100, 1,000 and 10,000 pages.
- **Size per added component:** how many bytes each extra component adds to a page. This is where compiled output either stays small or grows quickly.
- **The size script itself:** the measurements above were run from a scratch script. It should be added under `benchmarks/size/` and run in CI with a budget ([big ideas](big-ideas.md#2-a-size-budget-that-fails-the-build)).
