# 0020 State is plain JavaScript, without signals

**Status** Proposed (2026-12-24). Not ready to accept: in the official benchmark, updating rows is 7% slower than v0.20.2, and the limit is 5%. See [before accepting](#before-accepting). It would replace [0002](0002-signals-and-direct-dom-updates.md) and [0015](0015-reactive-core.md), and the parts of [0018](0018-scripts-as-javascript.md) about signals.

## Context

All eight reactive functions of Sokudo have Solid 1 names, and a component reads like a Solid component. The project is not meant to copy another framework, and signals bring problems of their own:

- State needs special functions: `createSignal`, `createMemo`, `createSelector`, `batch`.
- Changing data in place does nothing. `todos.push(todo)` needs `setTodos([...todos, todo])`.
- `count * 2` is a type error in TypeScript, because the type of `count` is a function. So this must be settled before TypeScript support ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68)).

## Decision

```html
<script>
  let homes = [{ id: 1, title: 'Beach house', saved: false }];
  let selected = null;
  const saved = homes.filter((home) => home.saved).length;
</script>

<p>Saved: {saved}</p>
<List each={homes} as="home" key={home.id}>
  <div class={home.id === selected ? 'open' : ''}>
    <a onClick={() => selected = home.id}>{home.title}</a>
    <button onClick={() => home.saved = !home.saved}>{home.saved ? 'Saved' : 'Save'}</button>
  </div>
</List>
```

- **State is a `let`.** Assign to it, or change what is in it: `home.saved = true`, `homes.push(home)`.
- **A `const` made from state follows it.** For a copy that stays as it is, write `let original = name`.
- **The page compares, then writes.** When an event handler ends, or after a change in a timer or after `await`, the page compares what it shows with the data. It writes only what differs. There are no signals, no subscriptions and no Proxy.
- **The compiler skips what cannot have changed.** `selected = home.id` changes only `selected`, so a list that does not read it is skipped. In a list that only compares it with the key, two rows are checked.
- **When the compiler is not sure, everything is checked.** This holds for a changed property and for every call to code it does not see. A mistake may cost time, but it must never show old data.

## Measured

A prototype of the compiler and the runtime. It is not in the repository.

**The official benchmark.** 2026-12-24, Intel i5-5300U on mains power, Linux, Chrome 159.0.8154.112 headless, [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) at `b1b9f73`, set up as in [release testing](../development/release-testing.md). Three rounds of 5 runs per test (15 for select). The range says where the real difference is with 95% certainty.

| Test, median ms | Vanilla JS | v0.20.2 | Prototype | Solid 2.0.6 | Prototype against v0.20.2 | Range |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Create 1,000 rows | 122.8 | 130.5 | 129.8 | 130.2 | −0.5% | −2.0 to 1.1% |
| Replace all rows | 132.5 | 141.8 | 140.3 | 148.8 | −1.1% | −2.9 to 0.6% |
| Update every 10th row | 64.5 | 67.3 | 72.1 | 72.1 | **+7.1%** | 2.8 to 8.9% |
| Select a row | 15.5 | 16.1 | 16.9 | 17.0 | **+5.0%** | 1.9 to 8.8% |
| Swap two rows | 74.4 | 78.6 | 81.7 | 80.9 | +3.9% | 1.8 to 6.4% |
| Remove a row | 63.1 | 67.5 | 68.5 | 68.4 | +1.5% | −1.0 to 5.1% |
| Create 10,000 rows | 1266.5 | 1366.4 | 1335.8 | 1359.6 | −2.2% | −4.1 to −1.0% |
| Append 1,000 rows | 133.6 | 148.0 | 139.3 | 147.2 | −5.9% | −8.5 to −4.0% |
| Clear all rows | 42.7 | 44.0 | 46.8 | 48.8 | **+6.4%** | −1.9 to 9.1% |
| **Geometric mean** | **1.00×** | **1.06×** | **1.08×** | **1.10×** | **+1.5%** | 0.2 to 2.3% |

| | Vanilla JS | v0.20.2 | Prototype | Solid 2.0.6 |
| --- | ---: | ---: | ---: | ---: |
| Memory, page ready | 0.57 MB | 0.60 MB | 0.59 MB | 0.68 MB |
| Memory, 1,000 rows | 1.86 MB | 2.50 MB | 2.08 MB | 2.88 MB |
| Memory, rows cleared | 0.65 MB | 0.78 MB | 0.72 MB | 1.17 MB |
| Script, compressed | 2.5 KB | 4.8 KB | 4.3 KB | 19.8 KB |

- **Creating rows costs less.** Our own code takes 13 to 26% less time, because there are no signals to make.
- **Small changes cost more,** because the page looks for what changed. In the update test our own code goes from 3.8 to 6.1 ms, for 16 updates.
- **Still ahead of Solid 2** by 1.9% (0.8 to 2.8%).

**Our own tests.** Same day and laptop, on battery, 4× slower processor, script only, medians.

| | v0.20.2 | Prototype |
| --- | --- | --- |
| Select one of 10,000 rows | 0.2 ms | **1.1 ms** |
| Change a counter next to 10,000 rows | 0.2 ms | **0.5 ms** |
| Start a page with 1,000 server rows | 67 ms | 63 ms |
| Docs site scripts, gzip | 20,226 B | 18,215 B |

Without the skipping, the counter next to 10,000 rows took 8 ms.

**Correctness.**

- Random programs in Chrome, with helpers, other names for the same data, timers, `await` and outside modules: 38 programs and 5,700 steps on the last version, with no wrong page. Three versions broken on purpose were each caught within a few steps.
- The docs site: 59 actions on 8 pages, all the same as before.
- Our own tests, with a switch that updates the page at once after a write: 375 of 403 pass, including the one that hydrates 120 random components. Of the 28 others, 22 test the rules of signals, 3 fail on `createEffect`, 1 expects the "not a signal" warning, and 2 fail because of the prototype itself. Without the switch 122 fail, because most tests read the page before it updates.

## How it compares

| | What is different here |
| --- | --- |
| [Imba](https://imba.io/guides/rendering.md) | The closest. It renders everything again after an event, and async changes need `imba.commit`. Here the compiler adds the check, and skips what did not change. |
| [Svelte 4](https://svelte.dev/docs/svelte/legacy-let) | The same `let`. There, `push` does nothing, and what a function reads [is not seen](https://svelte.dev/docs/svelte/legacy-reactive-assignments). Svelte 5 [left this model](https://svelte.dev/blog/runes), also because it works only at the top of a component. That limit stays here. |
| [Marko 6](https://unpkg.com/marko@6.3.31/cheatsheet.md) | Its `<const>` follows too. State must never be changed in place. |
| [Gea](https://geajs.com/) | Changing in place works, through a [Proxy](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy), and the Proxy is not the same object as the one in it. |
| [Angular](https://angular.dev/guide/zoneless) | It moved away from checking the page after everything, because its library patches browser functions and checks too often. Here the compiler places the checks. |

## Alternative: the same syntax on signals

`let` and a `const` that follows can also compile to the signals of today. A first prototype did that. It was about as fast as v0.20 in a short test on battery, and the docs site behaved the same, with scripts of 18,334 B. But `homes.push(home)` and `home.saved = true` do not update the page there, as in Svelte 4. So the syntax can be decided apart from what runs underneath, except for changes in place.

## Limits

- **State in shared `.js` files.** A change made there later, for example in its own timer, is not seen. Proposed: a `.pulse` file with only a `<script>` holds shared state.
- **Effects.** `createEffect` has no signals to follow. Proposed: an effect names what it watches. Vue's `watch` is similar, so the name is open.
- **`const` follows.** `const timer = setInterval(…, delay)` would run again when `delay` changes. The build must reject this.
- **Heavy calculations.** Filtering and sorting 10,000 items took 1.7 ms in Bun on the same laptop. It runs again when its data may have changed, which includes every changed property anywhere on the page.
- **Not faster to load.** First paint depends on CSS, images and the server, which are in v0.22 and v0.23.

## Consequence

- Every component changes. A script converted the docs site, the examples and the template, and can ship as a command.
- It is a breaking change, so it needs a minor release with a migration note ([0013](0013-versioning-before-1-0.md)). Most old components keep working on the new runtime, so both can work for one release.
- It belongs before #68 in v0.21. That milestone already has 17 issues, so others must move out.
- `<Show>`, `<List>` and `bind:` stay as they are. Whether they get other names is a separate decision.

## Before accepting

1. Updating every 10th row, selecting a row and clearing rows are at most 5% slower than v0.20.2 in the official benchmark. If that does not work, use the alternative above.
2. Shared state and effects work in the prototype, with the same random test.
3. TypeScript types a component without extra annotations.
