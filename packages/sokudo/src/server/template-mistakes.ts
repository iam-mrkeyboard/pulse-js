// ============================================================================
// FILE: src/server/template-mistakes.ts
// Things that people write by habit, from another framework or with a letter wrong, and that
// do nothing here. The build would say nothing, and the page would just not work.
// ============================================================================

import { SourceError } from '../bundler/compiler/errors';
import { htmlName, type ParsedExpression, type ParsedNode } from '../bundler/compiler/html-parser';
import { isTypo } from './events';

type Value = string | ParsedExpression;
/** What to write instead of an attribute. `code` is what is in its quotes or braces, and `value` is that with them. */
type Meant = (code: string, value: string, match: RegExpExecArray) => string;

const capital = (name: string) => name[0]!.toUpperCase() + name.slice(1);
const as = (name: string): Meant => (_, value) => `${name}=${value}`;
const code = (name: string): Meant => (inside) => `${name}={${inside}}`;

/** Of Vue, Angular and Svelte, on an element or a component. None of these names means anything in HTML. */
const DIRECTIVES: [RegExp, Meant][] = [
  [/^(?:v-if|\*ngIf|ng-if)$/, code('if')],
  [/^(?:v-else-if|else-if|elseif|elif)$/i, code('else if')],
  [/^v-else$/, () => 'else'],
  [/^(?:v-for|\*ngFor)$/, (inside) => {
    const [, item = 'item', items = 'items'] = /^\(?\s*(?:let\s+)?([\w$]+).*?\s(?:in|of)\s+([^;]+)/.exec(inside) ?? [];
    return `<List each={${items.trim()}} as="${item}"> around it`;
  }],
  [/^v-show$/, (inside) => `hidden={!(${inside})}`],
  [/^(?:v-model|\[\(ngModel\)\])$/, code('bind:value')],
  [/^(?:v-on:|@)([a-z-]+)(?:\.[\w.]+)?$|^\(([a-z]+)\)$/i, (inside, _, [, name, other]) => `on${capital((name ?? other)!)}={${inside}}`],
  [/^(?:v-bind)?:key$/, (inside) => `key="${inside.split('.').pop()}" on the <List>`],
  [/^(?:v-bind)?:([\w-]+)$|^\[([\w-]+)\]$/, (inside, _, [, name, other]) => `${name ?? other}={${inside}}`],
  [/^class:([\w-]+)$/, (inside, _, [, name]) => `class={{ ${/-/.test(name!) ? `'${name}'` : name}: ${inside || name} }}`],
  [/^style:([\w-]+)$/, (_, value, [, name]) => `style={{ ${/-/.test(name!) ? `'${name}'` : name}: ${value.replace(/^\{([^]*)\}$/, '$1') || name} }}`],
];

/** Of React, where HTML and SVG have another name. On a component they can be props. */
const ATTRIBUTES: Record<string, string> = {
  className: 'class', htmlFor: 'for', defaultValue: 'value', defaultChecked: 'checked', acceptCharset: 'accept-charset', httpEquiv: 'http-equiv', xlinkHref: 'href',
};
const SVG = new Set(('strokeWidth strokeLinecap strokeLinejoin strokeDasharray strokeDashoffset strokeMiterlimit strokeOpacity fillRule fillOpacity clipRule clipPath stopColor stopOpacity '
  + 'textAnchor dominantBaseline alignmentBaseline baselineShift fontFamily fontSize fontStyle fontWeight letterSpacing wordSpacing textDecoration markerStart markerMid markerEnd pointerEvents '
  + 'vectorEffect floodColor floodOpacity lightingColor colorInterpolation colorInterpolationFilters shapeRendering textRendering imageRendering paintOrder').split(' '));

function meant(name: string, given: Value, isElement: boolean): string | undefined {
  const value = (typeof given === 'object' && given.quoted) || given;
  const inside = typeof value === 'string' ? value : value.code;
  const short = inside.length > 60 || inside.includes('\n') ? '…' : inside, written = typeof value === 'string' ? `"${short}"` : `{${short}}`;
  for (const [pattern, write] of DIRECTIVES) {
    const match = pattern.exec(name);
    if (match) return write(short, written, match);
  }
  if (!isElement) return;
  const known = Object.hasOwn(ATTRIBUTES, name) ? ATTRIBUTES[name]! : SVG.has(name) ? name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`) : undefined;
  return known && as(known)(short, written, [] as any);
}

/** What Sokudo's own tags take. An `if` and an `else` are not there anymore. */
const TAKES = { List: ['each', 'as', 'index', 'key'], Show: ['when', 'fallback'] };

/** The component that `tag` was meant to be: one with another capital, or with a letter wrong. */
const closest = (tag: string, components: string[]) => components.find((name) => name.toLowerCase() === tag.toLowerCase()) ?? components.find((name) => isTypo(tag, name));

/**
 * What does nothing in this template, and what to write instead. `components` are the names that the script
 * has for them, and `small` are those of components that start with a small letter.
 */
export function templateMistakes(root: ParsedNode, source: string, components: string[], small: string[] = []): SourceError[] {
  const found: SourceError[] = [], all: ParsedNode[] = [];
  const isBuiltIn = ({ builtIn, tag = '' }: ParsedNode, name: string) => builtIn === name || (tag === name && !components.includes(name));
  const visit = (node: ParsedNode, list?: ParsedNode) => {
    all.push(node);
    for (const child of [...node.children ?? [], ...node.otherwise ?? []]) {
      // `key` on what is repeated, as in React.
      if (list && !list.attributes!.has('key') && child.attributes?.has('key')) {
        const key = child.attributes.get('key')!, name = typeof key === 'string' ? key : /^[\w$]+\.([\w$]+)$/.exec(key.code)?.[1];
        found.push(new SourceError(`key on <${child.tag}> does nothing. It belongs on the <List>: <List … key=${name ? `"${name}"` : `{${(key as ParsedExpression).code}}`}>`, child.places?.get('key')?.[0] ?? child.at));
      }
      visit(child, isBuiltIn(child, 'List') ? child : isBuiltIn(child, 'Show') ? list : undefined);
    }
  };
  visit(root);
  // Alpine and petite-vue work on the finished page, and have the same names.
  const others = all.some(({ attributes }) => [...attributes?.keys() ?? []].some((name) => /^(?:x-|v-scope$)/.test(name)));

  for (const node of all) {
    const { tag = '', attributes, at } = node;
    // {{ name }} is an object with a name in it.
    const double = node.type === 'expression' && /^\{\s*([\w$]+)\s*\}$/.exec(node.content!);
    if (double) found.push(new SourceError(`{${node.content}} shows an object. One pair of braces is enough: {${double[1]}}`, at));
    if (node.type !== 'element' || tag === 'root') continue;
    const isComponent = /^[A-Z]/.test(tag) && htmlName(tag) === tag, isList = isBuiltIn(node, 'List'), builtIn = isList || isBuiltIn(node, 'Show');
    // <UI.Badge>, as in JSX. Its name can be anything that is not the one of a part of Sokudo.
    const part = /^[A-Za-z][\w$]*\.(?:[\w$]+\.)*([A-Z][\w$]*)$/.exec(tag)?.[1];
    if (part) {
      const own = part in TAKES ? tag.replaceAll('.', '') : part;
      found.push(new SourceError(`<${tag}> shows no component. One has a name of its own here: import ${capital(own)} from '…/${part}.soku', and write <${capital(own)}>`, at));
    } else if (isComponent && !builtIn && !components.includes(tag)) {
      const other = closest(tag, [...components, 'List', 'Show']);
      const advice = !other ? `Import it: import ${tag} from '…/${tag}.soku'` : other.toLowerCase() === tag.toLowerCase() ? `It is imported as ${other}` : `Did you mean <${other}>?`;
      found.push(new SourceError(`there is no component ${tag} here, so the page has an empty <${tag.toLowerCase()}>. ${advice}`, at));
    }
    // `import card from './card.soku'` and <card />.
    const name = isComponent ? undefined : small.find((other) => other.toLowerCase() === tag.toLowerCase());
    if (name) found.push(new SourceError(`<${name}> is an element of HTML here, and not the component. The name of a component starts with a capital letter: import ${capital(name)}, and write <${capital(name)}>`, at));
    if (isList && attributes?.get('each') === undefined) found.push(new SourceError('<List> shows nothing without each. Write <List each={items} as="item">', at));
    if (builtIn) {
      const own = isList ? 'List' : 'Show', takes = TAKES[own];
      for (const name of node.places?.keys() ?? []) {
        if (!attributes!.has(name) || takes.includes(name)) continue;
        const near = takes.find((other) => isTypo(name, other));
        const advice = near ? `Did you mean ${near}?` : /^(class|id|style|on[A-Z]\w*)$/.test(name) ? 'Put it on the element in it' : `It takes ${takes.slice(0, -1).join(', ')} and ${takes.at(-1)}`;
        found.push(new SourceError(`${name} on <${own}> does nothing. ${advice}`, node.places!.get(name)![0]));
      }
    }
    // A custom element can have any attribute.
    if (!attributes || others || builtIn || tag.includes('-')) continue;
    for (const [name, value] of attributes) {
      const write = meant(name, value, !isComponent);
      if (write) found.push(new SourceError(`${name} on <${tag}> does nothing. Write ${write}`, node.places?.get(name)?.[0] ?? at));
    }
  }

  // <>…</> is text in HTML. Alone, "<>" can be an operator.
  const says = (mark: string) => all.some(({ type, content, raw }) => type === 'text' && raw === undefined && content!.includes(mark));
  if (says('<>') && says('</>')) found.push(new SourceError('<> and </> are shown as text here. Leave them out: a component can have several elements at the top', source.indexOf('<>')));
  return found.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}
