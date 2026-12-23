// ============================================================================
// FILE: src/runtime/dom.ts
// Efficient DOM Runtime using Template Cloning and Path Traversal.
//
// Compiled components call the helpers in "Helpers for compiled components".
// Markup refers to event handlers by "<tag>:<index>"; this runtime never turns
// strings into code (no eval / new Function), so pages run under a CSP without
// 'unsafe-eval'.
// ============================================================================

import { createEffect, report, untrack, type Accessor } from './core.js';
import { around, isRendered, moveRange, rangeEnd } from './ranges.js';

export { rangeEnd };

// ----------------------------------------------------------------------------
// Template Management
// ----------------------------------------------------------------------------

const templateCache = new Map<string, HTMLTemplateElement>();

export function template(html: string): () => Node {
  return () => {
    let t = templateCache.get(html);
    if (!t) {
      t = document.createElement('template');
      t.innerHTML = html;
      templateCache.set(html, t);
    }
    return t.content.cloneNode(true);
  };
}

// ----------------------------------------------------------------------------
// Path Traversal
// ----------------------------------------------------------------------------

export function walk(root: Node, path: number[]): Node {
  let el = root;
  for (const index of path) {
    // For template clones, looking at content vs just node
    // Usually root is a DocumentFragment from cloneNode(true).
    // So we treat root as the fragment.

    // Safety check
    if (!el) throw new Error(`Sokudo Runtime: Invalid path traversal at index ${index}`);

    // We assume compiled paths use childNodes access
    el = el.childNodes[index];
  }
  return el;
}

// ----------------------------------------------------------------------------
// DOM Operations
// ----------------------------------------------------------------------------

// Robust Insert
export function insert(parent: Node, accessor: Accessor<any>, marker: Node | null = null) {
  let current: Node | Array<Node> | string = '';
  let currentNode: Node | null = null; // Track the DOM node we created

  createEffect(() => {
    const value = accessor();

    // Case 1: Simple Text/Number
    if (typeof value === 'string' || typeof value === 'number') {
      const str = String(value);
      if (current === str && currentNode) return;

      // If we already have a text node, update it
      if (currentNode && currentNode.nodeType === 3) {
        currentNode.nodeValue = str;
      } else {
        // Replace whatever we had with a new text node
        const newNode = document.createTextNode(str);
        if (currentNode) {
          parent.replaceChild(newNode, currentNode);
        } else {
          parent.insertBefore(newNode, marker);
        }
        currentNode = newNode;
      }
      current = str;
    }
    // Case 2: Null/Undefined (Clear)
    else if (value === null || value === undefined) {
      if (currentNode) {
        parent.removeChild(currentNode);
        currentNode = null;
      }
      current = '';
    }
  });
}

// Simplified 'insert' for Phase 2 starter.
// This version handles Text updates efficiently, which is 90% of use cases.
export function text(node: Node, accessor: Accessor<any>) {
  createEffect(() => {
    const value = accessor();
    node.textContent = String(value);
  });
}

export function setAttribute(node: Element, name: string, accessor: Accessor<any>) {
  createEffect(() => {
    const value = accessor();
    if (value === null || value === undefined) {
      node.removeAttribute(name);
    } else {
      node.setAttribute(name, String(value));
    }
  });
}

export function on(node: Node, eventName: string, handler: (e: Event) => void) {
  node.addEventListener(eventName, handler);
}

// ----------------------------------------------------------------------------
// Helpers for compiled components (see server/template-codegen.ts)
// ----------------------------------------------------------------------------

/**
 * Markup as a function returning a fresh copy: its element, or all its nodes. Parsed when first
 * used. `inner` drops the outer element, an <svg> or <math> that is there for the parser.
 */
export function tmpl(html: string, all?: boolean, inner?: boolean): () => Node {
  let node: Node | undefined;
  return () => {
    if (!node) {
      const t = document.createElement('template');
      t.innerHTML = html;
      if (inner) t.content.replaceChildren(...t.content.firstChild!.childNodes);
      node = all ? t.content : t.content.firstChild!;
    }
    return node.cloneNode(true);
  };
}

/** `node` if it is the text node a binding expects. The server's HTML has none where the text was empty. */
export function textNode(parent: Node, node: Node | null): Text {
  return node && node.nodeType === 3 ? node as Text : parent.insertBefore(document.createTextNode(''), node);
}

/** A prop with a default, for `const { size = 1 } = props`. */
export const prop = (props: any, name: string, fallback: () => any) => () => {
  const value = props[name];
  return value === undefined ? fallback() : value;
};

/** What `{value}` shows: nothing for null, undefined and false, so `{open() && 'Yes'}` works. */
export const str = (value: any) => value == null || value === false ? '' : value;

/** Report an error in a template expression. Returns it, so the next value counts as new. */
export function fail(error: unknown, text?: Text) {
  if (text) text.data = '';
  console.error('[Sokudo] Error in a template expression:', error);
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
    const root = Component(props);
    if (root && root !== node) {
      if (props._hydrationNode) console.warn(`[Sokudo] Hydration mismatch in <${Component.name}>: component returned a new tree.`);
      const first = root.nodeType === 11 ? root.firstChild! : root, last = rangeEnd(node);
      if (last !== node) moveRange(node.nextSibling!, last);
      (node as ChildNode).replaceWith(root);
      node = first;
    }
  } catch (error) {
    console.error(`[Sokudo] Failed to mount <${Component?.name}>:`, error);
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

/** Attributes where true and false are words. In all others they mean present and absent. */
const WORDS = /^(aria-|data-|(contenteditable|draggable|spellcheck|writingsuggestions|focusable|preserveAlpha|autoReverse|externalResourcesRequired)$)/i;

/** Set an attribute. `null`, `undefined` and `false` remove it. */
export function setAttr(el: Element, name: string, value: any) {
  if (name === 'style') {
    // A strict Content-Security-Policy blocks style attributes, but not this.
    (el as HTMLElement).style.cssText = value ? String(value) : '';
    // A production server render moves inline styles into generated "pd-" classes
    // (strict style-src CSP); once the binding owns the style, drop them.
    if (!(el as any).__pd) {
      (el as any).__pd = 1;
      const cl = el.classList;
      for (let i = cl.length - 1; i >= 0; i--) if (cl[i].startsWith('pd-')) cl.remove(cl[i]);
    }
    return;
  }
  if (typeof value === 'boolean' && !WORDS.test(name)) value = value ? '' : null;
  if (value == null) el.removeAttribute(name);
  else el.setAttribute(name, String(value));
}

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
  return (options.find((o) => o.hasAttribute('selected')) || options[0])?.value;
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

/** `bind:value` and `bind:checked`: the field and a signal follow each other. */
export function bindField(el: any, name: 'value' | 'checked', get: () => any, set: (value: any) => void, server?: Node | null) {
  const read = () => {
    if (name === 'checked' || !/^(number|range)$/.test(el.type)) return el[name];
    return Number.isNaN(el.valueAsNumber) ? null : el.valueAsNumber;
  };
  // Changed while the page's code was still loading.
  if (server && el[name] !== initial(el, name)) set(read());
  el.addEventListener(name === 'value' ? 'input' : 'change', () => set(read()));
  const write = () => {
    const value = get();
    // Half-typed numbers ("-") read as null. Writing that back would clear the field.
    if (read() !== value) setField(el, name, value);
  };
  createEffect(write);
  // Options that come later can be the ones the signal asks for.
  if (el.options) new MutationObserver(() => untrack(write)).observe(el, { childList: true, subtree: true, attributes: true, characterData: true });
}

// ----------------------------------------------------------------------------
// Global Event Delegation
// ----------------------------------------------------------------------------
const DELEGATED_EVENTS = ['click', 'input', 'change', 'submit', 'keydown', 'keyup', 'focus', 'blur'];
/** Events that do not bubble: delegated in the capture phase. */
const NON_BUBBLING = new Set(['focus', 'blur', 'mouseenter', 'mouseleave', 'pointerenter', 'pointerleave', 'load', 'error', 'scroll', 'toggle', 'invalid']);

/** A component's event handlers: `__px` on its root, and on every row of it that a handler reads. */
type Handlers = { t: string; x: ((event: Event, ...row: any[]) => any)[] };
/** What a handler needs from a row (a `Row` in core.ts). It is `__pctx` on the row's first node. */
type HandlerRow = { handlers: Handlers; item: any; index: number; outer: { item: any }[] | null };

/** The function that `data-on-<event>` on `el` refers to. */
function handlerOf(el: Element, ref: string): ((event: Event) => any) | undefined {
  let root: any = el;
  const colon = ref.indexOf(':');
  if (colon > 0) {
    // "<tag>:<index>": a closure of the component that wrote it, the nearest one around `el`
    // with that tag, also when `el` was passed to a child. In a List row that it reads, the row
    // knows the closures, and gives its item, index and the rows around it.
    // "<tag>:<index>[" when that component or row can be a range, which takes longer to find.
    const tag = ref.slice(0, colon), inRange = ref.endsWith('[');
    let handlers: Handlers | undefined, row: HandlerRow | undefined;
    for (; root && !handlers; root = inRange ? around(root) : root.parentNode) {
      if (root.__px?.t === tag) handlers = root.__px;
      else if (root.__pctx?.handlers.t === tag) handlers = (row = root.__pctx as HandlerRow).handlers;
    }
    const fn = handlers?.x[parseInt(ref.slice(colon + 1))];
    return fn && ((event) => {
      const result = row ? fn(event, row.item, row.index, row.outer?.map((r) => r.item)) : fn(event);
      return typeof result === 'function' ? result(event) : result;
    });
  }
  // Named handler on a hand-written root: data-on-click="increment" / "{increment}".
  while (root && !root.__pulseHandlers) root = root.parentNode;
  return root?.__pulseHandlers[ref.replace(/^\{\s*([\w$]+)\s*\}$/, '$1')];
}

/** Runs handlers as if each was a listener on its own element. */
function handleEvent(event: Event) {
  if ((globalThis as any).__SOKUDO_SSR__) return;
  const attribute = `data-on-${event.type.toLowerCase()}`;
  let el = event.target as Element | null;
  if (el && el.nodeType !== 1) el = el.parentElement;
  // Find them all first: a handler can take its element off the page.
  const found: [Element, (event: Event) => any][] = [];
  for (; el; el = event.bubbles ? el.parentElement : null) {
    const ref = el.getAttribute(attribute);
    if (ref === null) continue;
    const handler = handlerOf(el, ref);
    if (typeof handler === 'function') found.push([el, handler]);
    else console.warn(`Sokudo: Handler '${ref}' not found`, el);
  }
  for (const [element, handler] of found) {
    Object.defineProperty(event, 'currentTarget', { configurable: true, value: element });
    try {
      handler(event);
    } catch (error) {
      report(error);
    }
    if (event.cancelBubble) break; // stopPropagation() was called.
  }
  if (found.length) delete (event as any).currentTarget;
}

/**
 * Listen for `names` at the document (once per type per document). Compiled
 * components call this with the event types their markup uses, so any
 * `on<event>` works, not only the default set.
 *
 * Registration is allowed even while `__SOKUDO_SSR__` is set (happy-dom during
 * `renderPageStrict`): the first import of this module can happen during SSR in
 * tests/builds, and skipping then would leave the shared document with no
 * listeners after the flag clears. `handleEvent` no-ops under SSR instead.
 */
export function delegate(names: string[]) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const doc = document as any;
  const seen: Set<string> = doc.__pulseEvents || (doc.__pulseEvents = new Set());
  for (const evt of names) {
    if (seen.has(evt)) continue;
    seen.add(evt);
    document.addEventListener(evt, handleEvent, { capture: NON_BUBBLING.has(evt), passive: false });
  }
}

// Hydration Helper (prefer runtime/hydration.ts for full adopt-and-bind API)
export function hydrateDOM(Component: any, container: HTMLElement) {
  const hydrationRoot = container.firstElementChild as HTMLElement | null;
  if (hydrationRoot) {
    Component({ _hydrationNode: hydrationRoot });
  } else {
    console.warn('Sokudo Hydration: No SSR root found, falling back to mount.');
    const node = Component();
    container.appendChild(node);
  }
}

// Initialize Delegation for the default event set (once per document, even if
// several runtime copies load; never while server-rendering).
delegate(DELEGATED_EVENTS);

// Re-export adopt-and-bind API (dev-server historically imported hydrate from dom.js).
export { hydrate, hydrateAll, renderToString } from './hydration.js';
