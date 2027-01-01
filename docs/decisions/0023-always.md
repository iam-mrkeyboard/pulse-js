# 0023 An effect is written `always`

**Status** Accepted (owner, 2027-01-01), for v0.21. `createEffect` keeps working in v0.21.

**Context.** With plain state ([0020](0020-plain-javascript-state.md)) a component needs few functions: `when`, an effect, and now and then `onCleanup` and `untrack`. The effect still had the name `createEffect`. Solid has the same name, so a component with one looked like Solid. And it says how it works inside ("create an effect"), not what it does for the page. After v0.21 a new name would break every app in the new syntax.

**Decision.** It is called `always`:

```js
always(() => {
  document.title = `${unread} new messages`;
});
```

- **It reads like the rule it is:** the title always shows the number. With `when` it makes a pair. `when(query, …)` runs after this changes, and `always(…)` now and after every change.
- **The idea and the word have been together before.** In SystemVerilog, a language for designing chips, an `always_comb` block runs once at the start, finds out itself what it reads, runs again when that changes, and does not start itself again with what it writes. Those are the rules of RX-FR-42 and RX-FR-45.
- **`createEffect` is the same function.** It works in v0.21, in old and new components, without a warning. `sokudo convert` writes `always`, also in a component that had no signals.
- **A name of your own goes first,** as for `when`: a function `always`, an import, or a prop that the template uses. In a template `always(…)` stops the build, because an effect belongs in the script.

Alternatives considered:

- **`effect`.** Many developers know it, from Angular, Preact and others. It is as vague as the old name for someone who does not, and it is theirs.
- **`follow`.** The docs say "follows what it reads". But many apps have a function with that name, for example to follow a user. On GitHub, files with `function follow(` are almost four times as many as with `function always(` (39,000 and 10,000, 2027-01-01).
- **`sync`.** About 13 times as many files have a function with that name, and `sync(async () => …)` is confusing.
- **`keep`.** Short, but it does not say what is kept.

**Consequence.** The functions a component is written with are `when`, `always`, `onCleanup` and `untrack`. Messages list only these. The name costs nothing in a page, because the compiler writes the function of the runtime. Inside the runtime the function is still called `createEffect`, and the specs still say "effect" for what it makes.
