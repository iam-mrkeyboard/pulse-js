<p align="center">
  <img src="apps/docs/public/logo.svg" width="80" height="80" alt="">
</p>

<h1 align="center">Sokudo</h1>

<p align="center">
  <strong>A web framework that sends HTML, and only the JavaScript a page needs.</strong><br>
  Components compile to direct DOM updates. There is no virtual DOM.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/sokudo"><img src="https://img.shields.io/npm/v/sokudo?color=6b46c1&label=npm" alt="npm version"></a>
  <a href="https://github.com/iam-mrkeyboard/pulse-js/actions/workflows/ci.yml"><img src="https://github.com/iam-mrkeyboard/pulse-js/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://bun.sh"><img src="https://img.shields.io/badge/Bun-1.4%2B-black" alt="Bun 1.4 or newer"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#performance">Performance</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="docs/roadmap.md">Roadmap</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

A component is one `.soku` file: a script, HTML and CSS. State is a plain variable.

```html
<script>
  let count = 0;
  const doubled = count * 2;
</script>

<div class="counter">
  <h2>Count: {count}</h2>
  <p>Doubled: {doubled}</p>
  <button onClick={() => count++}>Increment</button>
</div>

<style>
  .counter { padding: 2rem; text-align: center; }
</style>
```

The page arrives as finished HTML. Its script attaches to that HTML, and a click updates only the two texts that changed. `doubled` follows `count` by itself.

## Quick start

You need [Bun](https://bun.sh) 1.4 or newer.

```bash
bun create sokudo my-app
cd my-app
bun run dev
```

Open `http://localhost:3000`, and edit `src/pages/index.soku`.

| Command | What it does |
| --- | --- |
| `sokudo dev` | Starts the development server, which reloads the page when you save |
| `sokudo build` | Writes the finished site to `dist/`, ready for any static host |
| `sokudo preview` | Serves the finished site |
| `sokudo analyze` | Shows the size of each page and its JavaScript |
| `sokudo check` | Finds type errors, also in the HTML of a component |
| `sokudo convert` | Writes components from before v0.21 in the new syntax |
| `sokudo clean` | Deletes the finished site |

## Why Sokudo

- **No JavaScript where none is needed.** A page without state or event handlers is HTML and CSS only. Sokudo decides this for each page, with nothing to configure.
- **State is JavaScript you know.** `let` is state, a `const` made from it follows, and `todos.push(todo)` updates the page. There are no setters and no hooks.
- **Direct updates.** When something changes, only the text and attributes that show it are updated. The script of a component runs once.
- **TypeScript, also in the HTML.** `sokudo check` knows that `user` is there inside `<p if={user}>`, and which props a component takes.
- **HTML first.** Every page is rendered when you build. An interactive page keeps that HTML instead of drawing it again.
- **Secure by default.** Production pages work under `Content-Security-Policy: default-src 'self'`, without a nonce, a hash or a setting. Nothing uses `eval`.
- **Styles stay inside.** The `<style>` of a component applies to that component only.
- **Imports that work.** npm packages, CSS, images, fonts and data files, and the aliases of your `tsconfig.json`.
- **One tool.** The `sokudo` command develops, builds and serves your site on Bun. There is no other build tool to set up.

## Performance

**Speed.** [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark), all nine tests together, compared with plain JavaScript. 1.00× is just as fast, and lower is better.

| | Time |
| --- | ---: |
| Astro 7.5.5, a script written by hand | 1.02× |
| **Sokudo 0.20.4** | **1.07×** |
| Solid 2.0.6 | 1.12× |
| Svelte 5.63.1 | 1.20× |

**Size.** Minified and compressed with gzip.

| | JavaScript |
| --- | ---: |
| A static page | 0 KB |
| A page with a counter | 2.9 KB |
| The whole runtime, every feature | 7.5 KB |

<sub>Our own measurements, not the official leaderboard: 30 December 2026, Intel i5-5300U, Linux, Chrome 159, Bun 1.5.0, all frameworks in the same run. Astro has no components of its own that run in the browser, so its entry is plain JavaScript. <a href="docs/research/benchmarks.md">Every test and the method</a>.</sub>

## Status

Sokudo is **before 1.0**. It is ready to try, and good at sites that are mostly content with some interactive parts. A minor release can change how something works, always with a migration note in the [changelog](CHANGELOG.md). A patch release does not break anything.

What is not there yet:

| | Planned for |
| --- | --- |
| Layouts and dynamic routes ([#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44)) | v0.22 |
| Titles and meta tags for each page ([#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41)), and loading data ([#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71)) | v0.22 |
| A way to get hold of an element ([#258](https://github.com/iam-mrkeyboard/pulse-js/issues/258)), and to show HTML from Markdown ([#259](https://github.com/iam-mrkeyboard/pulse-js/issues/259)) | v0.22 |
| Islands: only the interactive components of a page load ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)) | 1.0 |
| Editing a component without losing its state ([#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78)) | 1.0 |

## Documentation

- **[User guide](apps/docs):** how to build with Sokudo. It is a site made with Sokudo, in this repository.
- **[Package reference](packages/sokudo/README.md):** what `sokudo` exports, its commands, and the rules of the template.
- **[Component format](docs/specs/01-sfc-format.md):** everything a `.soku` file can contain.
- **[Engineering docs](docs/README.md):** how Sokudo works inside, and why it is built this way.
- **[Roadmap](docs/roadmap.md):** what comes next, and what 1.0 must be.

To read the user guide, clone the repository and run it:

```bash
bun install
bun run build:sokudo
bun run dev              # http://localhost:3000/docs
```

## Contributing

Bug reports and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the [development setup](docs/development/setup.md), and see our [code of conduct](CODE_OF_CONDUCT.md). Please report a security problem in private, as [SECURITY.md](SECURITY.md) describes.

## License

[MIT](LICENSE)
