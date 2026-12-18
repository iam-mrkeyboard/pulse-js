# 0007 Zero JS for static pages, page-level hydration

**Status** Accepted in v0.17.0 (2026-09-26). To be extended by islands for 1.0 ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)).

**Context.** The README promised an islands architecture from v0.7, but the build did not deliver it. In v0.16 every page with any `let` in a component script was treated as interactive. The docs site shipped about 20 KB of JS on 23 of its pages, including blog posts with no interactivity (CHANGELOG, v0.17.0 Fixed).

**Decision.** The build classifies each component. A component needs client code only if its script uses signals, effects, lifecycle functions, the `state` object or browser APIs, or its markup has `on*` handlers or `bind:`. A page is interactive if it or any component it imports needs client code.

- A **static page** ships HTML and CSS only, with no script tag.
- An **interactive page** ships one hydration entry that hydrates the whole page from `#app`.

**Consequence.**

- The docs site went from 23 to 13 pages with JS, and total per-page JS fell from 472,513 B to 261,710 B (v0.17). A content site pays nothing for pages that don't use Sokudo's reactivity.
- One interactive component makes the whole page hydrate: static parts of that page are walked by the runtime and their code is in the bundle. This is not islands, and the README must not say it is ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)).
- For 1.0, islands extend this decision: only interactive components hydrate, optionally when idle or visible ([RN-FR-50](../specs/03-rendering-and-hydration.md#page-level-hydration-and-islands)). An older, unused islands loader (`hydrateAll`, `data-island`) is still in `runtime/hydration.ts` and is replaced by that work.
