import { createBranch, createEffect, hideBranch, logError, reset, runBranch } from '../core.js';
import { moveRange } from '../ranges.js';

export type ShowProps = {
  when: () => any;
  /** A branch's nodes. For hydration it gets the first node the server rendered, and binds those. */
  children: (server?: Node) => Node;
  fallback?: (server?: Node) => Node;
  /** For `if={…}`: what it hides ends, and is made again when it shows. What a <Show> hides waits. */
  fresh?: boolean;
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

  /** Take what is shown off the page, and put it in `to`. A List in it can have changed the number of nodes. */
  const clear = (to?: Node) => {
    if (start!.nextSibling !== end) moveRange(start!.nextSibling!, end!.previousSibling!, to);
  };

  // They belong to the Show, and not to the effect below: a condition that goes from 1 to 2 must
  // not end what it shows. A hidden branch of a <Show> keeps its state, and what a visitor typed.
  const branches = [createBranch(), createBranch()];
  /** Where each branch of a <Show> waits while hidden. Its nodes stay together, so a List inside keeps working. */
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
        if (render) runBranch(branches[next], () => render(start!.nextSibling!));
        return;
      }
      // The server rendered the other branch: start over.
      clear();
    }
    if ((globalThis as any).__SOKUDO_SSR__) (start as Comment).data = next ? '[1' : '[';

    if (shown !== Branch.None) {
      // First, so that `onCleanup` still finds the elements on the page.
      if (props.fresh) reset(branches[shown]);
      else hideBranch(branches[shown], true);
      clear(props.fresh ? undefined : hidden[shown] ||= document.createDocumentFragment());
    }
    shown = next;
    hideBranch(branches[next], false);
    let nodes: Node | undefined = hidden[next];
    if (!nodes && render) {
      try {
        nodes = runBranch(branches[next], render);
      } catch (error) {
        logError('if or <Show>', error);
        reset(branches[next]);
        shown = Branch.None; // Try again next time.
      }
    }
    if (nodes) parent.insertBefore(nodes, end!);
  });

  return result as DocumentFragment;
}
