// ============================================================================
// FILE: src/server/html-nesting.ts
// What an HTML parser does to nested elements.
//
// Compiled components walk the elements as written, in templates and in the server's
// page. A browser rearranges some nestings: it moves a <div> out of a <table>, and ends a
// <p> where a <div> starts. The walk would then find other nodes, so these fail the build.
// ============================================================================

import type { ParsedNode } from '../bundler/compiler/html-parser';

const set = (names: string) => new Set(names.split(' '));

/** Elements that only accept certain children. Anything else is moved out or dropped. */
const ONLY: Record<string, Set<string>> = {
  table: set('caption colgroup thead tbody tfoot style script template'),
  thead: set('tr style script template'),
  tbody: set('tr style script template'),
  tfoot: set('tr style script template'),
  tr: set('td th style script template'),
  colgroup: set('col template'),
};

/** Elements dropped outside these parents. */
const NEEDS: Record<string, Set<string>> = {
  caption: set('table'), colgroup: set('table'), thead: set('table'), tbody: set('table'), tfoot: set('table'),
  tr: set('thead tbody tfoot'), td: set('tr'), th: set('tr'), col: set('colgroup'),
};

const HEADING = /^h[1-6]$/;
const ENDS_P = set('address article aside blockquote center dd details dialog dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li listing main menu nav ol p pre search section summary table ul');
/** An open element is not affected by what these contain. */
const BOUNDARY = set('caption td th table select object marquee applet template foreignobject');
/** An open <li>, <dt> or <dd> is not ended inside these. */
const LIST_BOUNDARY = set('article aside blockquote button center dd details dir dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup li main menu nav ol pre section summary ul');

/** HTML again inside these, although they are in an <svg> or <math>. */
export const HTML_INSIDE = set('foreignobject desc title mi mo mn ms mtext annotation-xml');
/** Elements that only exist in <svg> and <math>. Others, such as <a> and <title>, are HTML too. */
const SVG = set('animate animatemotion animatetransform circle clippath defs desc ellipse feblend fecolormatrix fecomponenttransfer fecomposite feconvolvematrix fediffuselighting fedisplacementmap fedistantlight fedropshadow feflood fefunca fefuncb fefuncg fefuncr fegaussianblur feimage femerge femergenode femorphology feoffset fepointlight fespecularlighting fespotlight fetile feturbulence filter foreignobject g image line lineargradient marker mask metadata mpath path pattern polygon polyline radialgradient rect set stop switch symbol text textpath tspan use view');
const MATH = set('annotation annotation-xml maction merror mfrac mi mmultiscripts mn mo mover mpadded mphantom mprescripts mroot mrow ms mspace msqrt mstyle msub msubsup msup mtable mtd mtext mtr munder munderover semantics');

/** `svg` or `math` for nodes that must be parsed inside one, although it is not there to see. */
export function namespaceOf(nodes: ParsedNode[]): string {
  const tag = nodes.map(firstElement).find((name) => name) ?? '';
  return SVG.has(tag) ? 'svg' : MATH.has(tag) ? 'math' : '';
}

/** End an open <svg> or <math>. */
const ENDS_FOREIGN = set('b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 head hr i img li listing menu meta nobr ol p pre ruby s small span strong strike sub sup table tt u ul var');

/** `ancestor` when a browser would not keep `tag` where it is, given its ancestors, outermost first. */
export function misplacedIn(tag: string, ancestors: string[]): string | null {
  const parent = ancestors[ancestors.length - 1];
  if (parent === undefined) return null;
  if (ENDS_FOREIGN.has(tag)) {
    const outer = [...ancestors].reverse().find((a) => a === 'svg' || a === 'math' || HTML_INSIDE.has(a));
    if (outer === 'svg' || outer === 'math') return outer;
  }
  if (tag === 'html' || tag === 'head' || tag === 'body' || tag === 'frame') return parent;
  if (ONLY[parent] && !ONLY[parent].has(tag)) return parent;
  if (NEEDS[tag] && !NEEDS[tag].has(parent)) return parent;
  if (HEADING.test(tag) && HEADING.test(parent)) return parent;
  if ((tag === 'option' || tag === 'optgroup') && parent === 'option') return parent;
  if ((tag === 'select' || tag === 'input') && ancestors.includes('select')) return 'select';

  const inside = (ends: (ancestor: string) => boolean, boundary: (ancestor: string) => boolean) => {
    for (let i = ancestors.length - 1; i >= 0; i--) {
      if (ends(ancestors[i])) return ancestors[i];
      if (BOUNDARY.has(ancestors[i]) || boundary(ancestors[i])) return null;
    }
    return null;
  };
  const none = () => false;
  return (ENDS_P.has(tag) ? inside((a) => a === 'p', (a) => a === 'button') : null)
    || (tag === 'a' || tag === 'button' ? inside((a) => a === tag, none) : null)
    || (tag === 'form' && ancestors.includes('form') ? 'form' : null)
    || (tag === 'li' ? inside((a) => a === 'li', (a) => LIST_BOUNDARY.has(a)) : null)
    || (tag === 'dt' || tag === 'dd' ? inside((a) => a === 'dt' || a === 'dd', (a) => LIST_BOUNDARY.has(a)) : null);
}

/** Text here is moved out of the table. */
export const rejectsText = (parent: string | undefined) => parent !== undefined && parent in ONLY;

/** Put rows written directly in a <table> in the <tbody> the browser would add. */
export function withTableBody(children: ParsedNode[]): ParsedNode[] {
  const out: ParsedNode[] = [];
  let body: ParsedNode | null = null;
  for (const child of children) {
    if (firstElement(child) !== 'tr') {
      body = null;
      out.push(child);
      continue;
    }
    if (!body) out.push(body = { type: 'element', tag: 'tbody', attributes: new Map(), children: [] });
    body.children!.push(child);
  }
  return out;
}

/** The element a node starts with, looking into List and Show. */
function firstElement(node: ParsedNode | undefined): string | undefined {
  // What a component starts with is in another file.
  if (node?.tag !== 'List' && node?.tag !== 'Show') return /^[A-Z]/.test(node?.tag ?? '') ? undefined : node?.tag?.toLowerCase();
  return firstElement(node.children?.find((c) => c.type === 'element'));
}
