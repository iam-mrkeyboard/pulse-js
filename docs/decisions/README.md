# Decision records

**Status** Skeleton: the records below are planned. Each is written in step 3 of the docs plan from the CHANGELOG, the code and the owner interview of 2026-12-18.

These records explain why Sokudo is built the way it is. Progress on the work they lead to is tracked in the [roadmap](../roadmap.md).

| Record | Status | Decision |
| --- | --- | --- |
| 0001 Bun-native toolchain | Accepted | Bun runs the dev server, build, SSR, tests and CLI. See [research](../research/bun-vs-vite.md). |
| 0002 Signals and direct DOM updates | Accepted | Fine-grained signals update DOM nodes directly. No virtual DOM. |
| 0003 `.pulse` single-file components | Accepted, extended by 0012 | HTML-first files with `<script>`, template and `<style>`. The extension stays `.pulse` (owner, 2026-12-18). |
| 0004 Template cloning with path walk | Accepted (v0.16) | Compiled components clone a parsed `<template>` and find bindings by child path. createElement was measured and kept as an option for tiny rows. |
| 0005 Server rendering at build time with happy-dom | Accepted, to revisit ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75)) | Pages render once at build time inside a simulated DOM. |
| 0006 Adopt-and-bind hydration | Accepted (v0.16) | The client adopts server-rendered DOM through `data-p-*` markers instead of rebuilding it. |
| 0007 Zero JS for static pages, page-level hydration | Accepted (v0.17), to be extended by islands ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)) | A page with no reactive code ships no JS. Any other page hydrates as a whole. |
| 0008 Monorepo layout | Accepted (v0.17) | `packages/`, `apps/`, `examples/`, `benchmarks/` in one Bun workspace. |
| 0009 Compiled closures instead of `eval` | Accepted (v0.18) | Every template expression compiles to a closure, so pages run under `script-src 'self'`. |
| 0010 Strict style CSP | Accepted (v0.18) | Component CSS ships as one linked stylesheet per page, and static inline styles become classes. |
| 0011 Event delegation on the document | Accepted (v0.18), to revisit ([#11](https://github.com/iam-mrkeyboard/pulse-js/issues/11), [#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64), [#65](https://github.com/iam-mrkeyboard/pulse-js/issues/65)) | One listener per event type on `document`, with the handler found from the event target. |
| 0012 Rename to Sokudo | Accepted, amended by the owner on 2026-12-18 | npm packages, CLI and config are Sokudo. The repository and DOM tags are renamed too, and `.pulse` stays. |
| 0013 Versioning before 1.0 | Accepted (owner, 2026-12-18) | A minor release may break with a CHANGELOG migration note. A patch never breaks. |
| 0014 Bun now, Vite plugin after 1.0 | Proposed | Keep Bun as the toolchain and isolate Bun calls, then add a Vite plugin after 1.0 for Node users. See [research](../research/bun-vs-vite.md). |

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
