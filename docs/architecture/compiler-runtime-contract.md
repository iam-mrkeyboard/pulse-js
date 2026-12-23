# Compiler–runtime contract

**Updated** 2026-12-22, for v0.19.0 ([decision 0016](../decisions/0016-templates-as-dom-code.md)). **Source** `server/template-transformer.ts`, `server/template-codegen.ts`, `server/html-nesting.ts`, `server/component-compiler.ts`, `runtime/dom.ts`, `runtime/ssr-markers.ts`.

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
const _$t1 = _$tmpl(`<div class="pulse-component-todos"><ul><pulse-list></pulse-list></ul></div>`);
const _$t8 = _$tmpl(`<li><b data-on-click="4mrvk2c9:0">x</b> </li>`);

export default function Todos(props) {
  const _$h = props._hydrationNode;          // the server's element, when hydrating
  // …the component's script…
  const _$n0 = _$h || _$t1();                // take the server's nodes, or a fresh copy
  const _$n4 = _$n0.firstChild.firstChild;   // walk to what is dynamic
  _$List({
    host: _$n4,
    each: () => (todos()),
    key: (todo, index) => (todo.id),
    adopt: true,
    children: (todo, index, _$s5, _$r7) => { // _$s5: the server's row, when hydrating
      const _$n6 = _$s5 || _$t8();
      const _$n9 = _$text(_$n6, _$n6.firstChild.nextSibling);
      let _$p10, _$p11;
      _$r7.fn = (todo) => {                  // runs now, and again when the item is replaced
        let _$v;
        (_$v = (todo.done ? 'done' : '') ?? '') !== _$p10 && (_$n6.className = _$p10 = _$v);
        (_$v = _$str(todo.text)) !== _$p11 && (_$n9.data = _$p11 = _$v);
      };
      _$n6.__pctx = _$r7;                    // event handlers find the row here
      _$r7.tag = '4mrvk2c9';
      return _$n6;
    },
  });
  _$n0.__px = { t: '4mrvk2c9', x: [(e, todo) => (() => remove(todo.id))] };
  return _$n0;
}
```

A template is split into **blocks**: the component's root, each List row, each Show branch, and the children passed to each component. Every block is printed the same way:

1. **Nodes.** Take the server's nodes if there are any, otherwise clone the block's markup, which is parsed once.
2. **Walk.** Find every node the block needs, before anything changes the tree.
3. **Mount.** Lists, Shows, components and slots.
4. **Bind.** Text and attributes. They come last because `<select value={x}>` needs its options to exist. In a component's root each has its own effect. In other blocks, simple ones share one run that writes only what differs, and calls that may be slow have their own effect ([0017](../decisions/0017-list-updates-in-place.md)).

Row variables are function parameters, so nested blocks read outer rows like any other JavaScript variable. Generated names start with `_$`, which component code must not use.

## Runtime calls

| Call | Does |
| --- | --- |
| `tmpl(html, all?, inner?)` | Returns a function that gives a fresh copy of the markup: its first element, or all its nodes. `inner` drops an outer `<svg>` or `<math>` that is only there for the parser. |
| `textNode(parent, node)` | Returns `node` if it is a text node, otherwise inserts one before it. The server's HTML has no text node where the text was empty. |
| `str(value)` | The text of `{value}`: empty for `null`, `undefined` and `false` |
| `rangeEnd(start)` | Finds the comment that closes a range, skipping ranges inside it |
| `bind(fn, text?)` | An effect in a row or branch. An error is logged and blanks `text`, and the rest keeps working. |
| `fail(error, text?)` | Logs an error in a shared run, blanks `text`, and returns the error as the last value, so the next one is written |
| `row.fn`, `follow(row)` | A row's own bindings, and what nested code calls to run again when the row gets another item or index |
| `setAttr(el, name, value)` | Writes an attribute. `null`, `undefined` and `false` remove it, `true` sets it empty, except where true and false are words (`aria-*`, `data-*`, `draggable`, …). `style` goes through `style.cssText`. |
| `safeUrl(value)` | Around the value of `href`, `src`, `action`, `formaction` and `data`. A `javascript:` URL becomes `about:blank#blocked`. |
| `setField(el, name, value, server?)` | Writes `value`, `checked`, `selected` or `muted` as a property. When hydrating, it leaves a field the server already filled in, because the visitor can have changed it. |
| `bindField(el, name, get, set, server?)` | `bind:value` and `bind:checked`. It listens on the field itself, so the signal is up to date when `on*` handlers run. |
| `component(node, C, props, server?)` | Renders `C` in place of `node`, or hydrates `node`. If that fails, it renders the component again. |
| `slot(host, children, server?)` | Fills `<slot>` with a block or with nodes |
| `List({ …, adopt: true })`, `Show({ …, adopt: true })` | `children` (and `fallback`) receive the server's node when there is one. A List row also receives its `row`. `index: true` says that a row shows its index. |
| `createEffect` | Bindings of the component's root. An error in the first run fails the component. |

`value`, `checked` and `disabled` are written as DOM properties, and `class` as `className` (as an attribute inside SVG).

## Event handlers

Handlers cost nothing until an event fires, so they are not attached. The markup names them, and one listener per event type on `document` finds them ([0011](../decisions/0011-event-delegation-on-document.md)).

- **Reference.** `data-on-<event>="<tag>:<index>"`. `<tag>` is a hash of the component's path and content.
- **Table.** The component's root element carries `__px = { t: tag, x: [handlers] }`. The runtime walks up from the event's target to the nearest table with that tag, so a handler always runs in the component that wrote it, even in markup passed to a child.
- **Row.** A row's element carries `__pctx`, its row: `tag`, `item`, `index` and `outer` (enclosing rows). It is always current. Only rows whose handlers read the row have it.
- **Order.** Handlers run from the target outwards, each with its own element as `currentTarget`, until one calls `stopPropagation()`. They are all found before the first one runs, because a handler can remove its element. An event that does not bubble runs only the handler on its target.
- **Signature.** `(e)` outside rows, `(e, item, index, $p)` inside. If the result is a function, it is called with the event, so `onClick={save}` and `onClick={() => save()}` both work.

A bare name (`data-on-click="save"`) is for hand-written roots that set `__pulseHandlers` (legacy).

## Elements and comments in the page

| Node | Purpose |
| --- | --- |
| `<div class="pulse-component-<name>">` | Root of every component. Carries `__px`. |
| `s-<hash>` class | On every element of a component whose CSS needs it. A child puts the `class` it is given on an element of its own, with this class in it ([specs 04](../specs/04-styling-and-csp.md#scoping)). |
| `<pulse-list>`, `<pulse-show>` | Host of a List or Show, with `display: contents` |
| `<!--[-->` … `<!--]-->` | Around a List or Show where a host element is not allowed: in `table`, `thead`, `tbody`, `tfoot`, `tr`, `colgroup`, `select`, `optgroup`, and anywhere in `<svg>` and `<math>` |
| `<slot>` | Holds the children a component received. Browsers give it `display: contents`. |
| `<!---->` | Between static text and `{expr}`, so each stays its own text node. Also the place of a component before it renders. |

A List row is one node. Text or several elements get a `<slot>` (`<g>` in SVG) around them. When a row's only content is another List or Show, that one has a host element. In a table or select none is allowed, so this fails the build.

These names are renamed to Sokudo names with one release of compatibility ([0012](../decisions/0012-rename-to-sokudo.md), [#83](https://github.com/iam-mrkeyboard/pulse-js/issues/83)). The `<div>` around every component is what still breaks components inside `<table>` and `<ul>` ([#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81)).

## Added by the server render

| Marker | On | Meaning |
| --- | --- | --- |
| `data-p-h="1"` | Page root | Rendered on the server; adopt it |
| `data-p-key="<key>"` | List row, when the List has a `key` | The row's key. The client takes rows by key, and others by position. |
| `data-p-show="1"` on the host, or `<!--[1-->` | Show | The branch, not the fallback, was rendered. If the client disagrees, it renders again. |
| `pd-<hash>` class | Any element | A style the server rendered for a `style` binding. The binding removes the class when it first runs. |
| `ps-<hash>` class | Any element | A static `style="…"` compiled to a class ([0010](../decisions/0010-strict-style-csp.md)) |

## The nodes must be the ones the compiler counted

An HTML parser moves some elements: a `<div>` leaves a `<table>`, and a `<div>` ends an open `<p>`. The walk would then find other nodes. So the compiler:

- adds the `<tbody>` a browser would add
- fails the build for other markup a browser would rearrange, naming the elements

The rules are in `html-nesting.ts` and were compared with Chrome on about 48,000 combinations. Where they are stricter than Chrome, it is for table parts and page sections directly in `<svg>`. They miss some elements that do not belong in a `<select>`.

## Versioning the contract

- Any change to a name, shape or signature in this document is a breaking change under [0013](../decisions/0013-versioning-before-1-0.md). It is listed in the CHANGELOG with a migration note.
- When a name changes, the runtime accepts both the old and new names for one minor release. `mountPrimitives`, which reads the markup of v0.18 and earlier, stays until the next minor release.
- The compiled output and the runtime always come from the same `sokudo` version, because the build bundles both. Pages built by one version are never hydrated by another.
- `tests/template-fuzz.test.ts` compiles random components and checks that the hydrated page equals the client-rendered one after every update.
