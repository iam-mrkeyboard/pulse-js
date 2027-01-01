# 0020 State is plain JavaScript, and signals are hidden

**Status** Accepted (owner, 2026-12-28), for v0.21, built: `if` and `else`, `let` and `const`, changes inside objects, `when`, shared state files, TypeScript in the build, `sokudo check`, and `sokudo convert` for components from before. It changes what people write in [0002](0002-signals-and-direct-dom-updates.md) and [0018](0018-scripts-as-javascript.md). The core of [0015](0015-reactive-core.md) stays.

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
- **`if={…}`, `else if={…}` and `else` go on the element itself.** They replace `<Show when>`, which is Solid's tag. What an `if` hides ends, and does not wait as in a `<Show>` ([0022](0022-if-ends-what-it-hides.md)).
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
| Select one of 1,000 rows | 45 µs | 41 µs | 45 µs |
| Select one of 10,000 rows | 19 µs | 20 µs | **130 µs** |
| Change a counter next to 10,000 rows | 14 µs | 16 µs | 20 µs |
| Memory, page ready | 0.60 MB | 0.55 MB | 0.59 MB |
| Memory, 1,000 rows | 2.50 MB | 2.08 MB | 2.08 MB |
| Memory, rows cleared | 0.78 MB | 0.77 MB | 0.72 MB |
| Benchmark app, brotli | 4.6 KB | **5.6 KB** | 4.1 KB |
| Docs site scripts, gzip | 20.2 KB | 20.0 KB | 18.2 KB |
| Counter page, gzip | 2,914 B | 2,946 B | not measured |
| Whole runtime, gzip | 5,580 B | **7,556 B** | not measured |

Script time of one click, median of 9 page loads with 200 clicks each, on mains. The times of one version differ from one page load to the next (12 to 17 µs for the counter today, 15 to 32 µs with hidden signals). Memory comes from [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) at `b1b9f73`. All on 2026-12-26, except the docs site without signals (2026-12-24), Intel i5-5300U, Linux, Chrome 159. Part of the memory gain is the app itself: today's makes a signal for every row label, and the new one does not need to.

No signals wins on size. That is its real advantage, and the price of keeping signals.

## Measured

**Hidden signals are 2.2% behind vanilla JavaScript** in js-framework-benchmark (1.7 to 2.8%). v0.20.2 is 6.3% behind (5.7 to 6.9%).

| Behind vanilla JavaScript | v0.20.2 | Hidden signals | Range |
| --- | ---: | ---: | ---: |
| Create 1,000 rows | 6.5% | 0.5% | −0.9 to 2.5% |
| Replace 1,000 rows | 8.2% | 2.4% | 1.6 to 3.2% |
| Update every 10th row | 6.2% | **7.3%** | 4.6 to 9.0% |
| Select a row | 3.9% | **5.6%** | 2.9 to 7.3% |
| Swap two rows | 7.0% | 1.1% | −0.6 to 2.2% |
| Remove a row | 4.9% | −2.7% | −3.8 to −0.2% |
| Create 10,000 rows | 7.9% | 1.8% | 1.4 to 2.6% |
| Append 1,000 rows | 11.9% | 1.1% | −0.2 to 3.2% |
| Clear 1,000 rows | 0.6% | 2.8% | 1.3 to 6.0% |
| All nine, geometric mean | **6.3%** | **2.2%** | 1.7 to 2.8% |

Total time, four rounds of 5 runs each (15 for select), with a 95% range by resampling. The two versions ran on the same laptop, each in turn with vanilla JavaScript, v0.20.2 on 2026-12-25 and hidden signals on 2026-12-26. They were not in one run, so small differences between them mean little. No signals, on an earlier day, was 1.5% slower than v0.20.2 (0.2 to 2.3%).

The benchmark ran before the last changes, which made the counter page smaller. A short test of four of its clicks showed no difference in speed after them.

What made the difference helps every long list:

- An empty list is moved to where it already is before it is filled, with `moveBefore`. Chrome then keeps the rows in memory in the order of the page, and what it does with them later is faster. Focus, scroll position, animations and open popovers stay. Browsers without `moveBefore` skip it.
- Rows go straight into the page, not into a fragment first. They have no empty `class=""`, and no subscription each for `row.id === selected`.
- A click writes the page once, when it ends. Before, reading a computed value in the middle of a handler wrote it too early, and `when` could run twice.
- Changes to a list that a function has just made, and that nothing else can see yet, are not marked.

**Correctness of hidden signals.** Everything ran on the last version of the prototype, which is not in the repository.

- Random pages in Chrome, where the template, the state and the handlers are all random, with shared state, `if`, `else`, lists and `when`: 60 pages and 4,440 clicks on the last version, with no mistake. In the 19,244 times `when` ran, it never ran without a change, missed one or saw an old value.
- Random changes to objects that point at each other: 31,520, and `when` never missed one. In longer runs it ran once too often, when two changes in one event cancelled each other out.
- One page with everything on it, and random actions: 29 programs and 4,350 steps, no mistake.
- One list of up to 1,000 rows against a plain model: 2,500 random clicks, no mistake.
- Random scripts against the same code as plain JavaScript: 5,427 programs, no difference.
- The docs site: 59 actions on 8 pages, all the same as before.
- Versions broken on purpose were caught. One of them, where a list is built and shown in the same loop, only by a test written for it and not by the random ones.
- Our own tests: 469 of 471 pass, 68 of them new for TypeScript. One expects the "not a signal" warning, which has nothing left to warn about. One loads two copies of the runtime in one document, where the page follows a moment after the click, still before it is painted.

## What Svelte learned

Svelte 4 had `let` too, and Svelte 5 [left it](https://svelte.dev/blog/runes). This is the strongest argument against this proposal, so each of [its reasons](https://svelte.dev/docs/svelte/v5-migration-guide) needs an answer.

| Their reason | Here |
| --- | --- |
| What a function reads is not seen, so a value stays old | Solved. The first prototype had this bug too. It is in the random test now. |
| It is hard to tell what is reactive | Better. There is one rule for every `let`, and `push` works. |
| `let` works only at the top of a component, and `.js` files need stores | Mostly solved. The same `let` works in a `.pulse` file that other files import. In a `.js` file, a change is seen when an event of the page causes it, also after the promise that `cart.load()` gives, and not when it comes later by itself. |
| It does not fit TypeScript | Solved. `count` is a number, and types work in the template too: see [TypeScript](#typescript). |

## How it compares to others

| | What is different here |
| --- | --- |
| [Imba](https://imba.io/guides/rendering.md) | It renders everything again after an event, and async changes need `imba.commit`. |
| [Marko 6](https://unpkg.com/marko@6.3.31/cheatsheet.md) | Its `<const>` follows too. State must never be changed in place. |
| [Gea](https://geajs.com/) | Changing in place works, through a [Proxy](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy), and the Proxy is not the same object as the one in it. |
| Solid, Vue, Angular | Signals or refs are part of what people write. |

## Effects

*Changed on 2027-01-01, before the first release with plain state.* An effect ran again after every change inside any object, and other effects did not follow what one changed. That went wrong in ordinary code. The end of a request counts as a change, because it may have changed something. So an effect that started one started itself again, forever:

```js
always(() => { save(form); });
always(async () => { state.list = await search(state.query); });
always(() => {
  const socket = connect(state.room.id);
  socket.onmessage = (event) => { state.messages.push(event.data); };
  return () => socket.close();
});
```

A list of components that each have an effect with a function of another file did not end either. The rules are now:

1. **An effect runs again when something that it read is really different.** The third one above reads `state.room.id`, so a message does not connect again, and `state.room = { id: 1 }` with the same id does not either. Values are compared as `when` compares them.
2. **It does not run again for its own work,** also after an `await`, in `.then(…)` and in functions of the component that it calls there. A message, a timer and an event are not its own work: they are new. The same goes for `when`.
3. **Effects follow what other effects change.** This was not so before, because two could start each other forever. That now takes two that never agree, and those stop with "Endless loop: effects keep triggering each other", as with a `let`.

The compiler writes down the path that an effect reads, and the runtime compares what is there. Limits of this:

- A method of an object that comes from a `.js` file is not looked into, the same as for a `const`: an effect with `cart.count()` does not run again when `cart` changes. Give the store a getter, `get total() { … }`, and read `cart.total`.
- With `state[key]` an effect looks at everything in `state`, and so it does in a function that it gets as a prop.
- Start work in the script or in an effect, and not in the markup or a `const`. The page can write `{rows()}` again after any change, and then it starts that work again. It is not written again because such work has ended, so what that work changed shows after the next change. When the markup itself calls a function of a `.js` file, the rest of the page does not show either what that did later. And when an effect looks at what it changed and calls another file, that goes on forever.
- Two effects that never agree are stopped only when they change things at once. When each one waits for a request first, they go on, as two timers do.
- When something else changes what an effect read in the same moment as its own work ends, it can run once more.
- Comparing takes time for very big objects, as for `when`. Reading less costs less.

## Limits

- **An effect stays for what must follow everything it reads.** It should be needed rarely. It is written `always(() => { … })` ([0023](0023-always.md)). See [Effects](#effects) for when it runs again.
- **`when` compares everything in the value,** after each change of an object on the page. In Chrome, with a list of 1,000 rows of four values, that takes 3 ms, and 4 ms when the change is in the list. With 10,000 rows it is 9 and 12 ms. Watching less costs less: `homes.length`, or `homes.map((home) => home.saved)`. A version that looked only at the changed object took 0.05 ms, and that can come back.
- **`when` sees what JavaScript shows.** The private `#items` of a class are hidden from it: watch a getter, `when(cart.total, …)`.
- **Selecting in a long list takes a little time for each row.** With `row.id === selected` a row does not run again, but what it compares with is looked at: 0.05 ms for 1,000 rows and 0.3 ms for 10,000, in Chrome. When every row ran again it was 0.2 and 1.9 ms. An index would make it 2 µs, and the rows slower to make and remove, so there is none. Only the page does this, for a row's own parts, its number, and texts and numbers. With `selected` from a parent, or `selected?.id === row.id`, every row runs again.
- **After a change in any object, a list looks at all its rows.** Also after `rows.push(row)` or a swap, where no row changed inside. A row can show a getter that reads another object, so skipping it could show old data, and making sure that it has none costs as much as the row does. There is little to win: a version that looked at no row at all took 1.5 ms less script time to swap two of 1,000 rows, and 0.6 ms less to remove one. Of the whole time until the page shows it, 88 and 71 ms, the difference was too small to measure (js-framework-benchmark, 2027-01-01).
- **A `const` does not follow what a store works out by itself.** After `const total = cart.total()` it keeps its value when `cart` changes, because `const id = ids.next()` looks the same and must keep its value too. Give the store a getter, `get total() { … }`: then `{cart.total}` and `const total = cart.total` both follow, and nothing is called. `const total = sum(cart.items)` follows too, because the call gets what changed.
- **What a component changed in its own copy stays.** After `const form = { name: user.name }` and `form.name = text`, a change inside `user` does not make `form` again, or the text would be lost. A new `user` does.
- **A listener that is itself a function of a `.js` file is not followed.** After `addEventListener('online', refresh)`, the page does not see what `refresh` changes in its own file. Write `addEventListener('online', () => refresh())`. The same goes for `socket.onmessage = receive` and for `receive` that another `.js` file gets. The compiler cannot put a function of its own in that place, because `removeEventListener` needs the same one. It can for a promise, a timer, an observer and `forEach`: `load().then(save)`, `setInterval(refresh, 5000)` and `files.forEach(upload)` are followed.
- **Only component files import shared state.** In a `.js` file the build stops, and says to put that code in a `<script>` of its own `.soku` file. The page would not see what such a file changes later, and a `const` made with a function from it would not know that it reads state. This can be opened later, and closing it later would break apps.
- **A number that is shared costs a little more.** Any file can put an object in it, so it is read as if it could hold one. For the smallest page that is 88 B (gzip).
- **What is started does not follow.** `const timer = setInterval(save, delay)` runs once. It is a rule for `setTimeout`, `setInterval`, `requestAnimationFrame`, `fetch` and most `new`, and not for a function of your own that starts something.
- **The words are not new.** Vue has `watch` and `v-if`, and MobX has a `when` that works differently. The names can still change.
- **One changed object wakes everything that reads objects.** A sorted copy of 10,000 items is made again after any change in place. Following each object by itself would solve this, and can come later without a change of syntax.
- **Not faster to load.** First paint depends on CSS, images and the server, which are in v0.22 and v0.23.

## Consequence

- Every component changes. `sokudo convert` does it, see [Converting](#converting).
- It is a breaking change, so it needs a minor release with a migration note ([0013](0013-versioning-before-1-0.md)). Old components keep working on the same runtime, so both can work for one release.
- It comes before #68 in v0.21. Ten bugs moved from there to v0.20.3 to make room.
- `<List>` and `bind:` stay as they are. `<Show>` keeps working for one release.

## Converting

`sokudo convert` writes old components in this syntax: `setCount((c) => c + 1)` becomes `count++`, `createMemo(() => count() * 2)` becomes `count * 2`, `isSelected(row.id)` becomes `row.id === selected`, and `<Show when={open()}><p>` becomes `<p if={open}>`. Comments, spaces and everything else stay as they were.

- **The page shows the same.** So `const first = count();`, which was read once, becomes a `let`. To test this, random components are built before and after, and 9 random clicks on both must show the same.
- **A script is converted whole, or not at all.** With one signal left, a component works as before v0.21, all of it. What is in the way is listed with its line: a signal made in a function, `createMemo` with its old value, another way to compare, a parameter with the name of the state, and a memo of signals in a `.js` file.
- **Three things are different, and the command says where.** With signals the page changed in the middle of a function. Now it does when the event ends, so `open = true; field.focus()` finds the page as it was before, and an effect that sets state does that later. And other code that gets `setItems` cannot give it a function any more.
- **Signals in `.js` files stay.** A converted component can read them. A `const` made with one follows it, where it kept its first value.

## TypeScript

`<script lang="ts">` accepts types in the script and in the template. With plain state, TypeScript already knows most of it: `let count = 0` is a number, and `count * 2` is right.

- **The build takes the types out and moves nothing.** Types become spaces, so errors keep their line and column. The parser is acorn, which the compiler already uses, with one plugin (MIT) that is bundled. `enum`, `namespace` and other TypeScript that makes code of its own fail the build, with what to write instead. So does `<Type>value`, which looks like an element in a template: write `value as Type`. TypeScript's own option `erasableSyntaxOnly` draws the same line.
- **`sokudo check` finds type errors, also in the template.** It runs [tsrs](https://github.com/oxc-project/tsrs), the TypeScript 7 checker in Rust. After `if={user}`, `user` is not null in that element, and in its event handlers too.
- **TypeScript asks Sokudo how to read a component.** TypeScript 7.1 can read other files through a program that a package names, a [content mapper](https://www.typescriptlang.org/docs/handbook/content-mappers/introduction.html). `sokudo` is such a package, and an app turns it on with one line in `tsconfig.json`: `"contentMappers": [{ "package": "sokudo" }]`. The prototype wrote a copy of each component for the checker instead, and had to follow `include`, aliases and the places of errors on its own. Now TypeScript does all of that, `tsc --noEmit --runExternalCode` finds the same errors, and editors can use the same program to show types while typing.
- **`interface Props` types `props`.** Nothing else is needed. `<Card>` is then checked where it is used.
- **A file without `lang="ts"` is not checked.**
- **tsrs and not `tsc`.** Its output was the same byte for byte in five projects, one with 3,830 errors. It is 2 to 3 times faster (0.08 s and 0.21 s for the 40 mistakes below) and uses less memory (43 and 62 MB). It is a project of the Oxc team, stable since 2026-12-18, so it is young. It takes the same options as `tsc`, so going back is a change of one line. An app installs it as a development dependency (43 MB). It is not needed to build. [ts-rust](https://github.com/pingdotgg/ts-rust) gave the same output and is a little faster, but calls itself an early release.

Measured on 2027-01-01 with what was built: 1,535 TypeScript files, most of them of other packages, lose their types exactly as with Bun's own transpiler, and also without the semicolons at the ends of their lines. Another 288 are refused, most for `<Type>value` or an `enum`. 1,561 JavaScript files of packages stay as they are. All our components, and 2,100 random ones, compile to the same code with and without `lang="ts"`. With types, compiling a component takes 1.1 ms longer, and the package is 43 KB larger to download.

Measured on 2027-01-01 with what was built: an app with every form of the syntax has no errors with the strictest options, and each of 122 mistakes planted in it is reported at its place. Checking a small app takes 0.3 to 0.4 s, and 832 components with 620,000 characters take 3.5 s, of which Sokudo's own part is 3.1 s.

Not covered: the values of an element's attributes (`<a href={5}>`), and a number field that is empty, which gives `null`. Types while typing in an editor need the VS Code extension, which comes at the end of v0.21.

## Before accepting

1. No test of the official benchmark is more than 5% slower than v0.20.2. This holds now, measured through vanilla JavaScript: the largest differences are 2.2% (clear) and 1.6% (select).
2. ~~Shared state keeps visitors apart on the server.~~ Done: the build and the dev server start each page with fresh code. 160 requests to four pages that change shared state, 40 at a time, got only their own. There is no server yet that renders for each visitor in production. When there is one, this must be tested on it. The compiled code is ready for that: on the server, the script of a shared file is in a function that can run once for each visit ([contract](../architecture/compiler-runtime-contract.md#shared-state)).
3. ~~TypeScript types a component without extra annotations.~~ Done, see [TypeScript](#typescript).
4. ~~The limit of the whole runtime is raised for a reason, or the runtime gets smaller.~~ Decided on 2026-12-26: 7,600 B instead of 5,750 B, for `when`, changes in place and the faster lists. A page gets only the parts it uses, so the limit of the counter page stays at 2,950 B.
