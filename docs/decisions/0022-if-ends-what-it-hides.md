# 0022 `if` ends what it hides

**Status** Accepted (owner, 2027-01-01), for v0.21. `<Show>` keeps what it hides, until it is removed in the release after v0.21.

**Context.** `if={…}` is new in v0.21 ([0020](0020-plain-javascript-state.md)) and came from `<Show>`, which puts a hidden part aside and keeps it. Effects wait there, but what a component started itself goes on: a timer fires, a connection stays open, and `onCleanup` is never called ([#154](https://github.com/iam-mrkeyboard/pulse-js/issues/154)). `<Chat if={isOpen} />` reads as if the chat is gone when it is closed. In the analysis before the release, the timer of a hidden component fired about 20 times in the next 60 ms. After a release this could not change without breaking apps.

**Decision.** When the condition is no longer true, the part is gone.

- **Everything in it ends.** Effects stop, and what they returned and what `onCleanup` got is called. That happens before the elements go, so it still finds them on the page.
- **It is made again when it shows.** Its own state starts again, and what a visitor typed in it is gone. State of the component around it stays, because that is not in it.
- **Only a change between true and not true counts.** `if={count}` does nothing when `count` goes from 1 to 2.
- **To keep a part, hide it with HTML:** `<div hidden={!isOpen}>`. It stays on the page and keeps its state, and everything in it goes on. So the two ways say what they do: with `if` it is there or not, and with `hidden` it is there and not visible.
- **`<Show>` does not change.** Components from before v0.21 work as they did. `sokudo convert` says where an `if` that it writes hides a component or a field.

Alternatives considered:

- **Keep the part, as `<Show>` does.** What a visitor typed stays without any work. But a hidden part costs memory, its timers and connections go on, and its author cannot find out that it is hidden.
- **Keep it, and tell it when it is hidden.** Another function to learn, and every component with a timer would need it.
- **An option, such as `if={isOpen} keep`.** HTML has `hidden` for that.

**Consequence.** Showing a part again costs what making it costs, and no longer only moving it. In Chrome, a small form takes 0.6 ms instead of 0.4 to 0.5, and 1,000 rows with a component each take 31 to 33 ms instead of 26 to 27. A part that must open at once, or that someone writes in, belongs in `hidden`, or its state in the component around it. When `<Show>` is removed, the runtime loses the code for parts that wait.
