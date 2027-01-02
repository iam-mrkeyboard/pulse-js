// ============================================================================
// FILE: src/runtime/ranges.ts
// Nodes that belong together without an element around them: a List, a Show, the content
// of a <slot>, and a component or row that is not exactly one element.
//
// Two comments mark them: `<!--[-->` … `<!--]-->`. An HTML parser accepts comments
// everywhere, also in tables, and CSS does not see them.
// ============================================================================

const isComment = (node: Node | null): node is Comment => node?.nodeType === 8;

/** Whether the server rendered a component here: an element, or the start of a range. */
export const isRendered = (node: Node | null) => node?.nodeType === 1 || (isComment(node) && node.data[0] === '[');

/** The last node of what starts at `start`: the comment that closes its range, or `start` itself. */
export function rangeEnd(start: Node): Node {
  let node = start, open = 0;
  do {
    if (isComment(node)) {
      const mark = node.data[0];
      if (mark === '[') open++;
      else if (mark === ']') open--;
    }
  } while (open && (node = node.nextSibling!));
  return node;
}

/** The two comments of a List or Show, and what holds them: the page, or for code that is not compiled, a new fragment. */
export function range({ start, end }: { start?: Node; end?: Node }): [start: Node, end: Node, holder: DocumentFragment] {
  if (start && end) return [start, end, end.parentNode as DocumentFragment];
  const holder = document.createDocumentFragment(), [first, last] = ['[', ']'].map((mark) => holder.appendChild(document.createComment(mark)));
  return [first!, last!, holder];
}

/** Put the nodes from `first` to `last` before `ref` in `parent`, or take them off the page. */
export function moveRange(first: Node, last: Node, parent?: Node | null, ref: Node | null = null) {
  for (let node: Node | null = first, next; node; node = next) {
    next = node === last ? null : node.nextSibling;
    if (parent) parent.insertBefore(node, ref);
    else (node as ChildNode).remove();
  }
}

/** What is directly around `node`: the comment that opens a range it is in, or else its parent. */
export function around(node: Node): Node | null {
  let closed = 0;
  for (let sibling = node.previousSibling; sibling; sibling = sibling.previousSibling) {
    if (!isComment(sibling)) continue;
    const mark = sibling.data[0];
    if (mark === ']') closed++;
    else if (mark === '[' && !closed--) return sibling;
  }
  return node.parentNode;
}
