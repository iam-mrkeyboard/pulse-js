# 0004 Template cloning with path walk

**Status** Accepted in v0.16.0 (2026-09-24), by measurement. Extended by [0016](0016-templates-as-dom-code.md): the walk is compiled, and markup that changes the paths fails the build.

**Context.** A compiled component can build its DOM in three ways:

- by cloning a parsed `<template>` and finding bound nodes by child index
- by calling `createElement` for every node
- by setting `innerHTML` for every instance

The v0.16 micro benchmarks measured all three on 1,000 and 10,000 rows ([micro results](../../benchmarks/micro/RESULTS.md)):

| Approach | 1,000 rows | 10,000 rows | Correct for reactive bindings |
| --- | ---: | ---: | --- |
| `cloneNode` + path walk | 3.4 ms | 37.4 ms | Yes |
| `createElement` chains | 2.9 ms | 28.0 ms | Yes |
| `innerHTML` per instance | 3.2 ms | 31.2 ms | No: no stable node references, and user data would be parsed as HTML |

**Decision.** Compiled components clone a `<template>` that is parsed once per component, then reach each bound node by a precomputed path of child indexes. List rows and Show branches do the same, with one template per List or Show. `createElement` remains an option for small trees that JavaScript owns completely. `innerHTML` is never used per instance.

**Consequence.**

- Cloning is the direct compile of HTML markup and keeps the emitted code small. On this row shape it stays within about 20–30% of `createElement`.
- Paths depend on the exact DOM the parser produces. Whitespace, comments and HTML's content-model rules all change paths, which makes `<table>` and `<ul>` content fragile ([#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81), [#82](https://github.com/iam-mrkeyboard/pulse-js/issues/82)).
- Revisit if richer static trees change the ranking. A mixed strategy (clone large static trees, `createElement` small rows) is allowed by this decision.
