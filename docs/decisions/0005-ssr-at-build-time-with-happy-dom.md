# 0005 Server rendering at build time with happy-dom

**Status** Accepted in v0.16.0 (2026-09-24). To be revisited before v0.22 ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75)).

**Context.** Before v0.16 the production build shipped an empty `<body>` on every page, because nothing produced the page HTML (CHANGELOG, v0.16.0 Fixed). Sokudo needed server-rendered HTML for first paint, SEO and zero-JS pages. Compiled components build DOM with `document`, `<template>` and `cloneNode`. The fastest way to get HTML from them was to run the same code against a simulated DOM and serialize the result.

**Decision.** `sokudo build` registers happy-dom's globals, imports each page's compiled component, renders it into `<div id="app">` with `data-p-*` hydration markers, and serializes the HTML. The same components run in the browser for hydration. Bun's own `fetch`, `Response`, `Request` and `Headers` are kept, so the dev server still works.

**Consequence.**

- One code path for client and server rendering, so markup and hydration paths agree by construction.
- Page code sees a fake browser during the build: `typeof window` is not `'undefined'`, and a simulated user agent and viewport can leak into HTML ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75)).
- A DOM parser applies HTML content-model rules, such as foster-parenting elements out of tables, which a string renderer would not ([#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81), [#82](https://github.com/iam-mrkeyboard/pulse-js/issues/82)).
- happy-dom is bundled into the package's `dist`. It is the largest dependency a future Node or Vite path would carry ([research](../research/bun-vs-vite.md#open-questions)).
- The alternative is a string-emitting server compile target, as Svelte and Solid use. It must be measured for build time and correctness before v0.22, where `load()` and request-time rendering depend on this choice.
