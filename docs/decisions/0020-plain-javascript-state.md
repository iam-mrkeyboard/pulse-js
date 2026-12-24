# 0020 State is plain JavaScript, without signals

**Status** Proposed (2026-12-24). The owner decides after the official benchmark, see [before accepting](#before-accepting). It would replace [0002](0002-signals-and-direct-dom-updates.md) and [0015](0015-reactive-core.md), and the parts of [0018](0018-scripts-as-javascript.md) about signals.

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

A prototype of the compiler and the runtime, against v0.20.2. 2026-12-24, laptop on battery, Chrome headless, medians, both versions in turn. The prototype is not in the repository.

| | v0.20.2 | Prototype |
| --- | --- | --- |
| Memory per row | 814 B | 367 B |
| Create 1,000 rows, script | 9.5 ms | 9.0 ms |
| Add 1,000 rows, script | 10.1 ms | 8.7 ms |
| Remove a row, script | 0.7 ms | 0.4 ms |
| Swap two rows, script | 0.5 ms | 0.4 ms |
| Clear 1,000 rows, script | 13.3 ms | 13.7 ms |
| Update every 10th of 1,000 rows, script | 0.6 ms | **0.8 ms** |
| Select a row, script | 0.1 ms | **0.2 ms** |
| Select one of 10,000 rows, 4× slower processor | 0.2 ms | **1.1 ms** |
| Change a counter next to 10,000 rows, 4× slower processor | 0.2 ms | **0.5 ms** |
| Start a page with 1,000 server rows, 4× slower processor | 67 ms | 63 ms |
| Benchmark app, gzip | 5,165 B | 4,593 B |
| Docs site scripts, gzip | 20,226 B | 18,215 B |

Rows in bold are slower. Without the skipping, the counter next to 10,000 rows took 8 ms.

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

1. The official js-framework-benchmark on mains power, against v0.20.2 and Solid 2. If a test is more than 5% slower than v0.20.2, fix it or keep signals.
2. Shared state and effects work in the prototype, with the same random test.
3. TypeScript types a component without extra annotations.
