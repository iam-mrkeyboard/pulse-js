# Example: counter

The smallest useful Sokudo app: a home page without JavaScript, and a page with an
interactive `Counter` component (rendered when you build, then made interactive in place).

You need [Bun](https://bun.sh) 1.4 or newer. In this folder, or in a copy of it anywhere:

```bash
bun install
bun run dev        # http://localhost:3001
bun run check      # finds type errors, in the templates too
bun run build      # the finished site, in dist/
bun run preview    # look at the finished site
```

To start an app of your own, use `bun create sokudo my-app`.

Inside this repository, `sokudo` is the code in `packages/sokudo`, not the version on npm. Run
`bun run build:sokudo` in the root first.
