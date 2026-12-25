# 0020 State is plain JavaScript, and signals are hidden

**Status** Proposed (2026-12-24). Not ready to accept: see [before accepting](#before-accepting). It would change what people write in [0002](0002-signals-and-direct-dom-updates.md) and [0018](0018-scripts-as-javascript.md). The core of [0015](0015-reactive-core.md) stays.

## Context

All eight reactive functions of Sokudo have Solid 1 names, and a component reads like a Solid component. The project is not meant to copy another framework, and writing signals by hand brings problems of its own:

- State needs special functions: `createSignal`, `createMemo`, `createSelector`, `batch`.
- Changing data in place does nothing. `todos.push(todo)` needs `setTodos([...todos, todo])`.
- `count * 2` is a type error in TypeScript, because the type of `count` is a function. So this must be settled before TypeScript support ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68)).

## Decision

```html
<script>
  import { user } from '../state/session.pulse';
  let query = '';
  let homes = [];
  const saved = homes.filter((home) => home.saved).length;

  when(query, async (text, signal) => {
    homes = await search(text, signal);
  });
</script>

<input bind:value={query} />
<p if={homes.length === 0}>No homes found</p>
<p else>{user.name} saved {saved}</p>
<List each={homes} as="home" key={home.id}>
  <button onClick={() => home.saved = !home.saved}>{home.title}</button>
</List>
```

- **State is a `let`.** Assign to it, or change what is in it: `home.saved = true`, `homes.push(home)`.
- **A `const` made from state follows it,** also when a function it calls reads the state. For a copy that stays as it is, write `let original = name`.
- **`when(value, …)` does something after a change.** It names what it watches, and runs only when that is really different. It does not run at the start. What it reads inside is not followed. Its second argument is the browser's own `AbortSignal`, so a slow old answer cannot replace a new one.
- **`if={…}`, `else if={…}` and `else` go on the element itself.** They replace `<Show when>`, which is Solid's tag.
- **A `.pulse` file with only a `<script>` shares state.** It exports `let`, `const` and functions, and other components import, read and change them. On a server each page gets its own copy, so one visitor never sees the state of another.
- **One event is one change.** The page follows when the handler ends, or right after a timer or `await`. So `a = 1; b = 2` draws once.
- **One promise.** The script does what the same plain JavaScript does, and the page shows the newest data.
- **Signals do the work, and nobody writes them.** The compiler turns a `let` that the page shows into a signal. After a change in place it adds a call that says which object changed. A list then updates only that row. There is no Proxy, so an object stays the same object.
- **When the compiler is not sure, everything that reads objects is checked.** A mistake may cost time, but it must never show old data.

## Why signals stay underneath

The question is what is best in some years, not what is quickest to build. Two prototypes ran **the same source files**, one without any signals and one with hidden signals.

- **A change costs what it changes, not what the page holds.** Without signals the page has to look for the change, and that grows with the page.
- **What a function reads is known when it runs.** Without signals the compiler must find it by reading the code.
- **The syntax is the promise, and the engine is not.** Because the same files ran on both, the engine can be replaced later without changing anyone's component. The syntax cannot.

| | Today, v0.20.2 | Hidden signals | No signals |
| --- | ---: | ---: | ---: |
| Select one of 1,000 rows | 43 µs | 43 µs | 41 µs |
| Select one of 10,000 rows | 18 µs | 18 µs | **126 µs** |
| Change a counter next to 10,000 rows | 14 µs | 21 µs | 21 µs |
| Memory, page ready | 0.60 MB | 0.55 MB | 0.59 MB |
| Memory, 1,000 rows | 2.50 MB | 2.15 MB | 2.08 MB |
| Memory, rows cleared | 0.78 MB | 0.77 MB | 0.72 MB |
| Benchmark app, compressed | 4.8 KB | **5.3 KB** | 4.3 KB |
| Docs site scripts, gzip | 20,226 B | 19,484 B | 18,215 B |
| Counter page, gzip | 2,914 B | **3,093 B** | not measured |

Script time of one click, median of 9 page loads with 200 clicks each, on battery. The counter times overlap from one page load to the next (13 to 22 and 15 to 23 µs). Memory and the benchmark app come from [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) at `b1b9f73`. All on 2026-12-24, sizes on 2026-12-25, Intel i5-5300U, Linux, Chrome 159. Part of the memory gain is the app itself: today's makes a signal for every row label, and the new one does not need to.

No signals wins on size. That is its real advantage, and the price of keeping signals.

## Measured

**The official speed benchmark is not finished on this version.** On an earlier one, two clean rounds were 1.3% faster than v0.20.2 overall (2.2% faster to 0.7% slower), and no test was more than 3.3% slower. That is too little to accept it on. The version without signals did run, in three rounds of 5 runs: 1.5% slower than v0.20.2 overall (0.2 to 2.3%), and 7.1% slower when updating every 10th row (2.8 to 8.9%). The limit for one test is 5%.

**Correctness of hidden signals.** Everything ran on the last version of the prototype, which is not in the repository.

- Random pages in Chrome, where the template, the state and the handlers are all random, with shared state, `if`, `else`, lists and `when`: 120 pages and 8,760 clicks, with no mistake. In the 26,727 times `when` ran, it never ran without a change, missed one or saw an old value.
- Random changes to objects that point at each other: 49,920, and `when` never missed one. It ran once too often when two changes in one event cancelled each other out.
- One page with everything on it, and random actions: 42 programs and 6,300 steps, no mistake.
- Random scripts against the same code as plain JavaScript: 3,475 programs, no difference.
- The docs site: 59 actions on 8 pages, all the same as before.
- Versions broken on purpose were caught by each of the random tests.
- Our own tests: 400 of 403 pass. One expects the "not a signal" warning, which has nothing left to warn about. One is the size limit of the counter page. One loads two copies of the runtime in one document, where the page follows a moment after the click, still before it is painted.

## What Svelte learned

Svelte 4 had `let` too, and Svelte 5 [left it](https://svelte.dev/blog/runes). This is the strongest argument against this proposal, so each of [its reasons](https://svelte.dev/docs/svelte/v5-migration-guide) needs an answer.

| Their reason | Here |
| --- | --- |
| What a function reads is not seen, so a value stays old | Solved. The first prototype had this bug too. It is in the random test now. |
| It is hard to tell what is reactive | Better. There is one rule for every `let`, and `push` works. |
| `let` works only at the top of a component, and `.js` files need stores | Mostly solved. The same `let` works in a `.pulse` file that other files import. In a `.js` file, a change is seen when an event of the page causes it, and not when it comes later by itself. |
| It does not fit TypeScript | Should fit, because `count` is a number. Not tested. |

## How it compares to others

| | What is different here |
| --- | --- |
| [Imba](https://imba.io/guides/rendering.md) | It renders everything again after an event, and async changes need `imba.commit`. |
| [Marko 6](https://unpkg.com/marko@6.3.31/cheatsheet.md) | Its `<const>` follows too. State must never be changed in place. |
| [Gea](https://geajs.com/) | Changing in place works, through a [Proxy](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy), and the Proxy is not the same object as the one in it. |
| Solid, Vue, Angular | Signals or refs are part of what people write. |

## Limits

- **`createEffect` stays for what must follow everything it reads.** It should be needed rarely. In it, `log.push(text)` leaves the page old, and in `when` it works.
- **`when` compares.** For one list that it watches directly, only the changed object is looked at: 0.05 ms with 10,000 rows. For a value that is made anew each time, such as `homes.filter(…)`, everything is compared: 6.7 ms with 10,000 rows in Bun.
- **What is started does not follow.** `const timer = setInterval(save, delay)` runs once. It is a rule for `setTimeout`, `setInterval`, `requestAnimationFrame`, `fetch` and most `new`, and not for a function of your own that starts something.
- **The words are not new.** Vue has `watch` and `v-if`, and MobX has a `when` that works differently. The names can still change.
- **One changed object wakes everything that reads objects.** A sorted copy of 10,000 items is made again after any change in place. Following each object by itself would solve this, and can come later without a change of syntax.
- **Not faster to load.** First paint depends on CSS, images and the server, which are in v0.22 and v0.23.

## Consequence

- Every component changes. A script converted the docs site, the examples and the template, and can ship as a command.
- It is a breaking change, so it needs a minor release with a migration note ([0013](0013-versioning-before-1-0.md)). Old components keep working on the same runtime, so both can work for one release.
- It belongs before #68 in v0.21. That milestone already has 17 issues, so others must move out.
- `<List>` and `bind:` stay as they are. `<Show>` keeps working for one release.

## Before accepting

1. No test of the official benchmark is more than 5% slower than v0.20.2.
2. Shared state on a real server, where pages wait for data, keeps visitors apart. So far this is tested with three visits at once in one process, and not in the server itself.
3. TypeScript types a component without extra annotations.
4. The counter page is back under its size limit, or the limit is raised for a reason.
