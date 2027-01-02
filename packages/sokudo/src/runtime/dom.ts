// ============================================================================
// FILE: src/runtime/dom.ts
// What compiled components call to make, bind and update DOM nodes, and to handle events.
//
// Markup refers to event handlers by "<tag>:<index>"; this runtime never turns
// strings into code (no eval / new Function), so pages run under a CSP without
// 'unsafe-eval'.
// ============================================================================

import { attempt, createEffect, flush, logError, report, untrack } from './core.js';
import { around, isRendered, moveRange, rangeEnd } from './ranges.js';

export { around, rangeEnd };

// ----------------------------------------------------------------------------
// Helpers for compiled components (see server/template-codegen.ts)
// ----------------------------------------------------------------------------

/**
 * Markup as a function returning a fresh copy: its element, or all its nodes. Parsed when first
 * used. `change` can change what was parsed: see `unwrap`.
 */
export function tmpl(html: string, all?: boolean, change?: (content: DocumentFragment) => void): () => Node {
  let node: Node | undefined;
  return () => {
    if (!node) {
      const t = document.createElement('template');
      t.innerHTML = html;
      change?.(t.content);
      node = all ? t.content : t.content.firstChild!;
    }
    return node.cloneNode(true);
  };
}

/** Drops the outer element, an <svg> or <math> that is there for the parser. Only templates with such parts load this. */
export const unwrap = (content: DocumentFragment) => content.replaceChildren(...content.firstChild!.childNodes);

/** `node` if it is the text node a binding expects. The server's HTML has none where the text was empty. */
export function textNode(parent: Node, node: Node | null): Text {
  return node?.nodeType === 3 ? node as Text : parent.insertBefore(document.createTextNode(''), node);
}

/** A prop with a default, for `const { size = 1 } = props`. */
export const prop = (props: any, name: string, fallback: () => any) => () => {
  const value = props[name];
  return value === undefined ? fallback() : value;
};

/** An object as text. It can be the same object, with other text. `value + ''` fails for a `Temporal` date. */
export const now = (value: any) => value && typeof value === 'object' ? String(value) : value;

/** In development, an object without a text of its own is named in the browser's console. */
function withoutText(value: object) {
  if (/^\[object \w+\]$/.test(`${value}`) && !(globalThis as any).__SOKUDO_SSR__) console.warn(`[Sokudo] The page shows "${value}" for this. Show something in it, as in {user.name}:`, value);
}

/** What `{value}` shows: nothing for null, undefined and false, so `{open && 'Yes'}` works. */
export const str = (value: any) => value == null || value === false ? '' : typeof value === 'object' ? (process.env.NODE_ENV !== 'production' && withoutText(value), `${value}`) : value;

/** Report an error in a template expression. Returns it, so the next value counts as new. */
export function fail(error: unknown, text?: Text) {
  if (text) text.data = '';
  logError('a template expression', error);
  return error;
}

/** A binding in a row or branch. When it fails, the error is logged and the rest keeps working. */
export function bind(fn: () => void, text?: Text) {
  createEffect(() => {
    try {
      fn();
    } catch (error) {
      fail(error, text);
    }
  });
}

/**
 * Put a component in place of `node`, or hydrate what the server rendered there. Returns
 * its element, or the comment that opens its range. A `row` that is this component gets
 * the end of that range.
 */
export function component(node: Node, Component: (props: any) => Node, props: any, server?: unknown, row?: { end: Node | null }): Node {
  if (!node) throw new Error('The page does not match the component');
  try {
    if (server && isRendered(node)) props._hydrationNode = node;
    const root = attempt(() => Component(props));
    if (root && root !== node) {
      if (process.env.NODE_ENV !== 'production' && props._hydrationNode) console.warn(`[Sokudo] <${Component.name}> did not use the nodes the server rendered.`);
      const first = root.nodeType === 11 ? root.firstChild! : root;
      (node as ChildNode).before(root);
      moveRange(node, rangeEnd(node));
      node = first;
    }
  } catch (error) {
    logError(`<${Component?.name}>`, error);
    // The server's HTML may differ from what the component expects: build it again.
    if (props._hydrationNode) {
      props._hydrationNode = undefined;
      return component(node, Component, props, undefined, row);
    }
  }
  const end = rangeEnd(node);
  if (row && end !== node) row.end = end;
  return node;
}

/** Put the children that a component's parent passed between two comments: a compiled block, or nodes. */
export function slot(start: Node, end: Node, children: any, server?: unknown) {
  if (typeof children === 'function') children = children(server ? start.nextSibling : null);
  if (children && !server) (end as ChildNode).before(...[].concat(children));
}

/** Set an attribute. `null`, `undefined` and `false` remove it. */
export function setAttr(el: Element, name: string, value: any) {
  if (value == null || value === false) el.removeAttribute(name);
  else el.setAttribute(name, value === true ? '' : value);
}

/** The same for an attribute such as `aria-expanded`, where true and false are words. */
export const setWord = (el: Element, name: string, value: any) => setAttr(el, name, value == null ? value : String(value));

/**
 * Set an element's style, from text or from an object such as `{ color: 'red', '--gap': gap }`.
 * A strict Content-Security-Policy blocks style attributes, but not this.
 */
export function setStyle(el: any, value: any) {
  const { style } = el, isObject = typeof value === 'object';
  style.cssText = isObject ? '' : value || '';
  if (isObject) for (const name in value) {
    const text = value[name];
    if (text == null || text === false) continue;
    const [plain, important] = String(text).split(/\s*!\s*(?=important\s*$)/i);
    const property = name.startsWith('--') ? name : name.replace(/[A-Z]/g, '-$&').toLowerCase();
    style.setProperty(property, plain, important && 'important');
    if (process.env.NODE_ENV !== 'production' && plain && !style.getPropertyValue(property)) console.warn(`[Sokudo] The style ${name}: ${text} does nothing, because the browser does not accept it.`);
  }
  // A production server render moves inline styles into generated "pd-" classes
  // (strict style-src CSP); once the binding owns the style, drop them.
  if (!el.__pd) {
    el.__pd = 1;
    const cl = el.classList;
    for (let i = cl.length - 1; i >= 0; i--) if (cl[i].startsWith('pd-')) cl.remove(cl[i]);
  }
}

/** A class from text, from an object with what is on, `{ active: on }`, or from an array of these. */
export const classText = (value: any): string => typeof value !== 'object' ? value || '' : !value ? ''
  : (Array.isArray(value) ? value : Object.keys(value).filter((name) => value[name])).map(classText).filter(Boolean).join(' ');

/** A URL from an expression. A `javascript:` one would run code when it is opened, so it is replaced. */
export function safeUrl(value: any) {
  // Browsers ignore control characters in a URL's scheme.
  if (!/^javascript:/i.test(String(value).replace(/[\0- ]+/g, ''))) return value;
  if (process.env.NODE_ENV !== 'production') console.warn('[Sokudo] Blocked a javascript: URL:', value);
  return 'about:blank#blocked';
}

/** What a field's markup alone gives it, before the visitor or a script changes it. */
function initial(el: any, name: string) {
  const value = el['default' + name[0].toUpperCase() + name.slice(1)];
  if (value !== undefined || !el.options) return value;
  const options: HTMLOptionElement[] = Array.from(el.options);
  // Without `selected`, a browser takes the first one that can be chosen, and in a list box none.
  const first = el.getAttribute('size') > 1 ? undefined : options.find((o) => !o.matches(':disabled'));
  return (options.find((o) => o.hasAttribute('selected')) ?? first)?.value ?? '';
}

/** Set a form field's `value`, `checked`, `selected` or `muted`. The attribute only gives its initial state. */
export function setField(el: any, name: string, value: any, server?: Node | null) {
  value = name === 'value' ? String(value ?? '') : !!value;
  if (server && !el['$' + name]) {
    // The server rendered this value, so the visitor can have changed it since.
    el['$' + name] = true;
    if (initial(el, name) === value) return;
  }
  if (el[name] !== value) el[name] = value;
}

/** The `value={…}` of an <option>. The attribute is text, and `bind:value` on the <select> gives a number back as one. */
export function setOption(el: any, _name: string, value: any) {
  el.$number = typeof value === 'number' ? value : undefined;
  setAttr(el, 'value', value);
}

/** Run `write` when the options of a <select> are different: one that comes later can be the one it asks for. */
const withOptions = (el: Element, write: () => void) => new MutationObserver(write).observe(el, { childList: true, subtree: true, attributes: true, characterData: true });

/** Browsers say `input` and then `change`. What only says `change`, such as a test tool, counts too. */
const onChange = (el: Element, take: () => void) => ['input', 'change'].forEach((name) => el.addEventListener(name, take));

/** The `value={…}` of a <select>, which it keeps until the visitor chooses something. */
export function setSelect(el: any, name: string, value: any, server?: Node | null) {
  if (!el.$ask) {
    onChange(el, () => { el.$ask = () => {}; });
    withOptions(el, () => el.$ask());
  }
  setField(el, name, value, server);
  el.$ask = () => setField(el, name, value);
}

/** A form says that it is reset before it does it, and says nothing to its fields. */
const onReset = (event: any) => setTimeout(() => { if (!event.defaultPrevented) for (const el of event.target.elements) el.$reset?.(); });

/** `bind:value` and `bind:checked`: the field and a signal follow each other. */
export function bindField(el: any, name: 'value' | 'checked', get: () => any, set: (value: any) => void, server?: Node | null) {
  const read = () => {
    if (name === 'checked' || !/^(number|range)$/.test(el.type)) return el.options?.[el.selectedIndex]?.$number ?? el[name];
    return isNaN(el.valueAsNumber) ? null : el.valueAsNumber;
  };
  const take = () => set(read()), first = untrack(get);
  // Changed while the page's code was still loading.
  if (server && el[name] !== initial(el, name)) take();
  onChange(el, take);
  const write = () => {
    const value = get();
    // Half-typed numbers ("-") read as null. Writing that back would clear the field.
    if (read() !== value) setField(el, name, value);
  };
  createEffect(write);
  // A field that is made in the browser has no value of its own to go back to.
  el.$reset = () => { set(first); write(); };
  // Once for all, as it is the same function.
  document.addEventListener('reset', onReset, true);
  // Options that come later can be the ones the signal asks for.
  if (el.options) withOptions(el, () => untrack(write));
}

// ----------------------------------------------------------------------------
// Global Event Delegation
// ----------------------------------------------------------------------------

/** What the page listens for. It is on the document, for pages with more than one copy of this file. */
type Listening = Set<string> & { around?: typeof around };

/** A component's event handlers: `__px` on its root, and on every row of it that a handler reads. */
type Handlers = { t: string; x: ((event: Event, ...row: any[]) => any)[] };
/** What a handler needs from a row (a `Row` in core.ts). It is `__pctx` on the row's first node. */
type HandlerRow = { handlers: Handlers; item: any; index: number; outer: { item: any }[] | null };

/** The function that `data-on-<event>` on `el` refers to. */
function handlerOf(el: Element, ref: string): ((event: Event) => void) | undefined {
  // "<tag>:<index>": a closure of the component that wrote it, the nearest one around `el`
  // with that tag, also when `el` was passed to a child. In a List row that it reads, the row
  // knows the closures, and gives its item, index and the rows around it.
  // "<tag>:<index>[" when that component or row can be a range, which takes longer to find.
  const [tag, index] = ref.split(':'), inRange = ref.endsWith('[');
  let handlers: Handlers | undefined, row: HandlerRow | undefined;
  for (let node: any = el; node && !handlers; node = inRange ? (document as any).__sokudoEvents.around(node) : node.parentNode) {
    if (node.__px?.t === tag) handlers = node.__px;
    else if (node.__pctx?.handlers.t === tag) handlers = (row = node.__pctx as HandlerRow).handlers;
  }
  const fn = handlers?.x[parseInt(index)];
  return fn && ((event) => {
    const result = row ? fn(event, row.item, row.index, row.outer?.map((r) => r.item)) : fn(event);
    if (typeof result === 'function') result(event);
  });
}

/** Runs handlers as if each was a listener on its own element. */
function handleEvent(event: Event) {
  // On its way down, only one that does not come up again.
  if ((globalThis as any).__SOKUDO_SSR__ || (event.eventPhase === 1 /* Capturing */ && event.bubbles)) return;
  const attribute = `data-on-${event.type.toLowerCase()}`;
  let el = event.target as Element | null;
  if (!el!.closest) el = el!.parentElement;
  // Find them all first: a handler can take its element off the page.
  const found: [Element, (event: Event) => any][] = [];
  for (; el; el = event.bubbles ? el.parentElement : null) {
    const ref = el.getAttribute(attribute);
    const handler = ref && handlerOf(el, ref);
    if (handler) found.push([el, handler]);
    else if (process.env.NODE_ENV !== 'production' && ref) console.warn(`[Sokudo] No handler ${ref} for`, el);
  }
  for (const [element, handler] of found) {
    Object.defineProperty(event, 'currentTarget', { configurable: true, value: element });
    try {
      handler(event);
    } catch (error) {
      // A browser shows the error with its stack. Elsewhere, such as in a test, say whose it is.
      if (process.env.NODE_ENV !== 'production' && typeof process !== 'undefined') logError(`an on${event.type[0]!.toUpperCase()}${event.type.slice(1)} handler on <${element.localName}>`, error);
      else report(error);
    }
    if (event.cancelBubble) break; // stopPropagation() was called.
  }
  delete (event as any).currentTarget; // Ours. The browser's own is not on the event itself.
  flush(); // One event is one change.
}

/**
 * Listen at the document for the events a component's markup uses. An event that does not bubble, such
 * as `ended`, passes the document only on its way down to its element, and the others are handled on
 * their way up. Nobody can know before which one a custom event is. Components with handlers that may
 * belong to a range also give `around`, so that only they bring it along.
 *
 * Under `__SOKUDO_SSR__` it listens too: tests and builds can import a component first while
 * rendering, and use it later. `handleEvent` does nothing while that is set.
 */
export function delegate(names: string[], findAround?: typeof around) {
  if (typeof document === 'undefined') return;
  const listening: Listening = ((document as any).__sokudoEvents ||= new Set());
  if (findAround) listening.around = findAround;
  for (const name of names) {
    if (!listening.has(name)) {
      listening.add(name);
      document.addEventListener(name, handleEvent, true);
      document.addEventListener(name, handleEvent, { passive: false });
    }
  }
}
