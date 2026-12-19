# Benchmarks

Method, rules and the latest results are in [docs/research/benchmarks.md](../docs/research/benchmarks.md).

| Folder | What it measures | How to run |
|--------|------------------|------------|
| [`js-framework-benchmark/`](js-framework-benchmark) | Sokudo keyed entry for [krausest/js-framework-benchmark](https://github.com/krausest/js-framework-benchmark): create, replace, update, select, swap, remove and clear rows. Results in `RESULTS.md`. | Run `bun run sync-runtime` here so `pulse-runtime/` matches `packages/sokudo/src/runtime`. Copy this folder to `frameworks/keyed/sokudo` in a js-framework-benchmark checkout, then run `bun run build-prod` and the harness's `benchmarkRunner`. |
| [`micro/`](micro) | Headless-Chrome micro benchmarks: compiled component creation, signal updates, List reconcile, hydrate versus remount. Results in `RESULTS.md`. | `bun run bench` from the repository root (needs Chrome). |

`js-framework-benchmark/pulse-runtime/` is a vendored copy because the harness builds each framework folder in isolation. It was last synced for v0.17 and has drifted from the current runtime ([#23](https://github.com/iam-mrkeyboard/pulse-js/issues/23)), so its published results do not describe today's runtime.
