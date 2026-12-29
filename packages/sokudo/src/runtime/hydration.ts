// ============================================================================
// FILE: src/runtime/hydration.ts
// Take over a page the server rendered. Its nodes stay: components bind them.
// ============================================================================

import { createRoot, flush } from './core.js';
import { component } from './dom.js';
import { isRendered } from './ranges.js';

/**
 * Hydrate a component in the element that holds what the server rendered: its first
 * element, or first range of nodes. Without any, or when they do not match, the component
 * renders in the browser. Returns its first node.
 */
export function hydrate(Component: (props: any) => Node, target: Element, { props = {} }: { props?: Record<string, any> } = {}): Node {
  let server = target.firstChild;
  while (server && !isRendered(server)) server = server.nextSibling;
  if (process.env.NODE_ENV !== 'production' && !server) console.warn('[Sokudo] Nothing to hydrate: the server rendered no element. The component renders in the browser.');
  return createRoot(() => component(server || target.appendChild(document.createComment('')), Component, { ...props }, server));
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
    flush();
    return holder.innerHTML;
  } finally {
    g.__SOKUDO_SSR__ = wasServer;
    holder.remove();
  }
}
