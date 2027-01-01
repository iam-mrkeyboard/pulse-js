# Sokudo app

You need [Bun](https://bun.sh) 1.4 or newer.

```bash
bun install
bun run dev       # http://localhost:3000, reloads when you save
bun run check     # finds type errors, in the templates too
bun run build     # the finished site, in dist/
bun run preview   # look at the finished site
```

| Folder | What goes there |
| --- | --- |
| `src/pages/` | One file per page: `about.soku` is `/about` |
| `src/components/` | Components that pages use |
| `public/` | Files to copy as they are: `public/logo.svg` is `/logo.svg` |

Settings are in `sokudo.config.ts`. [Documentation](https://github.com/iam-mrkeyboard/pulse-js#readme)
