# Benchmarks

Method, rules and the latest results are in [docs/research/benchmarks.md](../docs/research/benchmarks.md).

| Folder | What it measures | How to run |
|--------|------------------|------------|
| [`js-framework-benchmark/`](js-framework-benchmark) | Sokudo keyed entry for [krausest/js-framework-benchmark](https://github.com/krausest/js-framework-benchmark): create, replace, update, select, swap, remove and clear rows. Results in `RESULTS.md`. | `bun js-framework-benchmark/build.ts <checkout>` puts the entry in a js-framework-benchmark checkout, compiled from `src/App.pulse` by this repository's compiler. Run the harness there, then `bun js-framework-benchmark/summary.ts <results folder> …` for the table. |
| [`micro/`](micro) | Headless-Chrome micro benchmarks: compiled component creation, signal updates, List reconcile, hydrate versus remount. Results in `RESULTS.md`. | `bun run bench` from the repository root (needs Chrome). |

`bun runtime-size.ts` prints the size of the whole client runtime, or of an older release's.

`js-framework-benchmark/pulse-runtime/`, `sync-runtime.sh` and `src/App.compiled.js` belong to the runs of September 2026. Nothing uses them now ([#23](https://github.com/iam-mrkeyboard/pulse-js/issues/23)).
