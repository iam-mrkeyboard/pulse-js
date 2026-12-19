# ⚡ Sokudo

**A Bun-native web framework** that compiles `.pulse` components to direct DOM updates with fine-grained signals. Pages without interactivity ship no JavaScript, and production pages run under a strict Content Security Policy with no configuration.

[![Version](https://img.shields.io/badge/version-0.18.0-blue.svg)](https://github.com/iam-mrkeyboard/pulse-js)
[![CI](https://github.com/iam-mrkeyboard/pulse-js/actions/workflows/ci.yml/badge.svg)](https://github.com/iam-mrkeyboard/pulse-js/actions/workflows/ci.yml)
[![Bun](https://img.shields.io/badge/Bun-Native-black.svg)](https://bun.sh)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

## Status

Sokudo is **pre-1.0**. A minor release may break APIs, always with a migration note in the [CHANGELOG](CHANGELOG.md). The packages are **not on npm yet** ([#49](https://github.com/iam-mrkeyboard/pulse-js/issues/49)), so for now work from this repository. Plans are in the [roadmap](docs/roadmap.md).

## Features

- **Fine-grained reactivity.** Signals update the DOM nodes that depend on them. There is no virtual DOM, and a component function runs once.
- **Zero JS for static pages.** A page whose components use no signals, effects, handlers or `bind:` ships HTML and CSS only (17 of the 26 docs pages).
- **Server-rendered, then adopted.** Every page is rendered at build time. Interactive pages hydrate the existing DOM instead of rebuilding it.
- **Strict CSP by default.** Template expressions compile to closures, with no `eval` or `new Function`. Component CSS is a linked stylesheet. Production pages pass `default-src 'self'` with no nonce, hash or setting.
- **Scoped styles.** `<style>` in a component applies to that component.
- **Bun-native.** Bun installs, builds, serves and tests; no Vite needed.

**Not yet:** islands (today one interactive component hydrates its whole page, [#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)), TypeScript in `.pulse` files ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68)), dynamic routes and layouts ([#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44)), page `<head>` ([#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41)), and hot reload that keeps state ([#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78)). See the [feature gap matrix](docs/research/feature-gaps.md).

## Size

Measured 2026-12-18 and 2026-12-19 with Bun 1.4.5, gzip level 9 ([method](docs/research/benchmarks.md)):

| What | gzip |
| --- | ---: |
| Whole client runtime, every module and export | 7.2 KB |
| `examples/counter` interactive page, including hydration | 4.6 KB |
| A static page | 0 KB |

## Quick start

```bash
git clone https://github.com/iam-mrkeyboard/pulse-js.git
cd pulse-js
bun install
bun run build:sokudo     # build the framework
bun run dev              # docs site on http://localhost:3000
```

To start an app, copy [`examples/counter`](examples/counter), keep `"sokudo": "workspace:*"` while inside this repository, and run `bun run dev` or `bun run build`. Once published, `bun create sokudo my-app` will do this for you.

## A component

```html
<script>
  const [count, setCount] = createSignal(0);
  const doubled = createMemo(() => count() * 2);
</script>

<div class="counter">
  <h2>Count: {count}</h2>
  <p>Doubled: {doubled}</p>
  <button onClick={() => setCount(c => c + 1)}>Increment</button>
</div>

<style>
  .counter { padding: 2rem; text-align: center; }
</style>
```

`createSignal`, `createMemo`, `createEffect`, `batch`, `untrack`, `onCleanup`, `createSelector` and `createRoot` are available in every script without an import. The full format is in the [component spec](docs/specs/01-sfc-format.md).

## Packages

| Import | What it is |
| --- | --- |
| `sokudo` | Build API (`build`, `SokudoBundler`, `createDefaultConfig`), compiler, runtime re-exports, dev server |
| `sokudo/runtime` | Signals: `createSignal`, `createEffect`, `createMemo`, `batch`, … |
| `sokudo/runtime/dom`, `/list`, `/show`, `/hydration` | DOM helpers, `List`, `Show`, hydration |
| `sokudo/compiler` | The `.pulse` compiler |
| `sokudo/cli` | The `sokudo` command: `dev`, `build`, `preview`, `analyze` |

## Documentation

- [Engineering docs](docs/README.md): specs, roadmap, decisions, architecture, research
- [Development setup](docs/development/setup.md), including the repository layout
- [CHANGELOG](CHANGELOG.md), [CONTRIBUTING](CONTRIBUTING.md), [Code of Conduct](CODE_OF_CONDUCT.md), [Security policy](SECURITY.md)

## License

[MIT](LICENSE)
