# 0017 List updates rows in place

**Status** Proposed (2026-12-22). Builds on [0015](0015-reactive-core.md) and [0016](0016-templates-as-dom-code.md).

**Context.** When an item was replaced by a newer version (`{ ...todo, done: true }`), List threw its row away and rendered a new one. That was slow, and it lost focus, typed text and the state of components in the row. Rows matched at the start or end of the list were not even checked, so some edits never showed ([#106](https://github.com/iam-mrkeyboard/pulse-js/issues/106)). A row's index was fixed when the row was made ([#33](https://github.com/iam-mrkeyboard/pulse-js/issues/33)). The [experiments](../research/performance-experiments.md#3-new-list-one-effect-per-row) compared an effect per binding with one effect per row.

**Decision.**

- **A row is one reactive node.** It owns what the row creates, runs the row's bindings, and is a source that nested parts read. List keeps a plain array of these nodes.
- **Simple bindings share one run.** It compares each value with the last one and writes only what differs. Simple means: fields, operators, reads of signals, and quick built-in methods such as `toFixed`.
- **Other calls keep their own effect.** `{format(row.body)}` can be slow, so it must not run because a neighbor or an unrelated signal changed. It does run again whenever the item is replaced. Skipping it when its arguments look the same would be faster, but would miss an array changed in place.
- **Nested Lists, Shows and component props follow the row.** They run again when it gets another item or index.
- **Without a `key`, a row follows its item.** An item replaced in the same place is taken as its next version. Matching by position alone, as React, Vue and Svelte do, moves typed text to the wrong row when an item is removed.
- **A row is one node.** Rows of text or of several elements get a `<slot>` around them, which does not affect layout. Since [0019](0019-no-wrapper-elements.md) such a row is a range between two comments instead.

**Consequence.**

- Editing every 10th of 1,000 rows takes 0.17 ms instead of 1.5 ms, and in nested rows 0.2 to 0.5 ms instead of 3 to 5 ms. A flat row takes 484 B instead of 683 B, a nested one 2,266 B instead of 1,927 B.
- A component in a row is no longer remade when the item changes. Code that reads `props` once, outside an effect or the template, keeps the first value.
- `List` called from JavaScript still makes a new node for a changed item, because it cannot know what depends on it.
- The `virtual` and `flip` options are gone. Only JavaScript calls could use them, and every page with a List paid for their code.
- Creating nested rows is still slower than the prototype (32 against 20 ms). The rest is extra elements around components, Lists and Shows ([#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81)).
