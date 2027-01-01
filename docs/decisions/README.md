# Decision records

These records explain why Sokudo is built the way it is. Progress on the work they lead to is tracked in the [roadmap](../roadmap.md).

| Record | Status | Decision |
| --- | --- | --- |
| [0001 Bun-native toolchain](0001-bun-native-toolchain.md) | Accepted (v0.6.0) | Bun runs the dev server, build, SSR, tests and CLI. See [research](../research/bun-vs-vite.md). |
| [0002 Signals and direct DOM updates](0002-signals-and-direct-dom-updates.md) | Accepted (v0.6.0) | Fine-grained signals update DOM nodes directly. No virtual DOM. |
| [0003 `.pulse` single-file components](0003-pulse-single-file-components.md) | Accepted (v0.6.0), extended by 0012 | HTML-first files with `<script>`, template and `<style>`. The extension stays `.pulse` (owner, 2026-12-18). |
| [0004 Template cloning with path walk](0004-template-cloning-with-path-walk.md) | Accepted (v0.16) | Compiled components clone a parsed `<template>` and find bindings by child path. createElement was measured and kept as an option for tiny rows. |
| [0005 Server rendering at build time with happy-dom](0005-ssr-at-build-time-with-happy-dom.md) | Accepted (v0.16), to revisit ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75)) | Pages render once at build time inside a simulated DOM. |
| [0006 Adopt-and-bind hydration](0006-adopt-and-bind-hydration.md) | Accepted (v0.16), markers changed by [0016](0016-templates-as-dom-code.md) | The client adopts server-rendered DOM through `data-p-*` markers instead of rebuilding it. |
| [0007 Zero JS for static pages, page-level hydration](0007-zero-js-static-pages-page-level-hydration.md) | Accepted (v0.17), to be extended by islands ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)) | A page with no reactive code ships no JS. Any other page hydrates as a whole. |
| [0008 Monorepo layout](0008-monorepo-layout.md) | Accepted (v0.17) | `packages/`, `apps/`, `examples/`, `benchmarks/` in one Bun workspace. |
| [0009 Compiled closures instead of `eval`](0009-compiled-closures-instead-of-eval.md) | Accepted (v0.18), markup format replaced by [0016](0016-templates-as-dom-code.md) | Every template expression compiles to a closure, so pages run under `script-src 'self'`. |
| [0010 Strict style CSP](0010-strict-style-csp.md) | Accepted (v0.18) | Component CSS ships as one linked stylesheet per page, and static inline styles become classes. |
| [0011 Event delegation on the document](0011-event-delegation-on-document.md) | Accepted (v0.18), to revisit ([#11](https://github.com/iam-mrkeyboard/pulse-js/issues/11), [#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64), [#65](https://github.com/iam-mrkeyboard/pulse-js/issues/65)) | One listener per event type on `document`, with the handler found from the event target. |
| [0012 Rename to Sokudo](0012-rename-to-sokudo.md) | Accepted (unreleased), amended by the owner on 2026-12-18 | npm packages, CLI and config are Sokudo. The repository and DOM tags are renamed too, and `.pulse` stays. |
| [0013 Versioning before 1.0](0013-versioning-before-1-0.md) | Accepted (owner, 2026-12-18) | A minor release may break with a CHANGELOG migration note. A patch never breaks. |
| [0014 Bun now, Vite plugin after 1.0](0014-bun-now-vite-plugin-later.md) | Accepted (owner, 2026-12-18) | Keep Bun as the toolchain and isolate Bun calls, then add a Vite plugin after 1.0 for Node users. See [research](../research/bun-vs-vite.md). |
| [0015 Reactive core](0015-reactive-core.md) | Proposed (2026-12-22) | A write marks what depends on it, then each affected effect runs once. Effects own what they create, and errors stay in their effect. |
| [0016 Templates compile to plain DOM code](0016-templates-as-dom-code.md) | Proposed (2026-12-22) | The compiler prints the code that renders and hydrates each part of a template. The runtime no longer interprets markup. |
| [0017 List updates rows in place](0017-list-updates-in-place.md) | Proposed (2026-12-22) | A changed item updates its row's values. One reactive node per row runs its simple bindings together. |
| [0018 Scripts are JavaScript, and a signal's name is its value](0018-scripts-as-javascript.md) | Proposed (2026-12-22) | Every statement of a script runs. Scripts and templates share one rule for reading state, and what cannot work fails the build with its place. |
| [0019 Nothing is added around a component](0019-no-wrapper-elements.md) | Proposed (2026-12-23) | A component that is one element is that element. Everything else is a range of nodes between two comments. |
| [0020 State is plain JavaScript, and signals are hidden](0020-plain-javascript-state.md) | Accepted (owner, 2026-12-28), for v0.21, built | `let` is state and a `const` made from it follows. The compiler turns them into signals. `when`, `if={…}` and shared `.pulse` scripts replace effects, `<Show>` and stores. |
| [0021 Component files end in `.soku`](0021-soku-file-extension.md) | Accepted (owner, 2026-12-29), for v0.21, built | `.pulse` keeps working in v0.21 with a warning, and one command changes an app. |
| [0022 `if` ends what it hides](0022-if-ends-what-it-hides.md) | Accepted (owner, 2027-01-01), for v0.21 | A part with `if={…}` is there or not. `<Show>` keeps what it hides until it is removed, and `hidden={…}` keeps a part on the page. |
| [0023 An effect is written `always`](0023-always.md) | Accepted (owner, 2027-01-01), for v0.21 | `always(() => { … })` runs now, and again when something that it read is different. `createEffect` is the same function, and keeps working in v0.21. |

## Writing a record

Use the next number and this shape:

```markdown
# 00NN Short title

**Status** Proposed | Accepted (version or date) | Superseded by 00NN.

**Context.** The problem and the forces at play, with measurements where they exist.

**Decision.** What was chosen.

**Consequence.** What becomes easier or harder, and what must now be true.
```

Add a record when a choice changes the `.pulse` format, a public API, the compiler–runtime contract, the security guarantees or the toolchain. When a decision changes, write a new record that names the one it supersedes, and update the status column above.
