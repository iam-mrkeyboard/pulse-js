# Specs 06: CLI, configuration and scaffolding

**Status** Describes v0.20 (`packages/sokudo/src/cli/`, `bundler/types.ts`, `packages/create-sokudo`). **Updated** 2027-01-01.

**User story.** I type one short command for each thing I want to do. Every option I set does what it says, and a mistake gets a clear message instead of being ignored.

Requirements are numbered `CLI-FR-n`.

## Commands

| Command | What it does |
| --- | --- |
| `sokudo dev` | Starts the development server ([specs 07](07-dev-server.md)) on port 3000 |
| `sokudo build` | Builds the site into `dist/` ([specs 05](05-build-output.md)) |
| `sokudo preview` | Serves `dist/` as a static site, with compressed files for a client that accepts them, on the dev port |
| `sokudo analyze` | Prints the size of each page and of its JavaScript, from `dist/manifest.json` |
| `sokudo check` | Finds type errors, also in templates. Needs `tsrs` in the project, and one line in `tsconfig.json`. New apps have both, and `bun run check`. |
| `sokudo convert` | Writes components from before v0.21 in the new syntax, and gives their files names that end in `.soku` |
| `sokudo clean` | Deletes `dist/` and the cache folder `.sokudo/` |
| `sokudo help` | Prints usage. `sokudo` with no command does the same. |

| Flag | Meaning |
| --- | --- |
| `-c, --config <path>` | Config file. Default: `sokudo.config.ts` in the current directory, or built-in defaults with a warning. With a file in another folder, the project is the nearest folder, from that file up, with a `package.json` or a `sokudo.config.ts` in it ([#306](https://github.com/iam-mrkeyboard/pulse-js/issues/306)). |
| `-p, --port <n>` | Port for `dev` and `preview` |
| `--host [address]` | Open `dev` and `preview` to your network, or listen on one address |
| `-m, --minify` / `--no-minify` | Turn minification on or off for `build` |
| `--dry-run` | With `convert`: only show what would change |
| `--force` | With `convert`: also when git cannot bring the files back |
| `-d, --debug` | Print stack traces, and what each component contains |
| `-h, --help`, `-v, --version` | Usage, version |

| ID | Requirement | Status |
| --- | --- | --- |
| CLI-FR-1 | Exit code 0 on success, 1 on any failure, including a failed build and an unknown command. | Met (v0.19) |
| CLI-FR-2 | An unknown flag or command is rejected with the closest valid one suggested, or with the option in `sokudo.config.ts` that has its name. | Met (v0.20) |
| CLI-FR-3 | A port in use: `dev` and `preview` take the next free one and say so. A port given with `--port` has to be that one, so it gives one clear line. | Met (v0.20) |
| CLI-FR-4 | Every number the CLI prints is correct and meaningful (timings, sizes, rates). | Met (v0.20) |
| CLI-FR-5 | The help text makes no claim the benchmarks don't support. | Met (v0.20) |
| CLI-FR-6 | `sokudo check` type-checks components that have `lang="ts"`, together with the `.ts` files that `tsconfig.json` includes. It prints each error with its place in the file, exits with 1 when there is one, and says how many components with a script have no types. When `tsrs`, `tsconfig.json` or its `contentMappers` is missing, one line says what to add. It never changes `tsconfig.json`. | Met (v0.21) |
| CLI-FR-9 | `sokudo convert` changes a project to plain state ([0020](../decisions/0020-plain-javascript-state.md)) and `.soku` ([0021](../decisions/0021-soku-file-extension.md)): the components, their names, the imports of them, and `sokudo/pulse` in `tsconfig.json`. The page shows the same as before. What the command cannot convert stays as it was, and is listed with its line and the reason. So are places where the order of things is different now, and those that still say `.pulse`, such as a text on a page or a pattern in a config file. It changes no file that has changes which are not in git. | Met (v0.21) |
| CLI-FR-10 | While a project has `.pulse` files, `sokudo build` and `sokudo dev` say once that the ending stops working after v0.21, how many files there are, and that `sokudo convert` changes them. | Met (v0.21) |
| CLI-FR-7 | Nothing the commands print, write or serve says Pulse, except the names of `.pulse` files. | Met (v0.20) |
| CLI-FR-8 | In a terminal, the step that runs is shown with a spinner, and pages that are rendered with a count. What a page prints stays readable. In a pipe, a file or CI, or with `TERM=dumb`, there are only plain lines. `NO_COLOR` turns colors off. | Met (v0.20) |

## Configuration

`sokudo.config.ts` default-exports a config object, usually made with `createDefaultConfig({ … })` from `sokudo`. Every option:

| Option | Default | Notes |
| --- | --- | --- |
| `root` | current directory | With `-c`, the folder of that project. A path you set is seen from the current directory |
| `srcDir` | `./src` | |
| `outDir` | `./dist` | A folder of its own: it cannot hold the project or its sources |
| `publicDir` | `./public` | Copied as it is |
| `pages.dir` | `pages` in `srcDir` | Until v0.20.3 always `./src/pages`. When that folder exists and `pages.dir` is not set, it is used, with a warning |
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

`bun create sokudo <folder>` copies `templates/basic`: `package.json`, `tsconfig.json`, `.gitignore`, `sokudo.config.ts`, `README.md`, a static home page, and a page with a counter component. Then it runs `bun install`, unless you add `--no-install`. `.` means the current folder. It never writes into a folder that has files in it, except a `.git` folder.

| ID | Requirement | Status |
| --- | --- | --- |
| CLI-FR-20 | `bun create sokudo my-app` works for anyone, from npm. | Met (v0.20) |
| CLI-FR-21 | The scaffolder prints the next steps, `--help` and `--version`, and leaves nothing behind when it fails. If only the packages could not be installed, the app stays, and `bun install` is one of the next steps. | Met (v0.20). One template. More come with TypeScript ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68)) and routing ([#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44)). |
| CLI-FR-22 | A newly scaffolded app builds and runs with the published packages. | Met for the packed packages, checked by hand. `tests/create-sokudo.test.ts` builds a new app with the code of this repository. |

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| `sokudo frobnicate` | Error naming the command, exit 1 | `tests/cli.test.ts` |
| `sokudo build --outDir foo` | Error naming the unknown flag, and where to set `outDir` | `tests/cli.test.ts` |
| `sokudo build` in a terminal, and in a pipe | A spinner that leaves no trace, and plain lines | `tests/cli.test.ts` |
| Config sets `build.treeshake: true` | A warning says it is not an option, and lists the ones in `build` | `tests/config.test.ts` |
| `sokudo dev -p <busy port>` | One line naming the port. Without `-p`, the next free port | `tests/cli.test.ts` |
| `sokudo --version` | `Sokudo v<version>`; the version constant equals `package.json` | `tests/version.test.ts` (constant only) |
