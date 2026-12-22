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
import { P_COMPONENT, P_PROPS, markKey } from './ssr-markers.js';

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

/**
 * Compiler-generated expression table of one component instance: `t` is the
 * component tag used in "<tag>:<index>" references, `x` the closures.
 */
export interface ExprTable {
  t: string;
  x: Function[];
}

/** Row context for closures inside a List row: item, index, enclosing rows' items. */
interface RowCtx {
  v: any;
  i: number;
  p: any[];
}

const NO_PARENTS: any[] = [];

/** Resolve a "<tag>:<index>" reference against `table`; undefined if it belongs to another component. */
function resolveRef(table: ExprTable | null | undefined, ref: string | null): Function | undefined {
  if (!table || !ref) return undefined;
  const colon = ref.indexOf(':');
  if (colon < 0 || ref.slice(0, colon) !== table.t) return undefined;
  return table.x[+ref.slice(colon + 1)];
}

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

/** The comment that ends the range `start` opens. The server's nodes, and other ranges, can lie between them. */
export function rangeEnd(start: Node): Node {
  let node = start;
  for (let open = 1; open;) {
    node = node.nextSibling!;
    if (node.nodeType === 8) {
      const mark = (node as Comment).data[0];
      if (mark === '[') open++;
      else if (mark === ']') open--;
    }
  }
  return node;
}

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

/** Put a component in place of `node`, or hydrate the element the server rendered there. */
export function component(node: Node, Component: (props: any) => Node, props: any, server?: unknown): Node {
  if (!node) throw new Error('The page does not match the component');
  try {
    if (server && node.nodeType === 1) props._hydrationNode = node;
    const root = Component(props);
    if (root && root !== node) {
      if (props._hydrationNode) console.warn(`[Sokudo] Hydration mismatch in <${Component.name}>: component returned a new tree.`);
      (node as ChildNode).replaceWith(root);
      return root;
    }
  } catch (error) {
    console.error(`[Sokudo] Failed to mount <${Component?.name}>:`, error);
    // The server's HTML may differ from what the component expects: build it again.
    if (props._hydrationNode) {
      props._hydrationNode = undefined;
      return component(node, Component, props);
    }
  }
  return node;
}

/** Fill a component's `<slot>` with the children its parent passed: a compiled block, or nodes. */
export function slot(host: Element, children: any, server?: unknown) {
  const first = server ? host.firstChild : null;
  if (typeof children === 'function') children = children(first);
  if (!first && children) host.append(...[].concat(children));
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
// mountPrimitives: List and Show in hand-written markup.
// Deprecated: compiled components no longer use any of this, so it is only in
// bundles that import it. To be removed in the next minor release.
// ----------------------------------------------------------------------------

/** walk() that returns null instead of throwing. */
export function nodeAt(root: Node, path: number[]): Node | null {
  let el: Node | null = root;
  for (let i = 0; i < path.length; i++) {
    if (!el) return null;
    el = el.childNodes[path[i]] || null;
  }
  return el;
}

/**
 * Text node for a text binding at `path` under `root`. An empty string renders
 * no text node in serialized HTML, so after SSR the slot can be missing (or hold
 * the next sibling); in that case an empty Text node is inserted at the slot so
 * the binding still has a node to update. Call in document order.
 */
export function textAt(root: Node, path: number[]): Text | null {
  const parent = path.length > 1 ? nodeAt(root, path.slice(0, -1)) : root;
  if (!parent) return null;
  const node = parent.childNodes[path[path.length - 1]] || null;
  if (node && node.nodeType === 3) return node as Text;
  const t = document.createTextNode('');
  parent.insertBefore(t, node);
  return t;
}

type Binding = { type: string; path: number[]; name?: string; x: number };

/** What an event handler needs from a row (a `Row` in core.ts). It is `__pctx` on the row's element. */
type RowRef = { tag: string; item: any; index: number; outer: { item: any }[] | null };

/** True when `el` is not nested inside another List/Show owned by `container`. */
function ownedByContainer(el: Element, container: Element | DocumentFragment): boolean {
  let p = el.parentElement;
  while (p && p !== container) {
    const tag = p.tagName;
    if (tag === 'PULSE-LIST' || tag === 'PULSE-SHOW') return false;
    p = p.parentElement;
  }
  return true;
}

/**
 * Bind compiled List-row / Show-branch bindings. `resolve(path)` finds an
 * element (attribute bindings), `resolveText(path)` the text node of a text
 * binding (created when SSR dropped an empty one). Resolution runs in binding
 * (document) order before any effect, so repaired text slots keep later paths right.
 */
function applyBindings(
  bindings: Binding[],
  x: Function[],
  resolve: (path: number[]) => Node | null,
  resolveText: (path: number[]) => Text | null,
  v: any, i: any, p: any[],
  effect: (fn: () => void) => void,
) {
  const n = bindings.length;
  const targets: Array<Node | null> = new Array(n);
  for (let k = 0; k < n; k++) {
    const b = bindings[k];
    targets[k] = b.type === 'text' ? resolveText(b.path) : resolve(b.path);
  }
  for (let k = 0; k < n; k++) {
    const target = targets[k];
    if (!target) continue;
    const b = bindings[k];
    const fn = x[b.x];
    if (b.type === 'text') {
      effect(() => {
        let value: any;
        try { value = fn(v, i, p); } catch (e) { value = ''; }
        (target as Text).data = String(value);
      });
    } else {
      const name = b.name as string;
      const isProp = name === 'value' || name === 'checked';
      effect(() => {
        let value: any;
        try { value = fn(v, i, p); } catch (e) { value = ''; }
        if (isProp) (target as any)[name] = value;
        else setAttr(target as Element, name, /^(href|xlink:href|src|action|formaction|data)$/i.test(name) ? safeUrl(value) : value);
      });
    }
  }
}

/** Nearest row context of component `tag` at or above `el` (stops at `stop`). */
function rowCtxOf(el: Node | null, tag: string, stop: Node | null): RowCtx | null {
  let n: any = el;
  while (n && n !== stop) {
    const c = n.__pctx as RowRef | undefined;
    if (c && c.tag === tag) return { v: c.item, i: c.index, p: (c.outer || []).map((row) => row.item) };
    if (n.__px && n.__px.t === tag) return null;
    n = n.parentNode;
  }
  return null;
}

/** Props for a component placeholder / SSR root: compiled closure ("<tag>:<n>") or plain attributes. */
function componentProps(el: Element, exprs: ExprTable | null | undefined, ctx: RowCtx | null, attr: string): { props: any; ref: string | null } {
  const ref = el.getAttribute(attr);
  const fn = resolveRef(exprs, ref);
  if (fn) {
    const c = ctx || rowCtxOf(el, exprs!.t, null);
    const props = c ? fn(c.v, c.i, c.p) : fn();
    return { props, ref };
  }
  return { props: null, ref: null };
}

/**
 * Replace `[data-pulse-component]` placeholders under `root` with freshly rendered
 * component roots (fresh render, or content a Show/List creates later).
 */
function mountFreshComponents(root: ParentNode, components: Record<string, any> | undefined, exprs?: ExprTable | null, ctx: RowCtx | null = null) {
  if (!components || !root || !(root as any).querySelectorAll) return;
  const componentEls = root.querySelectorAll('[data-pulse-component]');
  componentEls.forEach(el => {
    const componentName = el.getAttribute('data-pulse-component');
    if (!componentName) return;

    const Component = components[componentName];
    if (Component && typeof Component === 'function') {
      // Props: compiled closure (expressions stay live via getters) or, for
      // hand-written markup, the placeholder's attributes as strings.
      let { props, ref } = componentProps(el, exprs, ctx, 'data-pulse-props');
      if (!props) {
        props = {};
        Array.from(el.attributes).forEach(attr => {
          if (attr.name.startsWith('data-pulse-')) return;
          if (attr.name === 'style' || attr.name === 'class') return;
          props[attr.name] = attr.value;
        });
      }

      // Handle Children
      const templateEl = el.querySelector('template[data-pulse-template]');
      if (templateEl) {
        props.children = Array.from((template(templateEl.innerHTML)() as DocumentFragment).childNodes);
      }

      try {
        const componentNode = Component(props);
        if (componentNode) {
          // Remember which component rendered here so hydration can adopt it later
          // (SSR serializes this attribute; the placeholder itself is gone).
          if (componentNode instanceof Element) {
            (componentNode as any).__pulseAdopted = true;
            componentNode.setAttribute(P_COMPONENT, componentName);
            if (ref) {
              componentNode.setAttribute(P_PROPS_REF, ref);
            } else if (Object.keys(props).some((k) => k !== 'children')) {
              const { children: _c, ...plain } = props;
              componentNode.setAttribute(P_PROPS, JSON.stringify(plain));
            }
          }
          el.replaceWith(componentNode);
        }
      } catch (e) {
        console.error(`Sokudo: Failed to mount component ${componentName}:`, e);
      }
    }
  });
}

/** Attribute on an SSR component root naming the parent's compiled props closure. */
const P_PROPS_REF = 'data-p-pr';

/** @deprecated Write a `.pulse` component, or call `List` and `Show` directly. */
export function mountPrimitives(
  container: HTMLElement | DocumentFragment,
  exprs: ExprTable | null | undefined,
  primitives: { List: any, Show: any, createEffect: any, components?: any },
  templates: Record<string, string> = {},
  ctx: RowCtx | null = null
) {
  if (!container) return;
  // Re-ensure defaults on the current document (idempotent).
  delegate(DELEGATED_EVENTS);
  // Closure arguments for List each / Show when evaluated in this container.
  const cv = ctx ? ctx.v : undefined;
  const ci = ctx ? ctx.i : undefined;
  const cp = ctx ? ctx.p : NO_PARENTS;
  const effect = primitives.createEffect;

  // Mount Lists
  if (primitives.List) {
    const lists = container.querySelectorAll('pulse-list');
    lists.forEach(el => {
      if (!ownedByContainer(el, container)) return;
      // Lists of other components (nested roots, slots) carry another tag.
      const eachFn = resolveRef(exprs, el.getAttribute('each'));
      if (!eachFn) return;
      const keyAttr = el.getAttribute('key');
      const keyX = keyAttr ? exprs!.x[+keyAttr] : undefined;
      const templateId = el.getAttribute('data-template-id');
      const bindingsStr = el.getAttribute('data-bindings');

      const inlineTpl = el.querySelector('template[data-pulse-template], template');
      const templateHtml = (templateId && templates[templateId])
        || (inlineTpl ? inlineTpl.innerHTML : '')
        || '';
      if (templateHtml) {
        const bindings: Binding[] = bindingsStr ? JSON.parse(bindingsStr) : [];
        const x = exprs!.x;
        const tag = exprs!.t;
        // Items of the enclosing rows, passed to row closures as `$p`.
        const rowParents = ctx ? [...cp, cv] : NO_PARENTS;
        const hasNested = /<pulse-(show|list)\b/.test(templateHtml);

        const getEach = () => {
          try {
            let result = eachFn(cv, ci, cp);
            // Unwrap signal accessors: each="{items}" where items is () => T[]
            if (typeof result === 'function') result = result();
            return Array.isArray(result) ? result : [];
          } catch (e) {
            console.error('Sokudo: Failed to evaluate List each:', e);
            return [];
          }
        };

        // Parse the row template once per list; each row is a deep clone.
        const rowTemplate = template(templateHtml);

        const keyFn = keyX
          ? (item: any, index: number) => keyX(item, index, rowParents)
          : undefined;

        // Adopt existing SSR rows (skip <template>)
        const initialNodes = Array.from(el.childNodes).filter(
          (n) => n.nodeType === Node.ELEMENT_NODE && (n as HTMLElement).tagName !== 'TEMPLATE'
        );

        el.setAttribute('data-p-list', '1');

        const bindRow = (
          resolve: (path: number[]) => Node | null,
          resolveText: (path: number[]) => Text | null,
          rowRoot: Node, item: any, index: number,
        ) => {
          // Delegated events inside the row (any type, incl. Show content rendered
          // later) find the row item here.
          (rowRoot as any).__pctx = { tag, item, index, outer: rowParents.map((item) => ({ item })) } as RowRef;
          applyBindings(bindings, x, resolve, resolveText, item, index, rowParents, effect);
          // Nested primitives (e.g. <Show> inside a <List> row) see the row item.
          if (hasNested && (rowRoot as any).querySelector) {
            mountPrimitives(rowRoot as HTMLElement, exprs, primitives, templates, { v: item, i: index, p: rowParents });
          }
        };

        primitives.List({
          each: getEach,
          key: keyFn,
          host: el,
          initialNodes,
          children: (item: any, index: number) => {
            const clone = rowTemplate() as DocumentFragment;
            mountFreshComponents(clone, primitives.components, exprs, { v: item, i: index, p: rowParents });
            const node = clone.firstElementChild || clone;
            bindRow((p) => nodeAt(clone, p), (p) => textAt(clone, p), node, item, index);
            if (keyFn && node instanceof Element) {
              try { markKey(node, keyFn(item, index)); } catch {}
            }
            return node;
          },
          // Hydration: SSR rows are adopted in place; bind them instead of re-rendering.
          // Row binding paths start at the row root (path[0] is the root's index).
          adopt: (node: Node, item: any, index: number) => {
            bindRow(
              (p) => (p[0] === 0 ? nodeAt(node, p.slice(1)) : null),
              (p) => (p[0] === 0 && p.length > 1 ? textAt(node, p.slice(1)) : null),
              node, item, index,
            );
          },
        });
        // Keep pulse-list host in the tree (SSR/hydration identity)
      }
    });
  }

  // Mount Shows
  if (primitives.Show) {
    const shows = container.querySelectorAll('pulse-show');
    shows.forEach(el => {
      if (!ownedByContainer(el, container)) return;
      const whenFn = resolveRef(exprs, el.getAttribute('when'));
      if (!whenFn) return;
      const fallbackFn = resolveRef(exprs, el.getAttribute('fallback'));
      const templateEl = el.querySelector(':scope > template[data-pulse-template]') || el.querySelector('template[data-pulse-template]');

      if (templateEl) {
        const branchHtml = templateEl.innerHTML;
        const branchTemplate = template(branchHtml);
        const bindingsStr = el.getAttribute('data-bindings');
        const bindings: Binding[] = bindingsStr ? JSON.parse(bindingsStr) : [];
        const x = exprs!.x;
        const hasNested = /<pulse-(show|list)\b/.test(branchHtml);

        const getWhen = () => {
          try {
            let result = whenFn(cv, ci, cp);
            if (typeof result === 'function') result = result();
            return result;
          } catch (e) { return false; }
        };

        // SSR branch: every node after the <template>, up to the SSR anchor.
        const initialNodes: Node[] = [];
        let offset = -1;
        const kids = el.childNodes;
        for (let k = 0; k < kids.length; k++) {
          const n = kids[k];
          if (n === templateEl) { offset = k + 1; continue; }
          if (offset < 0) continue;
          if (n.nodeType === 8 && (n as Comment).data === 'Show Anchor') break;
          initialNodes.push(n);
        }
        // Only whitespace (hand-written markup around the <template>): nothing to adopt.
        if (!initialNodes.some((n) => n.nodeType !== 3 || /\S/.test((n as Text).data))) initialNodes.length = 0;

        el.setAttribute('data-p-show', '1');

        // Fallback text follows its expression (fallback={'closed ' + n()}).
        const fallbackText = (t: Text) => {
          effect(() => {
            let v: any;
            try { v = fallbackFn!(cv, ci, cp); } catch { v = ''; }
            t.data = v == null ? '' : String(v);
          });
          return t;
        };
        const whenNow = initialNodes.length ? getWhen() : false;
        if (initialNodes.length && !whenNow && fallbackFn && initialNodes.length === 1 && initialNodes[0].nodeType === 3) {
          fallbackText(initialNodes[0] as Text);
        }

        // Hydration: bind the SSR branch in place when it is the "when" branch.
        if (initialNodes.length && offset >= 0 && whenNow) {
          const shift = (p: number[]) => [p[0] + offset, ...p.slice(1)];
          applyBindings(bindings, x, (p) => nodeAt(el, shift(p)), (p) => textAt(el, shift(p)), cv, ci, cp, effect);
          // Primitives inside the branch are owned by this Show, not the outer container.
          if (hasNested) mountPrimitives(el as HTMLElement, exprs, { ...primitives, components: undefined }, templates, ctx);
        }

        primitives.Show({
          when: getWhen,
          host: el,
          initialNodes,
          fallback: fallbackFn ? () => fallbackText(document.createTextNode('')) : undefined,
          children: () => {
            const clone = branchTemplate() as DocumentFragment;
            mountFreshComponents(clone, primitives.components, exprs, ctx);
            applyBindings(bindings, x, (p) => nodeAt(clone, p), (p) => textAt(clone, p), cv, ci, cp, effect);
            if (hasNested) mountPrimitives(clone, exprs, primitives, templates, ctx);
            return clone;
          }
        });
        // Keep pulse-show host (adopt SSR branch)
      }
    });
  }

  // Mount Components (e.g. Navbar)
  if (primitives.components) {
    // Fresh render: replace [data-pulse-component] placeholders with component roots.
    mountFreshComponents(container, primitives.components, exprs, ctx);

    // Hydration: component roots rendered on the server carry data-p-c. Adopt the
    // ones owned directly by this container (nested ones are adopted by their parent).
    const ssrComponents = container.querySelectorAll(`[${P_COMPONENT}]`);
    ssrComponents.forEach((el) => {
      if ((el as any).__pulseAdopted) return;
      const owner = el.parentElement ? el.parentElement.closest(`[${P_COMPONENT}]`) : null;
      if (owner && owner !== container && (container as Node).contains(owner)) return;
      const componentName = el.getAttribute(P_COMPONENT);
      const Component = componentName ? primitives.components[componentName] : undefined;
      if (!Component || typeof Component !== 'function') return;
      let { props } = componentProps(el, exprs, null, P_PROPS_REF);
      if (!props) {
        props = {};
        const raw = el.getAttribute(P_PROPS);
        if (raw) {
          try { props = JSON.parse(raw); } catch { props = {}; }
        }
      }
      (el as any).__pulseAdopted = true;
      try {
        // Set (not spread): spreading would read the props getters once and drop reactivity.
        props._hydrationNode = el;
        const result = Component(props);
        if (result && result !== el && result instanceof Node) {
          console.warn(`[Sokudo] Hydration mismatch in <${componentName}>: component returned a new tree.`);
          el.replaceWith(result);
        }
      } catch (e) {
        console.error(`Sokudo: Failed to hydrate component ${componentName}:`, e);
      }
    });
  }
} // End mountPrimitives

// ----------------------------------------------------------------------------
// Global Event Delegation
// ----------------------------------------------------------------------------
const DELEGATED_EVENTS = ['click', 'input', 'change', 'submit', 'keydown', 'keyup', 'focus', 'blur'];
/** Events that do not bubble: delegated in the capture phase. */
const NON_BUBBLING = new Set(['focus', 'blur', 'mouseenter', 'mouseleave', 'pointerenter', 'pointerleave', 'load', 'error', 'scroll', 'toggle', 'invalid']);

/** The function that `data-on-<event>` on `el` refers to. */
function handlerOf(el: Element, ref: string): ((event: Event) => any) | undefined {
  let root: any = el;
  const colon = ref.indexOf(':');
  if (colon > 0) {
    // Compiled handler "<tag>:<index>": a closure of the component that owns it (nearest
    // ancestor root with that tag; also finds the parent for markup it passed into a
    // child's slot). Inside a List row it gets the row item, index and enclosing rows.
    const tag = ref.slice(0, colon);
    let row: RowRef | null = null;
    while (root && !(root.__px && root.__px.t === tag)) {
      if (!row && root.__pctx && root.__pctx.tag === tag) row = root.__pctx;
      root = root.parentElement;
    }
    const fn = root?.__px.x[+ref.slice(colon + 1)];
    return fn && ((event) => {
      const result = row ? fn(event, row.item, row.index, row.outer?.map((r) => r.item)) : fn(event);
      return typeof result === 'function' ? result(event) : result;
    });
  }
  // Named handler on a hand-written root: data-on-click="increment" / "{increment}".
  while (root && !root.__pulseHandlers) root = root.parentElement;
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
