# Testing

**Updated** 2026-12-30. Every change must keep all four checks green: tests, typecheck, framework build and app builds. A spec requirement counts as Met only when a test checks it ([specs](../specs/)).

## Test suites

| Check | Command (repository root) | What it covers |
| --- | --- | --- |
| Unit and integration tests | `bun test` | The test files in `packages/sokudo/tests`. `bunfig.toml` sets the test root and preloads `tests/setup.ts`. |
| Typecheck | `bun run typecheck` | The framework (`packages/sokudo/tsconfig.json`) and the apps (`tsconfig.apps.json`) |
| Framework build | `bun run build:sokudo` | The published `dist/`: library, compiler, CLI, browser runtime, declarations |
| App builds | `bun run build:docs && bun run build:examples` | Every page of the docs site and the counter example, built with the workspace framework. This is the widest integration test. |

What to run before a version is tagged, with the speed comparison, is in [testing before a release](release-testing.md).

Run one file with `bun test packages/sokudo/tests/list.test.ts`, or one test by name with `bun test -t "swap reuses both nodes"`.

## What the test files cover

| Area | Files |
| --- | --- |
| Reactive core | `core.test.ts`, `reactive-graph.test.ts`, `reactive-fuzz.test.ts`, `hidden-content.test.ts` |
| Compiler | `script.test.ts`, `scope-fuzz.test.ts`, `compiler.test.ts`, `compiler-v017.test.ts`, `component-props.test.ts`, `scope-id.test.ts`, `scope-css.test.ts` |
| DOM runtime and lists | `dom.test.ts`, `list.test.ts`, `counter.test.ts` |
| Hydration | `hydration.test.ts`, `hydration-bindings.test.ts`, `hydrate-devserver.test.ts` |
| Build and SSR | `ssr-build.test.ts`, `build-output.test.ts`, `integration.test.ts` |
| Security | `no-eval.test.ts`, `strict-style-csp.test.ts`, `dev-csp.test.ts` |
| Dev server | `dev-error-page.test.ts`, `dev-host.test.ts`, `dev-packages.test.ts`, `dev-csp.test.ts` |
| Command line and settings | `cli.test.ts`, `config.test.ts`, `create-sokudo.test.ts` |
| Documentation | `docs-samples.test.ts`: every code sample of the docs site and the READMEs compiles |
| Repository rules | `repo-hygiene.test.ts`, `typecheck-config.test.ts`, `version.test.ts` |

This is where to start, not the full list.

`tests/helpers/fixture.ts` builds a throwaway project from a map of file contents (`buildFixture({ 'src/pages/index.soku': … })`), runs the real build, and returns the output paths. Use it for any behavior that crosses compiler, SSR and runtime.

## Hydration and CSP checks in a real browser

The tests run in happy-dom. CI also checks every page in Chrome. To run it here:

```bash
bun run build
bun run check:pages       # the built docs site and counter, with default-src 'self'
bun run check:pages dev   # sokudo dev, with script-src 'self', compared with the built pages
```

It opens every page and clicks every button. A page fails on a console error or warning, an exception, a missing file, a CSP violation, text that changes when the page hydrates, something [axe](https://github.com/dequelabs/axe-core) finds that keeps people out (a field without a label, a button without a name, too little contrast, headings out of order), or a development page that looks different from the built one. It lists the buttons that changed nothing: check those by hand. Set `CHROME` if Chrome is not at `/usr/bin/google-chrome-stable`.

Record the result in the release review ([roadmap](../roadmap.md#release-review-gate)).

## The packages

```bash
bun run build:sokudo
bun run check:package
```

It packs `sokudo` and `create-sokudo`, makes an app with them outside this repository, installs, checks (`sokudo check`) and builds it, and clicks its counter in Chrome with `sokudo preview` and `sokudo dev`. It finds what the tests cannot: a file missing from the package, or an import that only works inside this repository.

## Writing tests

- **Every bug fix adds a test that fails before the fix.** Name it after the behavior, not the issue number, and mention the issue in a comment.
- **Every spec requirement marked Met names its test** in the spec's acceptance column. When a requirement becomes Met, add the test and update the spec in the same pull request.
- **Test through the real pipeline.** Prefer `buildFixture` over calling internal functions, so tests survive refactors.
- **Check what the user sees.** Assert rendered text, attributes and events, not the shape of generated code. Exception: security tests (`no-eval`, CSP) assert on generated output on purpose.
- **No network, no fixed ports.** Dev server tests use port 0 and close the server in `afterAll`.
- **Performance changes need numbers.** A change that claims to be faster or smaller includes before and after figures from `bun run bench` or the size method in [benchmarks](../research/benchmarks.md).

## CI

`.github/workflows/ci.yml` runs on every push to `master` and every pull request, on `ubuntu-24.04`:

| Job | What it runs |
| --- | --- |
| **test** | Install from the lock file, build, typecheck, `bun test`, and the docs site and example builds. Twice: on the oldest Bun we support, and on the one in `packageManager` (`package.json`). |
| **browser** | [Every page in Chrome](#hydration-and-csp-checks-in-a-real-browser), built and in development, and the [packages as a user gets them](#the-packages) |

The token can only read. Actions are pinned by commit, with the version in a comment, and Dependabot proposes updates once a month. To move to a new Bun, change `packageManager` and the workflow together; a test compares them.

**Missing, and tracked:**

- **Tooling ([#28](https://github.com/iam-mrkeyboard/pulse-js/issues/28)):** lint and format, test coverage, Windows and macOS, and the VS Code extension build.
