# 0003 `.pulse` single-file components, HTML first

**Status** Accepted since v0.6.0 (2025-01-15). Extended by [0012](0012-rename-to-sokudo.md): the extension stays `.pulse` after the rename (owner, 2026-12-18).

**Context.** Components can be written as JavaScript that returns markup (JSX), or as HTML with embedded expressions (Svelte, Vue, Astro). HTML-first files are readable by people who know HTML. They compile to static markup that can be cloned, and they keep static content out of JavaScript, which is what makes zero-JS pages possible.

**Decision.** A component is a `.pulse` file with an optional `<script>`, an optional `<style>` and a template. The template is HTML with `{expression}` interpolation, `on*` handlers, `bind:` directives and two primitives, `<List>` and `<Show>`. The format is specified in [specs 01](../specs/01-sfc-format.md).

**Consequence.**

- The compiler owns the format, so it can emit closures, scoped CSS and static markup without runtime parsing ([0009](0009-compiled-closures-instead-of-eval.md), [0004](0004-template-cloning-with-path-walk.md)).
- Editors need a language extension (`packages/vscode-extension`), and TypeScript support has to be built into the compiler ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68)).
- The script block must be compiled with a real JavaScript parser. It is since [0018](0018-scripts-as-javascript.md). The v0.18 regex extraction was the root cause of several bugs ([#80](https://github.com/iam-mrkeyboard/pulse-js/issues/80)).
