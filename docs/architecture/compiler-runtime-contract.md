# Compiler–runtime contract

**Updated** 2026-12-23, for v0.20.0 (decisions [0016](../decisions/0016-templates-as-dom-code.md) and [0019](../decisions/0019-no-wrapper-elements.md)). **Source** `server/template-transformer.ts`, `server/template-codegen.ts`, `server/html-nesting.ts`, `server/component-compiler.ts`, `runtime/dom.ts`, `runtime/ranges.ts`, `runtime/ssr-markers.ts`.

## Why it matters

The compiler prints code that calls the runtime and that walks the page's nodes by position. The same code runs on a fresh copy of the template and on the server's HTML. If the runtime behaves differently from what the compiler expects, or the browser's nodes differ from the ones the compiler counted, bindings land on the wrong nodes, and no type checker catches it. This document describes that interface. Changing it needs a [decision record](../decisions/README.md) and follows the [versioning policy](../decisions/0013-versioning-before-1-0.md).

## What a component compiles to

```html
<ul>
  <List each={todos} as="todo" key="id">
    <li class={todo.done ? 'done' : ''}><b onClick={() => remove(todo.id)}>x</b>{todo.text}</li>
  </List>
</ul>
```

```js
const _$t1 = _$tmpl(`<ul><!--[--><!--]--></ul>`);
const _$t6 = _$tmpl(`<li><b data-on-click="4mrvk2c9:0">x</b> </li>`);

export default function Todos(props) {
  const _$h = props._hydrationNode;          // the server's first node, when hydrating
  // …the component's script…
  const _$x = { t: '4mrvk2c9', x: [(e, todo) => (() => remove(todo.id))] }; // event handlers
  const _$n0 = _$h || _$t1();                // take the server's nodes, or a fresh copy
  const _$n2 = _$n0.firstChild;              // walk to what is dynamic
  const _$e2 = _$end(_$n2);                  // on the server's page, the rows are in between
  _$List({
    start: _$n2,
    end: _$e2,
    each: () => (todos()),
    key: (todo, index) => (todo.id),
    children: (todo, index, _$s3, _$r4) => { // _$s3: the server's row, when hydrating
      const _$n5 = _$s3 || _$t6();
      const _$n7 = _$text(_$n5, _$n5.firstChild.nextSibling);
      let _$p8, _$p9;
      _$r4.fn = (todo) => {                  // runs now, and again when the item is replaced
        let _$v;
        (_$v = (todo.done ? 'done' : '') || '') !== _$p8 && (_$n5.className = _$p8 = _$v);
        (_$v = _$str(todo.text)) !== _$p9 && (_$n7.data = _$p9 = _$v);
      };
      _$n5.__pctx = _$r4;                    // event handlers find the row here
      _$r4.handlers = _$x;
      return _$n5;
    },
  });
  _$n0.__px = _$x;
  return _$n0;
}
```

A component or row that is **exactly one element** is that element. Any other is a **range**: its nodes between two comments. With a heading before the list, the code above starts like this, and the rest is the same:

```js
const _$t2 = _$tmpl(`<!--[--><h2>To do</h2><ul><!--[--><!--]--></ul><!--]-->`, true);
// `_$n0` holds the range (a fragment, or its parent on the page), and `_$n1` is the comment that opens it.
const _$n0 = _$h ? _$h.parentNode : _$t2(), _$n1 = _$h || _$n0.firstChild;
// …
_$n1.__px = _$x;
return _$h || _$n0;
```

A row that is a range sets `row.end` to its last comment, so the List can move and remove all of it. A row that is a component gets this from `component`.

A template is split into **blocks**: the component's root, each List row, each Show branch, and the children passed to each component. Every block is printed the same way:

1. **Nodes.** Take the server's nodes if there are any, otherwise clone the block's markup, which is parsed once.
2. **Walk.** Find every node the block needs, before anything changes the tree.
3. **Mount.** Lists, Shows, components and slots.
4. **Bind.** Text and attributes. They come last because `<select value={x}>` needs its options to exist. In a component's root each has its own effect. In other blocks, simple ones share one run that writes only what differs, and calls that may be slow have their own effect ([0017](../decisions/0017-list-updates-in-place.md)).

Row variables are function parameters, so nested blocks read outer rows like any other JavaScript variable. Generated names start with `_$`, which component code must not use.

## Plain variables

`server/plain-state.ts` decides which `let`s are state and which `const`s follow it ([0020](../decisions/0020-plain-javascript-state.md)). It needs to know what the template does with each name, so a component with any is compiled twice. When it cannot know, the answer is yes: too much state costs a few bytes, and too little shows old data.

| In the script | Compiled |
| --- | --- |
| `let n = 0` | `let [n, _$set_n] = _$state(0)` |
| `let [a, b = a] = pair` | `let [_$a, b = _$a] = pair, [a, _$set_a] = _$state(_$a)`, when only `a` is state |
| `n`, and `n()` when `n` holds a function | `n()`, `n()()` |
| `{row.id === n}` in the page, not in a function in it | `{row.id === n(row.id)}`. The other side is a part of the row, `index`, a text or a number |
| `n = 1`, `n += x` | `_$set_n(1)`, `_$set_n((_$v) => _$v + (x), 1)` |
| `n += await x` | `_$set_n(n() + (await x))` |
| `n++` | `_$set_n((_$v) => ++_$v, 1)`. Where the old value is used, it is kept in `_$old` |
| `[n, m] = pair`, `for (n of all)` | `[_$to.n, _$to.m] = pair`. `_$to` has a setter for each |
| `const double = n * 2` | `const double = _$const(() => (n() * 2))`. When making it can do something, it is read at once too: `_$now0 = double()` |
| `const { a, b } = make(n)` | One memo that returns `{ a, b }`, and one for each name |

### Changes inside objects

`server/changes.ts` finds the places where something in an object can change. An object has no list of its readers, so there is one for all objects. When this file cannot know what a call does, it counts as a change: a look too many costs time, and one too few shows old data. A component gets these calls only when something in it can change an object, when it gives another component an object, or when it shows an import.

| In the script or a handler | Compiled |
| --- | --- |
| `{user.name}`, `{props.user.name}` | `_$in(user()).name`, `_$in(props.user).name`. Not for a name that surely holds a number or text |
| `{store.total}` from `import { store }` | `_$in(store, 1).total` |
| `todos.push(todo)`, `todo.done = true` | `_$touch(todos().push(todo), todos())`, `_$touch(todo.done = true, todo)` |
| `save(todo)`, `await load()` | `_$touch(save(todo))`, `_$touch(await _$touch(load()))` when `save` and `load` are not in the component |
| `store.listen(() => { … })`, `catch { … }` | `_$touch();` at the start: other code ran before |
| `onClick={add}` for an import | `_$calling(add)` |
| `setTimeout(add)`, `ids.forEach(add)` for an import | `setTimeout(_$calling(add))`, `_$touch(ids.forEach(_$calling(add)))`. A listener gets `add` itself, so it can be removed |
| `load().then(add)` for an import | `_$touch(_$touch(load()).then(add))` |
| `const ready = load(user)` for an import | `_$made(1, () => (_$touch(_$in(load, 3)(_$in(user)))))`. Without `_$touch` when something uses `ready` as a value that is not a promise, as in `{ready}` or `ready.name`: see `server/promises.ts` |
| `const id = ids.next()` | `_$made(1, () => (_$in(ids, 3).next()))` for an import, and only when it can follow something else |

### Effects

`server/effect-reads.ts`. An effect that somebody wrote runs again when something that it read is different, so the runtime has to know what it read. Every path gets a function at the end of the script.

| In an effect, or in a function of the component | Compiled |
| --- | --- |
| `state.room.id` | `_$see(_$g0)`, with `function _$g0() { return _$in(state).room.id; }` |
| `this.items.length` | `_$see(_$g1, this)`, with `function _$g1(o) { return _$in(o).items.length; }` |
| `await save(form); form.isSaved = true;` | `const _$for = _$starter();` at the start of the function, and `_$touch(form.isSaved = true, form, _$for)` for what comes after the `await` |
| `done(await load())`, `load().then(done)`, for a function of the component | `_$work(_$for, done, await load())`, `.then((...a) => _$work(_$for, done, ...a))` |
| `cart.set(await load())` | `_$touch(_$work(_$for, (...a) => cart.set(...a), await load()), cart, _$for)` |

In a function of another kind, `see` only reads. What a callback changes is not work of the effect, unless it is one for `.then`, `.catch` or `.finally`.

### `when`

| In the script | Compiled |
| --- | --- |
| `when(query, (text) => { … })` | `_$when(() => (query()), (text) => { … })` |
| `when(query, search)` for an import | `_$when(() => (query()), _$calling(search))` |

What the first part reads is followed, also in a function that only a handler calls. The second part is like a handler: a `let` that only `when` uses there is not state.

### Shared state

`server/shared-state.ts`. A file with only a `<script>` that exports is an ordinary module. Its names have `_$` in front, so code that is not compiled cannot use them by mistake.

| In `state.soku` | Compiled |
| --- | --- |
| `export let user = null` | `let [user, _$set_user] = _$state(null)`, with `export { user as _$user, _$set_user as _$set_user }` |
| `export const isIn = user !== null` | `const isIn = _$const(…)`, with `export { isIn as _$isIn }` |
| `export const settings = { … }` | It does not follow state, and the importing file cannot know that. So it gets a function too: `const _$get_settings = () => settings`, with `export { _$get_settings as _$settings }` |
| `export function logout() { … }`, a class, `export const MAX = 20` | As it is: `export { logout as _$logout }` |

| In a component | Compiled |
| --- | --- |
| `import { user as me } from './state.soku'` | `import { _$user as me, _$set_user as _$set_me } from './state.soku'`. After that `me` is like a `let` of the component |
| `logout()` | `logout()`. It is like a function of the component: the changes in it are marked in its own file, so nothing goes around the call |

**The compiler reads the other file, and does not compile it.** Which kind a name has is plain from how it is declared, so two files can import from each other. Because another file can assign anything, an exported `let` is always state, and never surely a number.

**On the server** the script is in a function that `globalThis.__SOKUDO_SHARED__` runs at once: `const { user, _$set_user } = globalThis.__SOKUDO_SHARED__(() => { … })`. It holds back timers and requests, as the server does while it renders. Every page is rendered with fresh code, so it has its own state. A server that renders each visit with the same code would call that function once for each visit instead. Nobody's files would change.

## Runtime calls

| Call | Does |
| --- | --- |
| `createState(value)` | A `let` that is state: `[read, write]`. With `read(key)`, its reader runs again only when the value was `key` or is `key` now. `write` returns the new value. With `1` as its second argument it takes a function of the old value, which is then not followed. The page follows in `flush`, or in a microtask. |
| `createConst(fn)` | A `const` that follows state: `createMemo`, except that reading it never updates the page at once. Also for the default values of props. Components that use `createSignal` keep `createMemo`. |
| `within(value, how)` | `value`, and what reads it follows changes inside objects when `value` is one. `how` is 1 for an import, which other code can replace, 2 for what a call out of sight starts with, which a `const` does not follow, and 3 for both. |
| `touch(value, object, by)` | `value`. Something may have changed inside an object, and in `object` for sure, if it is given. What follows is marked at the next read of a `const`, or before the page is written. When `value` is a promise, it gives a new one, and does the same again when that ends. `by` is what started the work that did this. An effect with `see` then takes what is there as known. The page is written, except by expressions that start work themselves. Each look is for the changes of one `by`, so when another one comes, the page looks first. |
| `followErrors()` | Every file with `touch` or `calling` in it calls this when it is loaded. After an error that nobody caught, the page then looks at objects again: the code can have failed after half of a change. A page that only reads objects does not need `touch`, and so does not load it. |
| `calling(handler)` | A handler that is not a function of the component, with `touch` after it, also when it fails. It gets the same `this`. |
| `createMade(made, fn)` | `createConst`, for a `const` that can stay the same after a change inside an object. `made` says how it was made: see `Made` in `core.ts`. |
| `createWritten(fn)` | `createEffect`, for one that somebody wrote, as `always(fn)`. At the end of a run it makes one memo for everything it read with `see`, which gives a number that goes up when the content is different (`listOf`). The effect follows those numbers. In `sokudo/runtime/when`. |
| `see(get, from)` | `get(from)`, and an effect that somebody wrote remembers it. |
| `starter()`, `workFor(by, fn, ...args)` | What started the work that runs now, and `fn(...args)` as a part of the work of `by`. |
| `when(watch, run)` | Makes one list of everything in the value (`listOf`), and compares it with the list from after the last run. When it differs, `run` waits until no effect waits any more. Then all that wait run, and the page is updated again. In `sokudo/runtime/when`. |
| `flush()` | Runs the effects that wait, and then each `when` that waits, until there are none. `delegate` calls it after the handlers of an event, and the server before it reads the HTML. |
| `tmpl(html, all?, unwrap?)` | Returns a function that gives a fresh copy of the markup: its first element, or all its nodes. With `unwrap`, an outer `<svg>` or `<math>` that is only there for the parser is dropped. Only templates with such parts import it. |
| `textNode(parent, node)` | Returns `node` if it is a text node, otherwise inserts one before it. The server's HTML has no text node where the text was empty. Rows that are not hydrated skip it. |
| `str(value)` | The text of `{value}`: empty for `null`, `undefined` and `false` |
| `rangeEnd(node)` | The comment that closes the range `node` opens, skipping ranges inside it. For any other node, the node itself: a component can be one element or a range. |
| `bind(fn, text?)` | An effect in a row or branch. An error is logged and blanks `text`, and the rest keeps working. |
| `fail(error, text?)` | Logs an error in a shared run, blanks `text`, and returns the error as the last value, so the next one is written |
| `row.fn`, `follow(row)` | A row's own bindings, and what nested code calls to run again when the row gets another item or index |
| `setAttr(el, name, value)` | Writes an attribute. `null`, `undefined` and `false` remove it, and `true` sets it empty. `style` goes through `style.cssText`. |
| `setWord(el, name, value)` | The same for an attribute where true and false are words (`aria-*`, `data-*`, `draggable`, …). The compiler knows which those are. |
| `safeUrl(value)` | Around the value of `href`, `src`, `action`, `formaction` and `data`. A `javascript:` URL becomes `about:blank#blocked`. |
| `setField(el, name, value, server?)` | Writes `value`, `checked`, `selected` or `muted` as a property. When hydrating, it leaves a field the server already filled in, because the visitor can have changed it. |
| `setSelect(el, name, value, server?)` | The `value={…}` of a `<select>`. It writes it again when its options are different, until the visitor chooses one. |
| `setOption(el, name, value)` | The `value={…}` of an `<option>`: the attribute, and the number it came from, which `bindField` reads. |
| `bindField(el, name, get, set, server?)` | `bind:value` and `bind:checked`. It listens on the field itself, so the signal is up to date when `on*` handlers run. After a reset of the form, both are what the signal was at first. |
| `component(node, C, props, server?, row?)` | Each prop is a getter, so the child follows what is in it. A function is a plain value, because a getter would give another one at each look. In a List it follows its row when it is called. Renders `C` in place of `node`, or hydrates what starts at `node`. If that fails, it stops what the component started and renders it again. If that fails too, the nodes in the page stay. Returns its first node, and sets `row.end` if it is a range. |
| `slot(start, end, children, server?)` | Puts the children a component received, a block or nodes, between two comments |
| `List({ start, end, … })`, `Show({ start, end, … })` | The rows or the content are between these two comments. `children` (and `fallback`) receive the server's node when there is one. A List row also receives its `row`. `index: true` says that a row shows its index. |
| `delegate(names, around?)` | Listens for the events in the component's markup, once per page, on their way down and up. The event itself says whether it bubbles. `around` finds ranges, and only components with a reference that ends in `[` bring it. |
| `createEffect` | Bindings of the component's root. An error in the first run fails the component. |

`value`, `checked` and `disabled` are written as DOM properties, and `class` as `className` (as an attribute inside SVG).

## Event handlers

Handlers cost nothing until an event fires, so they are not attached. The markup names them, and one listener per event type on `document` finds them ([0011](../decisions/0011-event-delegation-on-document.md)).

- **Reference.** `data-on-<event>="<tag>:<index>"`. `<tag>` is a hash of the component's path and content.
- **Table.** `{ t: tag, x: [handlers] }` is `__px` on the component's first node: its element, or the comment that opens its range. The runtime walks up from the event's target to the nearest table with that tag, so a handler runs in the component that wrote it.
- **Passed children.** They end up inside another component, which can be a copy of the one that wrote them. So the outermost elements of theirs with a handler in them carry `__px` too, or `__pctx` in a row that a handler reads.
- **Row.** A row's first node carries `__pctx`, its row: `handlers` (the table), `item`, `index` and `outer` (enclosing rows). It is always current. Only rows whose handlers read the row have it, and the walk ends there.
- **Ranges.** A comment is not an ancestor. To find one, the walk must look at the siblings before each ancestor, which takes longer in a long list. A reference ends in `[` when what it looks for can be on a comment. Without it, only ancestors are looked at.
- **Order.** Handlers run from the target outwards, each with its own element as `currentTarget`, until one calls `stopPropagation()`. They are all found before the first one runs, because a handler can remove its element. An event that does not bubble runs only the handler on its target.
- **Signature.** `(e)` outside rows, `(e, item, index, $p)` inside. If the result is a function, it is called with the event, so `onClick={save}` and `onClick={() => save()}` both work.

## Elements and comments in the page

| Node | Purpose |
| --- | --- |
| `s-<hash>` class | On every element of a component whose CSS needs it. A child puts the `class` it is given on an element of its own, with this class in it ([specs 04](../specs/04-styling-and-csp.md#scoping)). |
| `<!--[-->` … `<!--]-->` | Around what is not exactly one element: a List, a Show, the children a component received, and a component or row with several nodes, text or nothing. They nest. |
| `<!---->` | Between static text and `{expr}`, so each stays its own text node. Also the place of a component before it renders. |

Nothing else is added. A component whose template is one List or Show shares that range. An element with `if` is a Show, and what `else` is on is its fallback, so each `else if` has a range inside the one before. One that renders only another component has its own, so both can have a table.

Comments that a template has itself are not written, because one like `<!--[if …]>` would look like a range.

## Added by the server render

| Marker | On | Meaning |
| --- | --- | --- |
| `data-p-key="<key>"` | List row that is one element, when the List has a `key` | The row's key. The client takes rows by key, and others by position. |
| `<!--[1-->` instead of `<!--[-->` | Show | The branch, not the fallback, was rendered. If the client disagrees, it renders again. |
| `pd-<hash>` class | Any element | A style the server rendered for a `style` binding. The binding removes the class when it first runs. |
| `ps-<hash>` class | Any element | A static `style="…"` compiled to a class ([0010](../decisions/0010-strict-style-csp.md)) |

## The nodes must be the ones the compiler counted

An HTML parser moves some elements: a `<div>` leaves a `<table>`, and a `<div>` ends an open `<p>`. The walk would then find other nodes. So the compiler:

- adds the `<tbody>` a browser would add
- fails the build for other markup a browser would rearrange, naming the elements

It sees one component at a time, so it cannot know that `<Row />` in a `<p>` starts with a `<div>`. After a page is rendered, `ssr.ts` checks all of it with the same rules. A page with a script fails the build, and one without gives a warning.

The rules are in `html-nesting.ts` and were compared with Chrome on about 48,000 combinations. Where they are stricter than Chrome, it is for table parts and page sections directly in `<svg>`. They miss some elements that do not belong in a `<select>`.

## Versioning the contract

- Any change to a name, shape or signature in this document is a breaking change under [0013](../decisions/0013-versioning-before-1-0.md). It is listed in the CHANGELOG with a migration note.
- Code written by hand against the runtime can depend on a name. When one changes, the runtime accepts the old name too for one minor release.
- The compiled output and the runtime always come from the same `sokudo` version, because the build bundles both. Pages built by one version are never hydrated by another.
- `tests/template-fuzz.test.ts` compiles random components and checks that the hydrated page equals the client-rendered one after every update, without any error or warning.
