// ============================================================================
// FILE: src/runtime/hydration.ts
// Adopt-and-bind hydration — NEVER rebuild SSR DOM when it matches.
// ============================================================================

import { createRoot } from './core.js';
import { isRendered, moveRange, rangeEnd } from './ranges.js';

export type HydrateOptions = {
  props?: Record<string, any>;
  /** Called when SSR tree mismatches and we fall back to client render. */
  onMismatch?: (reason: string) => void;
};

/**
 * Hydrate a component in the element that holds what the server rendered: its first
 * element, or first range of nodes. The component binds those nodes and keeps them.
 * Without any, or when they do not match, it renders in the browser and warns.
 * Returns the component's first node.
 */
export function hydrate(
  Component: (props?: any) => Node,
  target: string | Element,
  options: HydrateOptions = {},
): Node | null {
  const el =
    typeof target === 'string' ? document.querySelector(target) : target;

  if (!el) {
    console.warn(`[Sokudo] Hydration target not found: ${target}`);
    return null;
  }

  const props = { ...(options.props || {}) };
  let server = el.firstChild;
  while (server && !isRendered(server)) server = server.nextSibling;
  let dispose = () => {};

  try {
    if (server) {
      props._hydrationNode = server;
      const result = createRoot((d) => {
        dispose = d;
        return Component(props);
      });
      if (!(result instanceof Node) || result === server) return server;
      options.onMismatch?.('component-returned-new-tree');
      console.warn('[Sokudo] Hydration mismatch: the component returned a new tree, which replaces the one of the server.');
      const first = add(result, el, server);
      moveRange(server, rangeEnd(server));
      return first;
    }

    options.onMismatch?.('missing-ssr-root');
    if (process.env.NODE_ENV !== 'production') {
      console.warn('[Sokudo] No SSR root found; falling back to client render.');
    }
    return add(Component(props), el);
  } catch (err: any) {
    console.error('[Sokudo] Hydration error:', err);
    dispose(); // Stop what was bound before the error.
    options.onMismatch?.(`error:${err?.message || err}`);
    try {
      el.innerHTML = '';
      return add(Component(options.props || {}), el);
    } catch (e2) {
      console.error('[Sokudo] Client render fallback failed:', e2);
      return null;
    }
  }
}

/** Add a component's nodes to `el`, and return the first one. */
function add(node: Node, el: Element, before: Node | null = null): Node | null {
  const first = node.nodeType === 11 ? node.firstChild : node;
  el.insertBefore(node, before);
  return first;
}

/** Render a component to an HTML string that `hydrate` can take over, in the current document (happy-dom or a browser). */
export function renderToString(
  Component: (props?: any) => Node,
  props: Record<string, any> = {},
): string {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  const g = globalThis as any;
  const wasServer = g.__SOKUDO_SSR__;
  g.__SOKUDO_SSR__ = true;
  try {
    holder.appendChild(Component(props));
    return holder.innerHTML;
  } finally {
    g.__SOKUDO_SSR__ = wasServer;
    holder.remove();
  }
}

export function hydrateAll(): void {
  const islands = document.querySelectorAll('[data-island]');
  if (islands.length === 0) return;

  islands.forEach(async (el) => {
    const islandId = el.getAttribute('data-island');
    if (!islandId) return;
    try {
      const module = await import(`/islands/${islandId}.js`);
      const propsAttr = el.getAttribute('data-props');
      const props = propsAttr ? JSON.parse(propsAttr) : {};
      hydrate(module.default, el as HTMLElement, { props });
    } catch (error: any) {
      console.error(`✗ Failed to hydrate island: ${islandId}`, error);
    }
  });
}

// Auto-hydrate islands if present (SPA islands mode)
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const run = () => {
    if (document.querySelector('[data-island]')) hydrateAll();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  }
}
