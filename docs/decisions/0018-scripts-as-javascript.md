# 0018 Scripts are JavaScript, and a signal's name is its value

**Status** Proposed (2026-12-22). Builds on [0003](0003-pulse-single-file-components.md) and [0016](0016-templates-as-dom-code.md). From v0.21, people write plain variables and not signals ([0020](0020-plain-javascript-state.md)).

**Context.** The script was read with regular expressions that knew a few kinds of declaration. Everything else was dropped without a word: top-level `createEffect(…)`, `if`, `promise.then(setPosts)`, object patterns, some imports ([#80](https://github.com/iam-mrkeyboard/pulse-js/issues/80), [#51](https://github.com/iam-mrkeyboard/pulse-js/issues/51), [#69](https://github.com/iam-mrkeyboard/pulse-js/issues/69)). Scripts and templates each had their own rules for turning `count` into `count()`, and both got parameters and shorthand properties wrong ([#17](https://github.com/iam-mrkeyboard/pulse-js/issues/17)). A template showed `{helper()}` and `{1 + 1}` as text ([#52](https://github.com/iam-mrkeyboard/pulse-js/issues/52), [#37](https://github.com/iam-mrkeyboard/pulse-js/issues/37)).

**Decision.**

- **The script is the component's setup function.** It is parsed as JavaScript, and every statement stays, in order. Only imports move out.
- **The name of a signal or memo is its value, everywhere.** `count + 1`, `format(count)` and `{ count }` read it, in the script and in the template. `count()` means the same. One place passes the signal itself: the first argument of `createSelector`, `createMemo`, `createEffect` and `untrack`, which call it. To give a signal to any other function, write `() => count`.
- **This applies to names declared at the top of the script.** Parameters, locals and signals made inside functions are ordinary JavaScript.
- **Every `{…}` in a template is an expression.** Constants are written into the markup at build time. Text with braces needs `is:raw` or `{'{'}`.
- **`const { label, size = 1 } = props` stays live.** Each name reads the prop when it is used. With `let` it is a copy.
- **`const state = { … }` is an ordinary object.** It used to turn into signals because of its name, which no guide mentioned.
- **What cannot work fails the build**, with file, line and column: assigning to a signal, a name nothing declares, an unclosed `{` or tag. A plain variable that the page shows and an event handler changes gets a warning.
- **The script also runs on the server, effects included**, so the HTML and the browser agree. Timers do not start there and requests are not sent, because their results would come after the HTML is written.

**Alternatives.** Solid's rule, where `count` is always the function, is simpler to explain, but a forgotten `()` shows the function's source instead of an error, and existing components read by name. Passing the signal itself for every call argument, as [#107](https://github.com/iam-mrkeyboard/pulse-js/issues/107) suggested, would make `format(count)` mean different things in a script and in a template. Not running effects on the server, as Solid does, would make List and Show differ from the browser's first render, because Sokudo's effects run at once.

**Consequence.**

- Code that was dropped now runs. A component that seemed fine can start to show an effect or an error it always had.
- `const alias = count` is a copy of the value. Write `const alias = () => count`.
- Components with a `state` object need `createSignal`. The build warns when an event handler changes an object that the page shows.
- Compiled pages are the same size or slightly smaller, and updates cost the same: the docs site's scripts went from 47.4 to 46.8 KB.
- TypeScript in scripts ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68)) needs only another parser in front of the same steps. Built for v0.21 ([0020](0020-plain-javascript-state.md#typescript)).
