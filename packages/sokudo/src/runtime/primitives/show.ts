import { createBranch, createEffect, hideBranch, logError, runBranch } from '../core.js';

export type ShowProps = {
  when: () => any;
  /** A branch's nodes. For hydration it gets the first node the server rendered, and binds those. */
  children: (server?: Node) => Node;
  fallback?: (server?: Node) => Node;
  /** Compiled components: two comments in the page, with the content between them. */
  start?: Node;
  end?: Node;
};

const enum Branch { None = -1, Fallback = 0, When = 1 }

export function Show(props: ShowProps) {
  let { start, end } = props;
  let result = end?.parentNode as Node;
  if (!start || !end) {
    result = document.createDocumentFragment();
    (result as DocumentFragment).append((start = document.createComment('[')), (end = document.createComment(']')));
  }

  /** The nodes on the page now. A List among them can have changed their number. */
  const content = () => {
    const nodes: Node[] = [];
    for (let n = start!.nextSibling; n && n !== end; n = n.nextSibling) nodes.push(n);
    return nodes;
  };

  // A hidden branch keeps its state, and what a visitor typed in it. So both belong to the
  // Show, not to the effect below: its rerun would dispose them.
  const branches = [createBranch(), createBranch()];
  /** Where each branch waits while hidden. Its nodes stay together, so a List inside keeps working. */
  const hidden: (DocumentFragment | undefined)[] = [];
  let shown = Branch.None;
  let hydrating = start.nextSibling !== end;

  createEffect(() => {
    let when: any = false;
    try {
      when = props.when();
      if (typeof when === 'function') when = when(); // when={isOpen}
    } catch (error) {
      logError('if or <Show>', error);
    }
    const next = when ? Branch.When : Branch.Fallback;
    if (next === shown) return;
    const render = next ? props.children : props.fallback;
    const parent = end!.parentNode;
    if (!parent) return;

    if (hydrating) {
      hydrating = false;
      // The opening comment says which branch the server rendered.
      if (((start as Comment).data === '[1') === !!next) {
        shown = next;
        if (render) runBranch(branches[next], () => render(content()[0]));
        return;
      }
      // The server rendered the other branch: start over.
      for (const node of content()) parent.removeChild(node);
    }
    if ((globalThis as any).__SOKUDO_SSR__) (start as Comment).data = next ? '[1' : '[';

    if (shown !== Branch.None) {
      const store = (hidden[shown] ||= document.createDocumentFragment());
      for (const node of content()) store.appendChild(node);
      hideBranch(branches[shown], true);
    }
    shown = next;
    hideBranch(branches[next], false);
    let nodes: Node | undefined = hidden[next];
    if (!nodes && render) {
      try {
        nodes = runBranch(branches[next], render);
      } catch (error) {
        logError('if or <Show>', error);
        shown = Branch.None; // Try again next time.
      }
    }
    if (nodes) parent.insertBefore(nodes, end!);
  });

  return result as DocumentFragment;
}
