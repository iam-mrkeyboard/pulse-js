# Performance lab

Throwaway prototypes that test speed ideas before anyone changes the framework. Nothing here ships. Results and conclusions: [docs/research/performance-experiments.md](../../docs/research/performance-experiments.md).

```sh
cd benchmarks/lab
bun install
bun run build
bun run verify    # every variant must show the right rows
bun run cpu       # CPU time per operation (Linux only: reads /proc)
bun run heap      # memory per row
bun run hydrate   # CPU time to hydrate 1,000 rows
bun run graph     # reactive core shapes
bun run core      # this checkout's runtime against master's, same compiled apps
bun run calls     # rows that call a slow function
bun run page      # a real page on an emulated slow phone
bun run inline-css # docs site with inline CSS (run `bun run build` in the repo root first)
bun run nested    # rows with a component, Show and a nested List
```

Set `CHROME` if Chrome is not at `/usr/bin/google-chrome-stable`. `verify` reports an error for `cur`, `p1`, `p2` and `n-cur`: that is the stale-row bug in today's `List` ([#106](https://github.com/iam-mrkeyboard/pulse-js/issues/106)), not a lab fault.

| File | What it is |
| --- | --- |
| `src/core2.js` | Prototype reactive core |
| `core/` | Builds the same apps with this checkout and with a git ref, each with its own compiler and runtime (`bun core/build.ts <git ref>`) |
| `src/list2.js` | Prototype keyed list |
| `src/dom2.js` | Prototype event delegation |
| `nested/` | Rows with nested parts: today, two prototype designs, Solid, Svelte |
| `calls/` | Rows that call a slow function |
| `inline-css/` | The built docs site, linked against inline CSS, under strict CSP |
| `page/` | The same product page for each framework, server-rendered |
| `profile.mjs` | CPU profile of one variant and batch |
| `src/v-*` | One benchmark entry per variant (`cur` is compiled by the real compiler) |
