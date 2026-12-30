/**
 * `if={…}`, `else if={…}` and `else` on elements. The parser turns
 *
 *   <p if={a}>1</p> <p else if={b}>2</p> <p else>3</p>
 *
 * into the tree of <Show when={a}>1 {otherwise: <Show when={b}>2 {otherwise: 3}</Show>}</Show>,
 * so the rest of the compiler knows one kind of condition.
 */
import { SourceError } from './errors';
import type { ParsedNode } from './html-parser';

/** `nodes`, the children of one element, with every chain of conditions as one node. */
export function groupConditions(nodes: ParsedNode[]): ParsedNode[] {
  if (!nodes.some((node) => node.attributes?.has('if') || node.attributes?.has('else'))) return nodes;
  const result: ParsedNode[] = [];
  /** The last condition of the chain that an `else` here belongs to. */
  let last: ParsedNode | null = null;
  /** Spaces after it. Between two parts of a chain they show nothing. */
  let spaces: ParsedNode[] = [];
  for (const node of nodes) {
    const { attributes } = node;
    if (!attributes?.has('if') && !attributes?.has('else')) {
      if (last && node.type === 'text' && !node.content?.trim()) {
        spaces.push(node);
        continue;
      }
      result.push(...spaces, node);
      last = null;
      spaces = [];
      continue;
    }

    const test = attributes.get('if'), isElse = attributes.has('else');
    if (test !== undefined && typeof test === 'string') throw new SourceError(`if on <${node.tag}> needs a condition in braces, as in if={open}`, node.at);
    if (isElse && attributes.get('else') !== '') throw new SourceError(`else on <${node.tag}> takes no value. For another condition, write else if={…}`, node.at);
    if (isElse && !last) throw new SourceError(`<${node.tag} else> must come right after an element with if={…} or else if={…}`, node.at);
    attributes.delete('if');
    attributes.delete('else');
    node.bare?.delete('else');

    const part: ParsedNode = test === undefined ? node
      : { type: 'element', tag: 'Show', builtIn: 'Show', at: node.at, attributes: new Map([['when', test]]), children: [node] };
    if (isElse) last!.otherwise = [part];
    else result.push(...spaces, part);
    last = test === undefined ? null : part;
    spaces = [];
  }
  return [...result, ...spaces];
}
