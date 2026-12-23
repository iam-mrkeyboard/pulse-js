# 0006 Adopt-and-bind hydration with `data-p-*` markers

**Status** Accepted in v0.16.0 (2026-09-24), PR #3. The principle stands. Since [0016](0016-templates-as-dom-code.md) and [0019](0019-no-wrapper-elements.md) only `data-p-key` is written, and the comments of a range.

**Context.** Before v0.16, hydration replaced the server-rendered DOM with freshly created nodes (`replaceWith`). That threw away the server's work, could flash, and reset anything the user had already typed. The v0.16 micro benchmarks measured adopting 1,000 server-rendered keyed rows at about 0.2 ms, against about 1.0 ms to remount them ([micro results](../../benchmarks/micro/RESULTS.md#hydrate-vs-remount-1000-keyed-rows--local-measurement)).

**Decision.** The server render marks what hydration needs to find. The client adopts those nodes and attaches bindings and handlers to them, without recreating them.

| Marker | On | Meaning |
| --- | --- | --- |
| `data-p-h` | component root | Rendered on the server; adopt it |
| `data-p-c` | child component root | Which component to hydrate here |
| `data-p-list` | List host | Adopt the rows inside |
| `data-p-key` | List row | The row's key, for keyed adoption |
| `data-p-show` | Show host | Adopt the rendered branch |

Text bindings with an empty server value get a separator node so hydration has a node to update (v0.18). If no server root is found, the component renders on the client and warns in development.

**Consequence.**

- Hydration costs about one tree walk, not a re-render.
- Server output and client expectations must match exactly. A mismatch inside a List crashes in v0.18, and the page re-renders from scratch, losing user input ([#88](https://github.com/iam-mrkeyboard/pulse-js/issues/88)). Recovery must become local ([RN-FR-42](../specs/03-rendering-and-hydration.md#hydration)).
- The markers are part of the [compiler–runtime contract](../architecture/compiler-runtime-contract.md). Changing them follows [0013](0013-versioning-before-1-0.md).
