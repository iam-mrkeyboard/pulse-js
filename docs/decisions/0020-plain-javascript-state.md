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
- **A `const` made from state follows it,** also when a function it calls reads the state. For a copy that stays as it is, write `let original = name`.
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
| Docs site scripts, gzip | 20,226 B | 19,469 B | 18,215 B |
| Counter page, gzip | 2,914 B | **3,045 B** | not measured |

Script time of one click, median of 9 page loads with 200 clicks each, on battery. The counter times overlap from one page load to the next (13 to 22 and 15 to 23 µs). Memory and the benchmark app come from [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) at `b1b9f73`. All on 2026-12-24, Intel i5-5300U, Linux, Chrome 159. Part of the memory gain is the app itself: today's makes a signal for every row label, and the new one does not need to.

No signals wins on size. That is its real advantage, and the price of keeping signals.

## Measured

**The official speed benchmark has not run on hidden signals yet.** It needs mains power. The version without signals did run, in three rounds of 5 runs: 1.5% slower than v0.20.2 overall (0.2 to 2.3%), and 7.1% slower when updating every 10th row (2.8 to 8.9%). The limit for one test is 5%.

**Correctness of hidden signals.** Everything ran on the last version of the prototype, which is not in the repository.

- Random programs in Chrome, with helpers, other names for the same data, timers, `await`, errors and outside modules: 54 programs and 8,100 steps, with no wrong page. Four versions broken on purpose were each caught within 250 steps.
- Random scripts against the same code as plain JavaScript: 3,803 programs, no difference.
- The docs site: 59 actions on 8 pages, all the same as before.
- Our own tests: 401 of 403 pass. One expects the "not a signal" warning, which has nothing left to warn about. The other is the size limit of the counter page, 2,950 B.

## What Svelte learned

Svelte 4 had `let` too, and Svelte 5 [left it](https://svelte.dev/blog/runes). This is the strongest argument against this proposal, so each of [its reasons](https://svelte.dev/docs/svelte/v5-migration-guide) needs an answer.

| Their reason | Here |
| --- | --- |
| What a function reads is not seen, so a value stays old | Solved. The first prototype had this bug too. It is in the random test now. |
| It is hard to tell what is reactive | Better. There is one rule for every `let`, and `push` works. |
| `let` works only at the top of a component, and `.js` files need stores | **Open.** A change in a `.js` file is seen when an event of the page causes it, and not when it comes later by itself. |
| It does not fit TypeScript | Should fit, because `count` is a number. Not tested. |

## How it compares to others

| | What is different here |
| --- | --- |
| [Imba](https://imba.io/guides/rendering.md) | It renders everything again after an event, and async changes need `imba.commit`. |
| [Marko 6](https://unpkg.com/marko@6.3.31/cheatsheet.md) | Its `<const>` follows too. State must never be changed in place. |
| [Gea](https://geajs.com/) | Changing in place works, through a [Proxy](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy), and the Proxy is not the same object as the one in it. |
| Solid, Vue, Angular | Signals or refs are part of what people write. |

## Limits

- **Effects need their own design.** `createEffect` follows whatever it reads. A timer kept in a `let` made it run 100 times, until two rules stopped that: an effect is not woken by its own changes, and a `let` that only one effect uses stays an ordinary variable. An effect that does `log.push(text)` still leaves the page old. Proposed: an effect names what it watches, and then does what it likes. Vue's `watch` is similar, so the name is open.
- **Shared state.** Proposed: a `.pulse` file with only a `<script>` holds it, with the same rules.
- **`const` follows.** `const timer = setInterval(save, delay)` would run again when `delay` changes. The build must reject this.
- **One changed object wakes everything that reads objects.** A sorted copy of 10,000 items is made again after any change in place. Following each object by itself would solve this, and can come later without a change of syntax.
- **Not faster to load.** First paint depends on CSS, images and the server, which are in v0.22 and v0.23.

## Consequence

- Every component changes. A script converted the docs site, the examples and the template, and can ship as a command.
- It is a breaking change, so it needs a minor release with a migration note ([0013](0013-versioning-before-1-0.md)). Old components keep working on the same runtime, so both can work for one release.
- It belongs before #68 in v0.21. That milestone already has 17 issues, so others must move out.
- `<Show>`, `<List>` and `bind:` stay as they are. Whether they get other names is a separate decision.

## Before accepting

1. No test of the official benchmark is more than 5% slower than v0.20.2.
2. Shared state and effects work in the prototype, with the same random test. This is where Svelte's `let` failed, so it decides whether the syntax lasts.
3. TypeScript types a component without extra annotations.
4. The counter page is back under its size limit, or the limit is raised for a reason.
