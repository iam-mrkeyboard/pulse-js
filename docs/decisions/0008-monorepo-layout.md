# 0008 Monorepo layout

**Status** Accepted in v0.17.0 (2026-09-26). Further package splitting is open ([#20](https://github.com/iam-mrkeyboard/pulse-js/issues/20)).

**Context.** Until v0.16 the repository had `pulse-framework/`, `pulse-app/`, `extension/` and `bench/` at the root, with separate lockfiles and scratch scripts mixed in. Builds and CI could not treat it as one project.

**Decision.** One Bun workspace with one root lockfile:

```text
packages/sokudo            the framework: runtime, compiler, SSR, dev server, build, CLI (npm "sokudo")
packages/create-sokudo     the scaffolder (npm "create-sokudo")
packages/vscode-extension  the editor extension (own lockfile and version, not a workspace)
apps/docs                  the documentation site, built with Sokudo
examples/counter           the smallest complete app
benchmarks/                js-framework-benchmark entry and micro benchmarks
docs/                      engineering docs (added December 2026)
```

One package exposes subpath exports (`sokudo`, `sokudo/runtime`, `sokudo/runtime/dom`, `…/list`, `…/show`, `…/hydration`, `sokudo/compiler`, `sokudo/cli`), the way `svelte` does. Root scripts run build, test, typecheck, dev and bench.

**Consequence.**

- Apps depend on the framework with `workspace:*`, so the docs site and examples test every change.
- The VS Code extension stays outside the workspace and outside CI, which is how its packaging bugs went unnoticed ([#55](https://github.com/iam-mrkeyboard/pulse-js/issues/55), [#59](https://github.com/iam-mrkeyboard/pulse-js/issues/59)).
- `packages/sokudo` mixes browser and build-time code, and the compiler lives under `src/server/`. Whether to split it (runtime, compiler, server, CLI) is [#20](https://github.com/iam-mrkeyboard/pulse-js/issues/20). Any split keeps the public import paths working.
- The js-framework-benchmark entry needs a vendored runtime copy, which drifts ([#23](https://github.com/iam-mrkeyboard/pulse-js/issues/23)).
