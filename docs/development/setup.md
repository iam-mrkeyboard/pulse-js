# Development setup

**Updated** 2026-12-19. This is the single description of the repository layout. Other files link here instead of copying the tree.

## Requirements

| Tool | Version | Needed for |
| --- | --- | --- |
| [Bun](https://bun.sh) | 1.4 or later (development uses 1.4.5). `package.json` still says `>=1.0.0`, which is untested ([#22](https://github.com/iam-mrkeyboard/pulse-js/issues/22)). | Everything: install, build, test, dev server |
| Git | Any recent | Cloning, commits |
| Google Chrome or Chromium | Recent | Micro benchmarks (`benchmarks/micro` drives it through Puppeteer) and manual hydration checks |
| Node.js | 20 or later | Only for packaging the VS Code extension (`vsce`) |

## Install and build

```bash
git clone https://github.com/iam-mrkeyboard/pulse-js.git
cd pulse-js
bun install              # all workspaces, one lockfile
bun run build            # framework, then docs site, then examples
bun test                 # framework test suite
bun run dev              # docs site dev server on http://localhost:3000
```

| Script (repository root) | What it does |
| --- | --- |
| `bun run build:sokudo` | Builds `packages/sokudo` into `dist/`: library, compiler, CLI, browser runtime, type declarations |
| `bun run build:docs` | Builds `apps/docs` with the workspace framework |
| `bun run build:examples` | Builds `examples/counter` |
| `bun run typecheck` | `tsc` on the framework, then on the apps (`tsconfig.apps.json`) |
| `bun run bench` | Runs the micro benchmarks in headless Chrome |
| `bun run clean` | Removes every `dist/` and `.sokudo/` cache |

The apps depend on the framework with `workspace:*` and import its `dist/`. Run `bun run build:sokudo` after changing framework code and before building an app.

## Repository layout

```text
pulse-js/                       (to be renamed "sokudo", #86)
├── packages/
│   ├── sokudo/                 npm "sokudo": runtime, compiler, SSR, dev server, build, CLI
│   │   ├── src/runtime/        browser runtime: core, dom, hydration, primitives/{list,show}
│   │   ├── src/server/         compiler (component, template, script), SSR, dev server, HMR
│   │   ├── src/bundler/        SokudoBundler, dependency analysis, CSS and HTML parsers
│   │   ├── src/cli/            the `sokudo` command
│   │   ├── tests/              bun:test suite (run from the repository root)
│   │   └── scripts/            build-runtime.ts
│   ├── create-sokudo/          npm "create-sokudo": `bun create sokudo`, templates/basic
│   └── vscode-extension/       VS Code language support (own lockfile and version)
├── apps/docs/                  documentation website, built with Sokudo
├── examples/counter/           smallest complete app
├── benchmarks/
│   ├── js-framework-benchmark/ keyed entry for krausest/js-framework-benchmark
│   └── micro/                  Puppeteer micro benchmarks (a workspace)
├── docs/                       engineering docs: specs, roadmap, decisions, architecture, research
├── .github/workflows/ci.yml    CI
├── bunfig.toml                 `bun test` root and preload
├── CHANGELOG.md, CONTRIBUTING.md, SECURITY.md, LICENSE, README.md
```

What each part does at runtime is in [architecture/system.md](../architecture/system.md). Why the repository is shaped this way is [decision 0008](../decisions/0008-monorepo-layout.md).

## Keeping the benchmark runtime in sync

The js-framework-benchmark entry uses a vendored copy of the runtime. After changing `packages/sokudo/src/runtime`, refresh it with `bun run --cwd benchmarks/js-framework-benchmark sync-runtime`. The copy has already drifted ([#23](https://github.com/iam-mrkeyboard/pulse-js/issues/23)); the fix is to build the entry from the workspace package.

## Working on an app against local framework changes

1. Change code in `packages/sokudo/src`.
2. `bun run build:sokudo`.
3. `bun run dev` (docs site) or `bun run --cwd examples/counter dev`.

The dev server reloads the page on file changes in the app, but not when the framework's `dist/` changes ([#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78)). Restart it after rebuilding the framework.

## Working on the VS Code extension

The extension is not a Bun workspace and not built by CI ([#55](https://github.com/iam-mrkeyboard/pulse-js/issues/55), [#59](https://github.com/iam-mrkeyboard/pulse-js/issues/59)).

```bash
cd packages/vscode-extension
bun install              # its own bun.lock; not a root workspace
bun run compile          # tsc for client and server
bun run package          # vsce package → .vsix
```

To try it, open the folder in VS Code and press F5 to launch an Extension Development Host. Its npm name is still `pulse-framework` and its version is 1.5.0, separate from the framework's ([#87](https://github.com/iam-mrkeyboard/pulse-js/issues/87)).
