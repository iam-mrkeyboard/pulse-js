# Routing: what the leading routers got right and wrong

**Updated** 2026-12-19. Routing, layouts, dynamic routes and data loading are in Sokudo's 1.0 scope ([#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44), [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71)). This page studies five routers so Sokudo's design starts from their best ideas and avoids their documented problems.

## The routers today

| Router | State (December 2026) | Best ideas | Documented problems |
| --- | --- | --- | --- |
| **React Router 8** | Released 2026-06-17. v6 and Remix v2 are end of life. The team plans one major release a year ([Remix blog](https://remix.run/blog/react-router-v8)). | Loaders and actions tied to routes. Middleware (always on in v8). Breaking changes shipped first as opt-in "future flags", so upgrades are gradual ([upgrading](https://reactrouter.com/upgrading/v7)). | A long history of rewrites: v4, v6, then Remix merged into v7 ([merge post](https://remix.run/blog/merging-remix-and-react-router)). v8 removed the `react-router-dom` package many apps import. Framework mode requires Vite 7 and Node 22.22+. A v7 migration report found the stricter types were the hardest part ([DEV](https://dev.to/kahwee/migrating-from-remix-to-react-router-v7-4gfo)). |
| **TanStack Router** | Version 1, used by TanStack Start | Fully typed paths, params, search params and loader data. Search params validated by a schema and treated as state. Loader caching and preloading on intent. | The TypeScript language service slows down on large route trees. The team's own post and docs list workarounds: prefer file-based trees, avoid deep tuples, and avoid un-parameterized `LinkProps`, which they call "an extremely large type" ([TS performance](https://tanstack.com/blog/tanstack-router-typescript-performance), [type safety](https://tanstack.com/router/latest/docs/guide/type-safety)). |
| **TanStack Start** | 1.0 stable on 2026-10-13 ([TanStack](https://tanstack.com/blog/tanstack-start-1-0), [Netlify](https://www.netlify.com/changelog/2026-10-13-tanstack-start-1-0/)) | Server functions with input validation. Type-safe routing end to end. | Requires Vite 8 and renamed server-function APIs at 1.0 ([Appwrite](https://appwrite.io/blog/post/tanstack-start-stable-appwrite-sites)). The same write-up mentions a reflected XSS fix in the release line: request-handling code in a router is security-sensitive. |
| **Vue Router 5** | Released early 2026 as a transition release ([InfoQ](https://infoq.com/news/2026/03/vue-router-5)) | File-based routing moved into the core package. Route types generated from file locations, so `useRoute()` is typed without naming the route. `_parent.vue` for nested layouts. Experimental data loaders that work with or without file routing ([migration](https://router.vuejs.org/guide/migration/v4-to-v5)). | Data loaders are still experimental. File routing lived in a separate plugin for years before being merged in. Version 6 is announced as ESM-only with deprecated APIs removed. |
| **Solid Router** | Used by Solid 2 apps and SolidStart | `query()` keyed by name plus arguments, so requests are deduplicated. A route exports `preload`, called with an intent (`initial`, `navigate`, `preload`) ([preload](https://docs.solidjs.com/solid-router/reference/preload-functions/preload)). Actions with optimistic updates through `useSubmission`. | After an action, all active queries on the page are revalidated by default ([queries](https://docs.solidjs.com/solid-router/data-fetching/queries)), which is simple but can refetch more than needed. The older `load` property is deprecated in favor of `preload`, another rename users had to follow. |

## Patterns across all five

1. **Routes, data and types belong together.** Every modern router ties loaders to routes. The best ones derive types from the route definition.
2. **Types generated from files are cheaper than types inferred from code.** TanStack's slowdowns come from inferring a large tree in the editor. Vue Router 5 generates a type file instead.
3. **Bundler coupling is a recurring cost.** React Router framework mode needs Vite 7+, TanStack Start needs Vite 8, and Vue Router's file routing was a Vite and Webpack plugin. Each bundler upgrade becomes a router upgrade.
4. **Churn is the top complaint.** Package renames (`react-router-dom`), API renames (`load` → `preload`, `inputValidator` → `validator`) and new majors every year. Future flags and codemods soften this; avoiding the rename in the first place is better.
5. **Routers ship JavaScript to every page.** A client router is often loaded even on pages that are only content.

## Design principles for Sokudo's router

| # | Principle | Learned from |
| --- | --- | --- |
| R1 | **Files are the routes.** `src/pages` maps to URLs (today's behavior), extended with `[slug]`, `[...rest]`, `_`-prefixed private files, `404.pulse`, a base path, and `_layout.pulse` layouts that nest by folder ([#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44)). | Vue Router 5, Astro |
| R2 | **No router JavaScript on content pages.** Links are plain `<a>`. Navigation is a normal page load, made instant with speculation rules and view transitions ([SEO and loading](seo-and-loading.md#instant-navigation-without-a-client-router)). A client router is opt-in for app sections that need it. | The cost pattern above |
| R3 | **Types are generated, small and flat.** The build writes a `.d.ts` with a union of route paths and a params type per route. A typed `href('/blog/[slug]', { slug })` helper checks links at compile time. No inference over a route tree. | TanStack's TS performance, Vue Router 5 |
| R4 | **One loader per route, run where the page is rendered.** `load()` runs at build time for static pages and at request time later. Its result is typed for the page and never shipped to the browser unless the page uses it ([#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71)). `paths()` lists the pages to generate for a dynamic route. | React Router loaders, Astro `getStaticPaths` |
| R5 | **Search params are typed and validated when a page asks for it.** A page can export a parser for its query string. Pages that don't use search params pay nothing. | TanStack Router |
| R6 | **Data requests are keyed and deduplicated, and revalidation is targeted.** For the client router: cache by route and arguments, preload on intent, and after an action revalidate only the keys it declares, with "all" as an explicit choice. | Solid Router, TanStack Router |
| R7 | **The router lives in the compiler and build, not in a bundler plugin.** Route discovery, types and code splitting go through the host interface of [0014](../decisions/0014-bun-now-vite-plugin-later.md), so the same router works under Bun now and Vite later. | Bundler coupling pattern |
| R8 | **Names are decided once, before 1.0.** File conventions, function names (`load`, `paths`, `href`) and package names get a decision record. Renames after 1.0 go through deprecation warnings and a codemod ([0013](../decisions/0013-versioning-before-1-0.md)). | React Router, Solid Router renames |
| R9 | **Security is part of routing.** Route params are escaped in HTML and `<head>`. Redirect targets are checked to be same-origin unless allowed. Future server actions validate their input and are covered by the [security review checkpoints](../architecture/security.md#review-checkpoints). | TanStack Start's XSS fix |
| R10 | **Trailing slashes have one documented policy.** Sokudo writes `/blog/post/index.html`. The canonical URL, sitemap, links and dev server all use the same form. React Router 8 changed its trailing-slash behavior as a breaking change. | React Router 8 |
| R11 | **Client navigation is accessible.** When the opt-in client router navigates, it moves focus, announces the new page title, and restores scroll position. | General practice |

## Open questions for the owner

- Should layouts be `_layout.pulse` files (Sokudo today has a `defaultLayout` config that is ignored, [#43](https://github.com/iam-mrkeyboard/pulse-js/issues/43)), or a `<Layout>` component that pages wrap themselves in?
- Is a client router needed for 1.0 at all, or can it follow after islands, with 1.0 shipping multi-page navigation only?
- Should the trailing-slash policy be "always slash" (matches the output folders) or configurable?
