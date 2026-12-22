# Specs 06: CLI, configuration and scaffolding

**Status** Describes v0.20 (`packages/sokudo/src/cli/`, `bundler/types.ts`, `packages/create-sokudo`). **Updated** 2026-12-23.

**User story.** I type one short command for each thing I want to do. Every option I set does what it says, and a mistake gets a clear message instead of being ignored.

Requirements are numbered `CLI-FR-n`.

## Commands

| Command | What it does |
| --- | --- |
| `sokudo dev` | Starts the development server ([specs 07](07-dev-server.md)) on port 3000 |
| `sokudo build` | Builds the site into `dist/` ([specs 05](05-build-output.md)) |
| `sokudo preview` | Serves `dist/` as a static site, with compressed files, on the dev port |
| `sokudo analyze` | Prints page and bundle sizes from `dist/manifest.json` |
| `sokudo clean` | Deletes `dist/` and the cache folders `.sokudo/` and `.pulse/` |
| `sokudo help` | Prints usage. `sokudo` with no command does the same. |

| Flag | Meaning |
| --- | --- |
| `-c, --config <path>` | Config file. Default: `sokudo.config.ts` in the current directory, or built-in defaults with a warning. |
| `-p, --port <n>` | Port for `dev` and `preview` |
| `--host [address]` | Open `dev` and `preview` to your network, or listen on one address |
| `-m, --minify` / `--no-minify` | Turn minification on or off for `build` |
| `-d, --debug` | Print stack traces and compiler detail |
| `-h, --help`, `-v, --version` | Usage, version |

| ID | Requirement | Status |
| --- | --- | --- |
| CLI-FR-1 | Exit code 0 on success, 1 on any failure, including a failed build and an unknown command. | Met (v0.19) |
| CLI-FR-2 | An unknown flag is rejected with the closest valid flag suggested. | Gap: silently ignored, [#74](https://github.com/iam-mrkeyboard/pulse-js/issues/74) |
| CLI-FR-3 | A busy port gives one clear line, or moves to the next free port and says so. | Gap: stack trace, [#74](https://github.com/iam-mrkeyboard/pulse-js/issues/74) |
| CLI-FR-4 | Every number the CLI prints is correct and meaningful (timings, sizes, rates). | Gap: "Cache Hit Rate: NaN%", [#74](https://github.com/iam-mrkeyboard/pulse-js/issues/74) |
| CLI-FR-5 | The help text makes no claim the benchmarks don't support. | Gap: "The Fastest Web Framework", [#74](https://github.com/iam-mrkeyboard/pulse-js/issues/74) |
| CLI-FR-6 | `sokudo check` type-checks `.pulse` files and exits non-zero on errors. | Planned for 1.0: [#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68) |
| CLI-FR-7 | Output contains no leftover Pulse names (`.pulse/` cache folder, banners). | Gap: [#83](https://github.com/iam-mrkeyboard/pulse-js/issues/83) |

## Configuration

`sokudo.config.ts` default-exports a config object, usually made with `createDefaultConfig({ … })` from `sokudo`. Every option:

| Option | Default | Notes |
| --- | --- | --- |
| `root` | current directory | |
| `srcDir` | `./src` | |
| `outDir` | `./dist` | |
| `publicDir` | `./public` | Copied as it is |
| `pages.dir` | `./src/pages` | |
| `build.minify` | `true` | |
| `build.sourcemap` | `false` | Source maps publish your source |
| `build.ssrErrors` | `'error'` | `'warn'` accepts interactive pages that can only run in a browser |
| `optimization.inlineCSS` | `false` | `true`, or `{ maxSize, csp }` ([specs 04](04-styling-and-csp.md#where-css-goes)) |
| `optimization.compress` | `'both'` | `'gzip'`, `'brotli'`, `'both'` or `false` |
| `devServer.port` | `3000` | |
| `devServer.host` | `'localhost'` | |
| `devServer.allowedHosts` | `[]` | More names to answer to, such as a tunnel's |
| `devServer.hmr` | `true` | Turns live reload on or off |
| `debug` | `false` | |

| ID | Requirement | Status |
| --- | --- | --- |
| CLI-FR-10 | Every option in the config type works. An option that is not implemented is not in the type. | Met (v0.20) |
| CLI-FR-11 | The config is checked when loaded. Unknown keys and wrong types produce a warning that names the key. A config file that fails to load stops the command. | Met (v0.20) |
| CLI-FR-12 | A `defineConfig()` helper gives editor completion without filling in defaults. | Proposed |

## Scaffolding

`bun create sokudo <folder>` copies `templates/basic`: `package.json`, `tsconfig.json`, `.gitignore`, `sokudo.config.ts`, `README.md`, a static home page, and a page with a counter component. `.` means the current folder. It never writes into a folder that has files in it, except a `.git` folder.

| ID | Requirement | Status |
| --- | --- | --- |
| CLI-FR-20 | `bun create sokudo my-app` works for anyone, from npm. | Gap: not published, [#49](https://github.com/iam-mrkeyboard/pulse-js/issues/49) |
| CLI-FR-21 | The scaffolder prints the next steps, `--help` and `--version`, and leaves nothing behind when it fails. | Met (v0.20). One template. More come with TypeScript ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68)) and routing ([#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44)). |
| CLI-FR-22 | A newly scaffolded app builds and runs with the published packages. | Met for the packed packages, checked by hand. `tests/create-sokudo.test.ts` builds a new app with the code of this repository. |

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| `sokudo frobnicate` | Error naming the command, exit 1 | Checked by hand ([audit](../reviews/2026-12-audit.md)); no test |
| `sokudo build --outDir foo` | Error naming the unknown flag | None yet ([#74](https://github.com/iam-mrkeyboard/pulse-js/issues/74)) |
| Config sets `build.treeshake: true` | A warning says it is not an option, and lists the ones in `build` | `tests/config.test.ts` |
| `sokudo dev -p <busy port>` | One line naming the port, or a move to the next free port | None yet ([#74](https://github.com/iam-mrkeyboard/pulse-js/issues/74)) |
| `sokudo --version` | `Sokudo v<version>`; the version constant equals `package.json` | `tests/version.test.ts` (constant only) |
