# 0016 Templates compile to plain DOM code

**Status** Proposed (2026-12-22). Host elements are replaced by comments everywhere in [0019](0019-no-wrapper-elements.md). Replaces the markup format of [0009](0009-compiled-closures-instead-of-eval.md) for everything except event handlers, and the List, Show and component markers of [0006](0006-adopt-and-bind-hydration.md). Extends [0004](0004-template-cloning-with-path-walk.md) to rows, branches and children.

**Context.** The compiler described Lists, Shows, components and row bindings in attributes and JSON, and `mountPrimitives` interpreted them in the browser. For each row it searched the DOM for nested parts and followed a path for each binding. In a profile that was about half the time to create nested rows, and every page shipped the interpreter. It was also the cause of several bugs: component children had no access to the parent's state ([#63](https://github.com/iam-mrkeyboard/pulse-js/issues/63)), and host elements were thrown out of tables ([#82](https://github.com/iam-mrkeyboard/pulse-js/issues/82)). The [experiments](../research/performance-experiments.md#1-compile-rows-to-direct-code) measured direct code as the largest single gain on creating rows.

**Decision.** The compiler prints the DOM code of every part of a template: clone, walk, mount, bind. The runtime keeps only the parts that do real work at run time (List, Show, events) and small helpers.

- **One function renders and hydrates.** It receives the server's node when there is one. There is no second code path to keep in step.
- **Row variables are parameters.** No scope arrays, except for event handlers.
- **Event handlers stay in the markup by reference.** They cost nothing until they fire.
- **Comments mark a List or Show where a host element is not allowed.** Elsewhere the host stays, because walking past it is cheaper and existing CSS may rely on it.
- **Markup a browser rearranges fails the build.** The code counts nodes, so this must not fail silently.

Alternatives considered:

- **`createElement` calls instead of cloning.** Faster on tiny rows, but larger output ([0004](0004-template-cloning-with-path-walk.md)).
- **Comments everywhere.** One format instead of two, but it changes every page's DOM and needs a search for the end on each hydration. It can come with the rename ([#83](https://github.com/iam-mrkeyboard/pulse-js/issues/83)).

**Consequence.** Measured against the version before it (lowest samples, [details](../research/performance-experiments.md#1-compile-rows-to-direct-code)):

- Creating flat rows takes about a third less time, and nested rows about 60% less.
- The counter page is 3,372 B gzip instead of 5,522 B. Pages with lists save about 2 KB.
- Hydration of 1,000 rows is about a third faster.
- Each binding adds code instead of data. A page with many different templates grows faster per template than before, from a lower start. On the docs site total JS is 19% smaller.
- Rows are still rebuilt when their object is replaced, and each binding is still its own effect. The new List comes next.
- Components in tables still break ([#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81)).
- `mountPrimitives` stays for one minor release, for hand-written markup. Pages that do not import it do not contain it.
