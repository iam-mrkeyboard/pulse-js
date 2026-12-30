# Scenarios

Pages used to test `sokudo@0.20.0-beta.1` from npm across different cases.

| Page | What it checks |
| --- | --- |
| `/` | A static page, a list, `Show`, and `is:raw` |
| `/signals` | Signals, memo, effect, batch, and empty values |
| `/list` | Create, update, swap, reverse, append, remove, clear, nested lists, and a list in a `<select>` |
| `/show` | Toggle, fallbacks, nested `Show`, and a list inside a branch |
| `/forms` | `bind:` on text, number, checkbox, select, and textarea, plus submit and keydown |
| `/components` | Props, slots, table rows, SVG, and multi-root components |
| `/styles` | Scoped CSS, `:global`, keyframes, nesting, and bound styles |
| `/edge` | Two files named `Box.pulse`, slot fallback, escaping, and row state |

```bash
bun install
bun run dev
```
