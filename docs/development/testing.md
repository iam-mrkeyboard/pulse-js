# Testing

**Updated** 2026-12-19. Every change must keep all four checks green: tests, typecheck, framework build and app builds. A spec requirement counts as Met only when a test checks it ([specs](../specs/)).

## Test suites

| Check | Command (repository root) | What it covers |
| --- | --- | --- |
| Unit and integration tests | `bun test` | 20 test files in `packages/sokudo/tests` (101 tests on 2026-12-18). `bunfig.toml` sets the test root and preloads `tests/setup.ts`. |
| Typecheck | `bun run typecheck` | The framework (`packages/sokudo/tsconfig.json`) and the apps (`tsconfig.apps.json`) |
| Framework build | `bun run build:sokudo` | The published `dist/`: library, compiler, CLI, browser runtime, declarations |
| App builds | `bun run build:docs && bun run build:examples` | All 30 docs pages and the counter example, built with the workspace framework. This is the widest integration test. |

Run one file with `bun test packages/sokudo/tests/list.test.ts`, or one test by name with `bun test -t "swap reuses both nodes"`.

## What the test files cover

| Area | Files |
| --- | --- |
| Reactive core | `core.test.ts` |
| Compiler | `script.test.ts`, `scope-fuzz.test.ts`, `compiler.test.ts`, `compiler-v017.test.ts`, `component-props.test.ts`, `scope-id.test.ts` |
| DOM runtime and lists | `dom.test.ts`, `list.test.ts`, `counter.test.ts` |
| Hydration | `hydration.test.ts`, `hydration-bindings.test.ts`, `hydrate-devserver.test.ts` |
| Build and SSR | `ssr-build.test.ts`, `build-output.test.ts`, `integration.test.ts` |
| Security | `no-eval.test.ts`, `strict-style-csp.test.ts`, `dev-csp.test.ts` |
| Repository rules | `repo-hygiene.test.ts`, `typecheck-config.test.ts`, `version.test.ts` |

`tests/helpers/fixture.ts` builds a throwaway project from a map of file contents (`buildFixture({ 'src/pages/index.pulse': … })`), runs the real build, and returns the output paths. Use it for any behavior that crosses compiler, SSR and runtime.

## Hydration and CSP checks in a real browser

The tests run in happy-dom. Hydration and CSP must also be checked in a real browser before a release, until this is automated with Playwright ([#28](https://github.com/iam-mrkeyboard/pulse-js/issues/28)).

1. Build the docs site: `bun run build:sokudo && bun run build:docs`.
2. Serve `apps/docs/dist` with a strict CSP header. Save this as a scratch file (not in the repository) and run `bun serve-csp.ts apps/docs/dist`:

   ```ts
   const root = process.argv[2] ?? 'dist';
   const server = Bun.serve({
     port: 4173,
     async fetch(req) {
       let p = new URL(req.url).pathname;
       if (p.endsWith('/')) p += 'index.html';
       let f = Bun.file(root + p);
       if (!(await f.exists())) f = Bun.file(root + p + '/index.html');
       if (!(await f.exists())) return new Response('Not found', { status: 404 });
       return new Response(f, { headers: { 'Content-Security-Policy': "default-src 'self'" } });
     },
   });
   console.log(`http://localhost:${server.port}`);
   ```

3. Open every page in Chrome with DevTools open. Each page must show:
   - 0 CSP violations in the console
   - 0 hydration warnings (`[Sokudo] Hydration mismatch`, `No SSR root found`)
   - working interactive parts (counters count, lists reorder, Show toggles)
   - no visual difference from `sokudo dev`
4. Record the result in the release review ([roadmap](../roadmap.md#release-review-gate)).

## Writing tests

- **Every bug fix adds a test that fails before the fix.** Name it after the behavior, not the issue number, and mention the issue in a comment.
- **Every spec requirement marked Met names its test** in the spec's acceptance column. When a requirement becomes Met, add the test and update the spec in the same pull request.
- **Test through the real pipeline.** Prefer `buildFixture` over calling internal functions, so tests survive refactors (the compiler rewrite in [#80](https://github.com/iam-mrkeyboard/pulse-js/issues/80) will replace most internals).
- **Check what the user sees.** Assert rendered text, attributes and events, not the shape of generated code. Exception: security tests (`no-eval`, CSP) assert on generated output on purpose.
- **No network, no fixed ports.** Dev server tests use port 0 and close the server in `afterAll`.
- **Performance changes need numbers.** A change that claims to be faster or smaller includes before and after figures from `bun run bench` or the size method in [benchmarks](../research/benchmarks.md).

## CI

`.github/workflows/ci.yml` runs on every push to `master` and every pull request, on `ubuntu-24.04`:

1. Checkout (`actions/checkout@v5`)
2. Set up Bun (`oven-sh/setup-bun@v2`, `bun-version: latest`)
3. `bun install --frozen-lockfile`
4. `bun run build:sokudo`
5. `bun run typecheck`
6. `bun test`
7. `bun run build:docs` and `bun run build:examples`

**Missing, and tracked:**

- **Supply chain and pinning ([#89](https://github.com/iam-mrkeyboard/pulse-js/issues/89)):** a pinned minimum Bun version alongside `latest`, actions pinned by SHA, and least-privilege tokens.
- **Browser and tooling coverage ([#28](https://github.com/iam-mrkeyboard/pulse-js/issues/28)):** real-browser tests with a CSP check on every docs page, lint and format, coverage, and the VS Code extension build.
- **Size budget ([#96](https://github.com/iam-mrkeyboard/pulse-js/issues/96), [big ideas](../research/big-ideas.md#2-a-size-budget-that-fails-the-build)):** fail when the runtime or counter page grows.
