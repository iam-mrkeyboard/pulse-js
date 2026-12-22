import { createEffect, createScope } from '../core.js';
import { P_SHOW } from '../ssr-markers.js';

export type ShowProps = {
  when: () => any;
  initialNodes?: Node[];
  children: (server?: Node) => Node;
  fallback?: (server?: Node) => Node;
  /** Keep the content inside this host (pulse-show). */
  host?: Element;
  /** Instead of a host: two comments in the page, with the content between them. */
  start?: Node;
  end?: Node;
  /**
   * Hydration: `children` and `fallback` bind the server's nodes when they are given the
   * first one. Without it, those nodes are kept as they are.
   */
  adopt?: boolean;
};

const ANCHOR = 'Show Anchor';
const enum Branch { None = -1, Fallback = 0, When = 1 }

export function Show(props: ShowProps) {
  const { host, adopt } = props;
  let { start, end } = props;
  let result = (host || end?.parentNode) as Node;
  if (!end) {
    end = document.createComment(ANCHOR);
    if (host) {
      // Reuse the server's anchor instead of adding a second one.
      const anchor = Array.from(host.childNodes).find((n) => n.nodeType === 8 && (n as Comment).data === ANCHOR);
      if (anchor) end = anchor;
      else host.appendChild(end);
    } else {
      start = document.createComment('Show');
      result = document.createDocumentFragment();
      (result as DocumentFragment).append(start, ...(props.initialNodes || []), end);
    }
  }

  /** The nodes on the page now. A List among them can have changed their number. */
  const content = () => {
    const nodes: Node[] = [];
    for (let n = start ? start.nextSibling : host!.firstChild; n && n !== end; n = n.nextSibling) {
      if ((n as Element).tagName !== 'TEMPLATE') nodes.push(n);
    }
    return nodes;
  };

  // Branches stay alive while hidden, so they belong to the Show, not to the effect below
  // (its rerun would dispose them). They stop when the Show is disposed.
  const branch = createScope();
  /** Where each branch waits while hidden. Its nodes stay together, so a List inside keeps working. */
  const hidden: (DocumentFragment | undefined)[] = [];
  let shown = Branch.None;
  let hydrating = content().some((n) => adopt || n.nodeType !== 3 || /\S/.test((n as Text).data));

  /** Which branch the server rendered, written where hydration finds it. */
  const mark = (when: boolean) => {
    if (!host) (start as Comment).data = when ? '[1' : '[';
    else if (when) host.setAttribute(P_SHOW, '1');
    else host.removeAttribute(P_SHOW);
  };
  const marked = () => (host ? host.hasAttribute(P_SHOW) : (start as Comment).data === '[1');

  createEffect(() => {
    let when: any = false;
    try {
      when = props.when();
      if (typeof when === 'function') when = when(); // when={isOpen}
    } catch (err) {
      console.error('Sokudo: Error evaluating Show "when":', err);
    }
    const next = when ? Branch.When : Branch.Fallback;
    if (next === shown) return;
    const render = next ? props.children : props.fallback;
    const parent = end!.parentNode;
    if (!parent) return;

    if (hydrating) {
      hydrating = false;
      if (!adopt || marked() === !!next) {
        shown = next;
        if (adopt && render) branch(() => render(content()[0]));
        return;
      }
      // The server rendered the other branch: start over.
      for (const node of content()) parent.removeChild(node);
    }
    if (adopt && (globalThis as any).__SOKUDO_SSR__) mark(!!next);

    if (shown !== Branch.None) {
      const store = (hidden[shown] ||= document.createDocumentFragment());
      for (const node of content()) store.appendChild(node);
    }
    shown = next;
    let nodes: Node | undefined = hidden[next];
    if (!nodes && render) {
      try {
        nodes = branch(render);
      } catch (e) {
        console.error('Sokudo: Error rendering Show:', e);
        shown = Branch.None; // Try again next time.
      }
    }
    if (nodes) parent.insertBefore(nodes, end!);
  });

  return result as DocumentFragment;
}
