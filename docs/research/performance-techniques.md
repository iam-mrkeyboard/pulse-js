# Performance techniques: what other frameworks do, and what Sokudo should take

**Updated** 2026-12-19. Sizes are from [benchmarks](benchmarks.md), measured on 2026-12-19. Each technique ends with a verdict: **Adopt**, **Spike** (try it and measure before deciding), or **Skip**.

## Size

### How Preact stays small

Preact 11 (stable 2026-09-29, [InfoQ](https://infoq.com/news/2026/12/preact-11-stable)) measured 5,077 B gzip for all of its core, and 5,441 B for a counter with hooks.

- **Property mangling.** Internal properties are written with a `_` prefix (`_children`, `_dom`) and renamed to one or two characters at build time by terser, driven by a [`mangle.json`](https://www.github.com/preactjs/preact/blob/main/mangle.json). Because most internal properties appear on only one kind of object, short names can be reused safely. Names that devtools read are listed as reserved.
- **Features in separate entry points.** Hooks, compat, debug and devtools are subpackages (`preact/hooks`, `preact/debug`). The core does not pay for them ([DeepWiki](https://deepwiki.com/preactjs/preact)).
- **Debug code outside the production build.** Warnings live in `preact/debug`, which apps import only in development.
- **Size is reviewed on every change.** The team treats bytes as a feature.

**How Sokudo can go further than Preact.** Preact has to ship its whole diffing algorithm because it cannot know at build time what a component will render. Sokudo's compiler does know. It can import only the runtime paths a page uses:

| Technique | Measured or estimated effect on the counter page (4,642 B gzip) | Verdict |
| --- | --- | --- |
| Split `mountPrimitives` in `dom.ts` into List, Show, child-component and adoption parts, and have the compiler import only the parts a component uses | `dom` is 4,267 B gzip alone; a counter needs template cloning, text bindings, delegation and root adoption. Estimate: page under 2.5 KB gzip | **Done**, 3,372 B with the larger new core ([0016](../decisions/0016-templates-as-dom-code.md), [#96](https://github.com/iam-mrkeyboard/pulse-js/issues/96)) |
| Remove the dead islands loader in `hydration.ts`, which also runs a DOM query on every page | Removes `hydrateAll` and its strings | **Adopt** (v0.19, [#96](https://github.com/iam-mrkeyboard/pulse-js/issues/96)) |
| Development warnings only in development (`if (__DEV__)` replaced at build time) | −12% measured, with terser | **Adopt** (v0.20) |
| terser with several compress passes for the final build, or Bun's minifier once it matches | −6% measured | **Spike**: compare build time cost |
| Mangle internal properties (`_hydrationNode`, `__pulseHandlers`, `__pulseAdopted`), Preact style | Not measured. These names appear 3–8 times each in the counter bundle. | **Adopt** for internal names. Contract names in [the contract](../architecture/compiler-runtime-contract.md) stay readable. |
| Shorter emitted attribute names (`data-on-click` → `data-c`) | Saves bytes in HTML and JS | **Skip** until the contract rename ([#83](https://github.com/iam-mrkeyboard/pulse-js/issues/83)), then decide once |

### How Svelte and Solid grew

Svelte 4 was known for tiny output. The measured Svelte 5 counter is 10,905 B gzip, and the Solid 2 counter is 11,546 B gzip. Both added deep proxies, async and transitions to the core that every app pays for. **Lesson for Sokudo:** every new runtime feature (stores, async, transitions) must be its own module that the compiler imports only when the component uses it. This is a rule, not an optimization ([big ideas](big-ideas.md#1-pay-only-for-what-a-page-uses)).

## Update speed

### Imba's memoized DOM

Imba compiles tags into code that keeps a reference to each created element and remembers each dynamic value. After an event it re-runs the render function. The function compares each value with the remembered one and touches the DOM only where a value changed. No virtual DOM objects are created, so almost no garbage is produced per update ([the author's explanation](https://www.freecodecamp.org/news/the-virtual-dom-is-slow-meet-the-memoized-dom-bb19f546cc52/)). The benchmark claims come from Imba's author and have not been independently checked. The technique is built into the Imba language and cannot be used separately.

| Idea from Imba | For Sokudo | Verdict |
| --- | --- | --- |
| No allocation on update | Sokudo's direct writes already allocate nothing per text update, but the reactive core allocates a `Set` per node for dependencies. | **Adopt** as a goal: measure garbage per update in the micro benchmarks. |
| Re-render on every event, compare values | Work grows with the size of the mounted tree, even when one value changed. Signals do work only for what changed. | **Skip**. Sokudo's signals are the better model for large pages. |
| Compile static and dynamic parts apart | Already done: static markup is in the template, only bindings run code. | Already in place |
| One language for markup, style and logic, with built-in router and CSS | Costs every page bytes (the Imba counter is 12,353 B gzip) and forces a new language. | **Skip** |

### alien-signals (adopted by Vue 3.6)

Vue 3.6's reactivity was rewritten on [alien-signals](https://github.com/stackblitz/alien-signals), which its authors and Vue report as faster and lighter on memory ([Vue 3.6 coverage](https://dev.to/grimicorn/vue-36-vapor-mode-opt-out-of-the-virtual-dom-50en)). Its design:

- dependencies kept as linked lists instead of `Set`s
- a push-then-pull update that marks dirty nodes and computes each derived value at most once, in order, without glitches

Sokudo's v0.18 `core.ts` used a `Set` of subscribers per signal and a `Set` of dependencies per effect, ran effects synchronously, and had no glitch-free ordering or owner tree ([#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29), [#30](https://github.com/iam-mrkeyboard/pulse-js/issues/30), [#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31)).

**Verdict: Spike.** Rewrite the core on the same algorithm (MIT-licensed, study the source) rather than importing the package. That fixes the v0.19 correctness issues and should reduce memory. Keep the size budget: the whole Sokudo core is 789 B gzip today, and alien-signals with all exports is 1,935 B. Measure create, update and dispose on 10,000 nodes before and after. Done in [decision 0015](../decisions/0015-reactive-core.md).

### Solid 2 and Vue Vapor: compiled templates confirm the direction

Vue 3.6's opt-in Vapor mode compiles templates straight to DOM operations without a virtual DOM, and Vapor and virtual-DOM components can mix in one tree ([OpenReplay](https://blog.openreplay.com/vue-vapor-mode/)). Solid has done the same since 1.0. Sokudo's [template cloning](../decisions/0004-template-cloning-with-path-walk.md) is the same family. Two of the largest frameworks moving this way confirms the architecture. **Verdict:** no change. Study Vapor's compiler output for how it handles dynamic components and slots.

### Solid 2 and Svelte 5: async inside the reactive graph

Solid 2 lets a computation return a Promise. The graph tracks pending state, supports optimistic values, and suspends and resumes automatically ([alternativeto](https://alternativeto.net/news/2026/11/solid-2-0-reaches-stable-after-five-years-rebuilding-async-into-its-reactive-core/), [InfoQ](https://www.infoq.com/news/2026/05/solidjs-2-async/)). Svelte 5 has experimental `await` in markup, running independent awaits in parallel ([docs](https://svelte.dev/docs/svelte/await-expressions)).

**Verdict: Spike after v0.22.** Data loading at build time (`load()`, [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71)) covers the content-site case without runtime async. Client async belongs in an optional module so static and simple pages don't pay for it.

### Block templates (ivi, blockdom)

[ivi](https://github.com/localvoid/ivi) compiles templates into compact data (opcodes) that a small shared interpreter turns into DOM. Each extra component adds data rather than generated code. Sokudo generates code per component, which is fast but may grow page size with many components.

**Verdict: Spike** once "bytes per added component" is measured ([benchmarks](benchmarks.md#not-yet-measured)). If it is high, switch the emit of static structure to data.

### Lessons from js-framework-benchmark

From the study in [benchmarks](benchmarks.md#what-the-benchmarks-results-and-issues-teach):

| Lesson | Verdict |
| --- | --- |
| The fastest idiomatic entries (thane, mikado, ivi, Solid 1) combine compiled templates, signals or targeted updates, and a runtime of about 4–5 KB compressed. That is Sokudo's design. | Confirms [0002](../decisions/0002-signals-and-direct-dom-updates.md) and [0004](../decisions/0004-template-cloning-with-path-walk.md) |
| Memory spreads further than CPU (1.17× to 3.65× vanilla among idiomatic entries). Preact with signals is fast enough but uses 3.65× memory. | **Adopt:** measure memory in the micro benchmarks before the core rewrite ([big ideas](big-ideas.md#8-a-faster-correct-reactive-core)) |
| Framework-level event delegation is allowed and fast; entry-level delegation gets a note. | Keep [0011](../decisions/0011-event-delegation-on-document.md); fix propagation |
| Selection as one id plus a selector is the expected idiom. | Already in place (`createSelector`) |
| Swap rows must move existing nodes (#694). | Already in place (prefix and suffix reconcile with a Map) |
| Several frameworks fail the benchmark's strict CSP check. | A public place to show Sokudo's lead ([big ideas](big-ideas.md#13-enter-js-framework-benchmark-with-a-clean-entry)) |

## Startup: hydration, islands and resumability

| Approach | Who | What the browser runs on load |
| --- | --- | --- |
| Whole-page hydration | Sokudo today for interactive pages, SvelteKit, SolidStart | Every component on the page |
| Islands | Astro (`client:load`, `client:idle`, `client:visible`) | Only the interactive components, optionally later |
| Resumability | Qwik ([2.0 RC](https://infoq.com/news/2026/11/quik-2-streaming)), Marko 6 | Nothing until the user interacts. Listeners and state are serialized in HTML, and handler code loads on the first event. |
| Zero JS | Sokudo static pages, Astro by default | Nothing |

Sokudo is closer to resumability than it looks:

- Handlers are already found by one listener on `document` ([0011](../decisions/0011-event-delegation-on-document.md)).
- Handler references are already strings in the HTML (`data-on-click="k3x9a1:1"`).
- Server markers already describe where state is bound ([0006](../decisions/0006-adopt-and-bind-hydration.md)).

What is missing is loading a component's code only when its first event arrives, and restoring its signal values from the HTML instead of re-running the script.

**Verdict:** islands first for 1.0 ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)), designed so that "hydrate on first interaction" can be added later ([big ideas](big-ideas.md#4-islands-that-wake-on-first-interaction)).

## Source code worth studying

| Project | License | What to learn |
| --- | --- | --- |
| [alien-signals](https://github.com/stackblitz/alien-signals) | MIT | Linked-list dependency graph, glitch-free push-pull |
| [Solid dom-expressions](https://github.com/ryansolid/dom-expressions) | MIT | Template compile, event delegation that emulates bubbling (the fix for [#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64)) |
| [Preact](https://github.com/preactjs/preact) | MIT | `mangle.json`, size discipline, debug as a separate entry |
| [Vue core, Vapor compiler](https://github.com/vuejs/core) | MIT | Compiled templates with dynamic components and slots |
| [Svelte](https://github.com/sveltejs/svelte) | MIT | Compiler that is independent of any bundler, string SSR output ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75)) |
| [Qwik](https://github.com/QwikDev/qwik) | MIT | Serializing state and listeners into HTML |
| [Marko](https://github.com/marko-js/marko) | MIT | Compiler-driven partial hydration, out-of-order streaming |
| [ivi](https://github.com/localvoid/ivi) | MIT | Template opcodes |
| [Astro](https://github.com/withastro/astro) | MIT | Island directives and loading strategies |
