# create-sokudo

Makes a new [Sokudo](https://github.com/iam-mrkeyboard/pulse-js) app. You need [Bun](https://bun.sh) 1.4 or newer.

```bash
bun create sokudo my-app
cd my-app
bun run dev
```

`bun create sokudo .` makes the app in the current folder, which must be empty (a `.git` folder is fine). `--no-install` leaves out installing the packages.

The app has a home page without JavaScript, a page with a counter component in TypeScript, a `tsconfig.json` and a `.gitignore`. `bun run check` finds type errors.
