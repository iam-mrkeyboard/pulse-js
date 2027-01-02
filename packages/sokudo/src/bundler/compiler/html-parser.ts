// ============================================================================
// FILE: src/bundler/compiler/html-parser.ts - NEW FILE
// Proper HTML parser using state machine
// ============================================================================

import * as acorn from 'acorn';
import { decodeEntities } from '../../server/template-transformer';
import { afterBraces, readExpression } from './braces';
import { groupConditions } from './conditions';
import { SourceError } from './errors';
import { withoutTypes } from './typescript';

export interface ParsedNode {
  type: 'element' | 'text' | 'comment' | 'expression';
  tag?: string;
  attributes?: Map<string, string | ParsedExpression>;
  /** Attributes without a value, as in <input disabled>. In `attributes` they are ''. */
  bare?: Set<string>;
  /** Where the name of each attribute is, and the text of its value. */
  places?: Map<string, [name: number, value: number]>;
  /** The text of `class="…"` on an element that has `class={…}` too. */
  classText?: string;
  /** The same for `style`. */
  styleText?: string;
  /** The List or Show of Sokudo, and not a component of that name. */
  builtIn?: 'List' | 'Show';
  children?: ParsedNode[];
  /** On a <Show>: what `else` shows. */
  otherwise?: ParsedNode[];
  content?: string;
  raw?: string;
  /** Where an element or an expression's code starts, in the parsed text. */
  at?: number;
  /** Where an element ends, and where its content starts and ends. */
  ends?: { at: number; from: number; to: number };
}

export interface ParsedExpression {
  type: 'expression';
  code: string;
  at?: number;
  /** What is between the quotes, when that is an object as text. */
  quoted?: string;
}

/** `{…}` as the value of an attribute, also between quotes. */
export const isExpression = (value: string | ParsedExpression | undefined) => typeof value === 'string' ? inBraces(value.trim()) : value !== undefined;

/** Whether the first brace ends at the last one. In "{a} and {b}" it does not. */
const inBraces = (text: string) => /^\{[^]*\}$/.test(text) && [-1, text.length].includes(afterBraces(text, 0));

/** Whether `{ open: false }` or `{"a": 1}` in quotes can only be an object, and not an expression in braces. */
function isObject(text: string): boolean {
  const parses = (code: string) => { try { return acorn.parse(`(${code}\n)`, { ecmaVersion: 'latest' }) as any; } catch { return null; } };
  return inBraces(text) && !parses(text.slice(1, -1)) && parses(text)?.body[0].expression.type === 'ObjectExpression';
}

/** What HTML calls this tag. Capitals make no difference to it: `<DIV>` is a div. `<Link>` is a component, and not its `<link>`. */
export const htmlName = (tag: string) => /^[A-Z].*[a-z]/.test(tag) ? tag : tag.toLowerCase();

/** Elements whose text content is never parsed (HTML raw-text elements). */
const RAW_TEXT_ELEMENTS = new Set(['script', 'style']);

/** Elements in which a browser finds only text: tags and comments in it are text too. A <title> in an <svg> is another element. */
export const holdsOnlyText = (tag: string, ancestors: string[]) => tag === 'textarea' || (tag === 'title' && !ancestors.includes('svg'));

/** Elements without content or a closing tag. */
const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

/** Elements whose closing tag HTML lets you leave out, and the tags that then end them (besides the parent's). */
const TABLE_PARTS = ['thead', 'tbody', 'tfoot'];
const OPTIONAL_END: Record<string, string[]> = {
  p: [], li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], option: ['option', 'optgroup'], optgroup: ['optgroup'],
  td: ['td', 'th', 'tr', ...TABLE_PARTS], th: ['td', 'th', 'tr', ...TABLE_PARTS], tr: ['tr', ...TABLE_PARTS],
  thead: TABLE_PARTS, tbody: TABLE_PARTS, tfoot: TABLE_PARTS,
};

/** The tags around a page, which Sokudo writes. `Body` can be a component. */
const PAGE_TAG = /^(?:html|head|body|HTML|HEAD|BODY)$/;

/** Attribute that keeps an element's children literal (like Astro `is:raw` / Vue `v-pre`). */
export const RAW_ATTRIBUTE = 'is:raw';

/**
 * Where the `</tag>` of an element with `is:raw` is, from the start of what is in it, or -1. The same tag can
 * be in there with an end of its own. Without one, as in a sample that only opens a tag, the first end counts.
 */
export function rawEnd(source: string, from: number, tag: string): number {
  // One that starts with a capital letter is a component: <Link> is no <link>.
  const parts = new RegExp(`<!--[^]*?-->|<(/?)${RegExp.escape(tag)}(?=[\\s/>])(?:"[^"]*"|'[^']*'|[^"'>])*>`, /^[A-Z]/.test(tag) ? 'g' : 'gi');
  parts.lastIndex = from;
  let depth = 1, first = -1;
  for (let part = parts.exec(source); part; part = parts.exec(source)) {
    if (part[1]) {
      if (first === -1) first = part.index;
      if (!--depth) return part.index;
    } else if (part[1] === '' && !part[0].endsWith('/>')) depth++;
  }
  return first;
}

/** Elements whose whitespace is significant. */
const PRESERVE_WS_ELEMENTS = new Set(['pre']);

/** Elements in a line of text that are a box of their own: a space next to them shows, and one at the edge inside does not. */
const BOXES = new Set([
  'audio', 'br', 'button', 'canvas', 'embed', 'iframe', 'img', 'input', 'math', 'meter', 'object', 'picture', 'progress', 'select', 'svg', 'textarea', 'video', 'wbr',
]);

/** Elements that are a piece of a line of text. */
const WORDS = new Set([
  'a', 'abbr', 'acronym', 'b', 'bdi', 'bdo', 'big', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'font', 'i', 'ins', 'kbd', 'label', 'map', 'mark', 'nobr', 'output',
  'q', 'ruby', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'time', 'tt', 'u', 'var', 'tspan', 'textpath',
]);

/**
 * Whether the text around an element goes on in it. What a component, List, Show or slot shows is not
 * known here, and it can be a word in a sentence. Neither is what a custom element shows. Without CSS
 * it is in the line.
 */
const isInText = (tag: string) => WORDS.has(tag.toLowerCase()) || /^[A-Z]|^slot$|-/.test(tag);

function isInlineNode(node: ParsedNode | undefined): boolean {
  if (!node) return false;
  if (node.type === 'text' || node.type === 'expression') return true;
  return node.type === 'element' && !!node.tag && (BOXES.has(node.tag) || isInText(node.tag));
}

/**
 * HTML-like whitespace handling for the children of `parent` (outside <pre>):
 * runs of whitespace collapse to one space; whitespace between two block-level
 * nodes is dropped; whitespace next to inline content (text, {expr}, <strong>, …)
 * is kept as a single space so words don't run together ("<strong>a</strong> b"
 * stays "a b"). At the start and the end of the parent, a space is kept in a
 * piece of text ("<b>a </b>b", "a<Show when={b}> b</Show>"). A line break there
 * only lays out the source, and is dropped.
 * Comments are dropped: they are authoring notes, not output.
 */
function normalizeChildren(children: ParsedNode[], parent = ''): ParsedNode[] {
  const nodes: ParsedNode[] = [], out: ParsedNode[] = [], inText = isInText(parent);
  for (const node of children) {
    const last = nodes[nodes.length - 1];
    // A comment is no border between two texts.
    if (node.type === 'text' && node.raw === undefined && last?.type === 'text' && last.raw === undefined) nodes[nodes.length - 1] = { type: 'text', content: last.content! + node.content };
    else if (node.type !== 'comment') nodes.push(node);
  }
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    if (node.type !== 'text' || node.raw !== undefined) {
      out.push(node);
      continue;
    }
    const prev = out[out.length - 1];
    const next = nodes[i + 1];
    const written = node.content || '';
    /** Whether a space next to `side` stays. Without one it is at an edge, and `space` is how it is written. */
    const stays = (side: ParsedNode | undefined, space: RegExp) => (side ? isInlineNode(side) : inText && !/[\r\n]/.test(space.exec(written)![0]));
    let text = written.replace(/\s+/g, ' ');
    if (text === ' ') {
      // Whitespace only. Between two nodes one of them has to be inline, and at an edge the only one.
      // A component with nothing but a space in it is given nothing, so it shows what it has for that.
      const side = prev ?? next;
      if (prev && next ? isInlineNode(prev) || isInlineNode(next) : stays(undefined, /^\s*/) && (side ? isInlineNode(side) : !/^[A-Z]|^slot$/.test(parent))) out.push({ type: 'text', content: ' ' });
      continue;
    }
    if (text.startsWith(' ') && !stays(prev, /^\s*/)) text = text.slice(1);
    if (text.endsWith(' ') && !stays(next, /\s*$/)) text = text.slice(0, -1);
    if (text) out.push({ type: 'text', content: text });
  }
  return out;
}

export class HTMLParser {
  private pos = 0;
  private input = '';
  /** The length of the whitespace before the input. */
  private indent = 0;
  /** > 0 while parsing inside <pre>: whitespace is kept verbatim. */
  private preserveWs = 0;
  /** The elements around the current position, in lower case. */
  private open: string[] = [];
  /** The <html>, <head> and <body> tags of the last parsed text, which are not in the result. */
  pageTags: ParsedNode[] = [];
  /** Of the last parsed text. */
  warnings: SourceError[] = [];
  /** Its expressions can have types. */
  private isTypeScript = false;

  parse(html: string, isTypeScript = false): ParsedNode {
    this.isTypeScript = isTypeScript;
    this.input = html.trim();
    this.indent = html.length - html.trimStart().length;
    this.pos = 0;
    this.open = [];
    this.pageTags = [];
    this.warnings = [];
    return { type: 'element', tag: 'root', children: groupConditions(normalizeChildren(this.parseChildren())) };
  }

  /** Stop the build at `pos`. */
  private fail(message: string, pos = this.pos): never {
    throw new SourceError(message, this.indent + pos);
  }

  /** Nodes up to the end, or to a tag that ends the current element. */
  private parseChildren(): ParsedNode[] {
    const children: ParsedNode[] = [];
    while (this.pos < this.input.length) {
      const [, slash, name] = this.match(/<(\/?)([A-Za-z][^\s\/>]*)/y) ?? [];
      const tag = name && htmlName(name), current = this.open[this.open.length - 1];
      if (slash) {
        if (this.open.includes(tag!)) break;
        this.fail(`</${name}> closes nothing: there is no open <${name}> here${tag === 'script' ? '. In a script, </script> ends it also in text and in a comment. Write <\\/script> there' : ''}`);
      }
      if (tag && OPTIONAL_END[current]?.includes(tag)) break;
      const node = this.parseNode();
      if (PAGE_TAG.test(node.tag ?? '')) {
        // As in a browser, which ignores these tags inside a page and keeps what is in them.
        this.pageTags.push(node);
        children.push(...node.children!);
      } else children.push(node);
    }
    return children;
  }

  private parseNode(): ParsedNode {
    if (this.peek(4) === '<!--') return this.parseComment();
    if (this.peek(1) === '{') return this.parseExpression();
    if (this.match(/<[A-Za-z]/y)) return this.parseElement();
    if (this.peek(2) === '<!') {
      // <!DOCTYPE html>: the page around a component is written by Sokudo.
      const end = this.input.indexOf('>', this.pos);
      this.pos = end === -1 ? this.input.length : end + 1;
      return { type: 'comment', content: '' };
    }
    return this.parseText();
  }

  private parseElement(): ParsedNode {
    const start = this.pos, at = this.indent + start;
    const tag = this.match(/<([A-Za-z][A-Za-z0-9\-:.]*)/y)![1], lowerTag = htmlName(tag);
    this.pos += tag.length + 1;
    const bare = new Set<string>(), places: ParsedNode['places'] = new Map(), { attributes, ...texts } = this.parseAttributes(tag, start, bare, places);
    let from = this.pos, to = -1;
    const element = (children: ParsedNode[]): ParsedNode => {
      const end = this.indent + this.pos;
      return { type: 'element', at, tag, attributes, bare, places, ...texts, children, ends: { at: end, from: this.indent + from, to: to < 0 ? end : this.indent + to } };
    };
    if (this.peek(2) === '/>') {
      this.pos += 2;
      return element([]);
    }
    from = ++this.pos; // >
    // An <Input> without an end was taken for an <input> before v0.21.1, and is still right.
    if (VOID_ELEMENTS.has(tag.toLowerCase()) && (lowerTag !== tag || !new RegExp(`</${RegExp.escape(tag)}[\\s>]`).test(this.input.slice(this.pos)))) return element([]);

    // Raw-text content: <script>/<style>, or any element marked `is:raw`
    // (children kept literal: no {expressions}, no tags, whitespace verbatim).
    if (RAW_TEXT_ELEMENTS.has(lowerTag) || attributes.has(RAW_ATTRIBUTE)) {
      attributes.delete(RAW_ATTRIBUTE);
      const end = RAW_TEXT_ELEMENTS.has(lowerTag) ? this.input.indexOf(`</${tag}`, this.pos) : rawEnd(this.input, this.pos, tag);
      if (end === -1) this.fail(`<${tag}> is never closed`, start);
      const content = this.input.slice(this.pos, end);
      this.pos = end;
      this.closeTag();
      return element(content ? [{ type: 'text', content, raw: content }] : []);
    }

    if (holdsOnlyText(lowerTag, this.open)) {
      const children = this.parseOnlyText(tag, start);
      this.closeTag();
      return element(children);
    }

    const preserve = PRESERVE_WS_ELEMENTS.has(lowerTag);
    if (preserve) this.preserveWs++;
    this.open.push(lowerTag);
    const children = this.parseChildren();
    this.open.pop();
    to = this.pos;
    const [closing, name] = this.match(/<\/([A-Za-z][^\s\/>]*)/y) ?? [];
    if (name && htmlName(name) === lowerTag) this.closeTag();
    else if (!(lowerTag in OPTIONAL_END)) this.fail(`<${tag}> is never closed${closing ? `, and ${closing}> comes after it` : ''}`, start);
    const keep = this.preserveWs > 0;
    if (preserve) this.preserveWs--;
    return element(groupConditions(keep ? children.filter((c) => c.type !== 'comment') : normalizeChildren(children, tag)));
  }

  private closeTag() {
    const end = this.input.indexOf('>', this.pos);
    if (end === -1) this.fail(`${this.input.slice(this.pos)} has no >`);
    this.pos = end + 1;
  }

  /** Attributes up to the `>` or `/>` of a tag that begins at `start`. */
  private parseAttributes(tag: string, start: number, bare: Set<string>, places: Map<string, [number, number]>): Pick<ParsedNode, 'classText' | 'styleText'> & { attributes: Map<string, string | ParsedExpression> } {
    const attributes = new Map<string, string | ParsedExpression>();
    // The two forms of these can be combined. A component gets one value for its style.
    const texts: Record<string, string[]> = /^[A-Z]/.test(tag) ? { class: [] } : { class: [], style: [] };
    const twice = (what: string, advice: string) => this.warnings.push(new SourceError(`<${tag}> has ${what}, and only the last one is used. ${advice}`, this.indent + start));
    for (;;) {
      this.skipWhitespace();
      if (this.pos >= this.input.length) this.fail(`the tag <${tag} has no >`, start);
      if (this.peek(1) === '>' || this.peek(2) === '/>') {
        const found: ReturnType<typeof this.parseAttributes> = { attributes };
        for (const name in texts) {
          const text = texts[name].join(name === 'class' ? ' ' : ';');
          if (!text) continue;
          if (isExpression(attributes.get(name))) found[`${name as 'class' | 'style'}Text`] = text;
          else attributes.set(name, text);
        }
        return found;
      }
      if (this.peek(1) === '/') {
        this.pos++; // Alone it means nothing.
        continue;
      }
      const name = this.match(/[^\s"'<>\/={}]+/y)?.[0];
      if (!name) {
        if (this.peek(1) === '{') this.fail(`an expression in <${tag}> needs a name: name={…}`);
        this.fail(`${this.peek(1)} does not belong in the tag <${tag}>`);
      }
      const at = this.indent + this.pos;
      places.set(name, [at, at]);
      this.pos += name.length;
      this.skipWhitespace();
      const has = attributes.has(name);
      if (this.peek(1) !== '=') {
        if (has) twice(`${name} twice`, 'Leave one out');
        attributes.set(name, '');
        bare.add(name);
        continue;
      }
      this.pos++;
      this.skipWhitespace();
      places.set(name, [at, this.indent + this.pos + (/["']/.test(this.peek(1)) ? 1 : 0)]);
      const value = this.parseAttributeValue(name);
      if (Object.hasOwn(texts, name)) {
        const other = isExpression(attributes.get(name));
        if (!isExpression(value)) {
          if ((value as string).trim()) texts[name].push((value as string).trim());
          if (other) continue;
        } else if (other) twice(`two ${name}={…}`, `Write one with both in it: ${name}=${name === 'class' ? '{[…, …]}' : '{{ ...a, ...b }}'}`);
      } else if (has) twice(`${name} twice`, 'Leave one out');
      attributes.set(name, value);
      bare.delete(name);
    }
  }

  private parseAttributeValue(name: string): string | ParsedExpression {
    const quote = this.peek(1);
    if (quote === '"' || quote === "'") {
      const end = this.input.indexOf(quote, this.pos + 1);
      if (end === -1) this.fail(`the ${quote} that starts the value of ${name} has no partner`);
      const value = this.input.slice(this.pos + 1, end), at = this.indent + this.pos + 1;
      this.pos = end + 1;
      const text = decodeEntities(value).trim();
      if (!isObject(text) || /^(?:on|bind:)/i.test(name)) return value;
      // Alpine, htmx and data-* have objects in their attributes. They are text here, as in HTML.
      if (/[^a-z]/i.test(name)) return { type: 'expression', code: JSON.stringify(decodeEntities(value)), at, quoted: value };
      throw new SourceError(`${name}="${value}" has an object in quotes. Write ${name}={${text}}${/^(class|style)$/i.test(name) ? '' : `, or for the text ${name}={${JSON.stringify(text)}}`}`, at);
    }
    if (quote === '{') return { type: 'expression', ...this.readBraces(true) };
    const value = this.match(/(?:(?!\/>)[^\s>])*/y)![0];
    this.pos += value.length;
    return value;
  }

  private parseText(): ParsedNode {
    // The first character can be a "<" that starts no tag, as in "a < b".
    const from = this.pos++;
    while (this.pos < this.input.length && !/[<{]/.test(this.input[this.pos])) this.pos++;
    return { type: 'text', content: this.input.slice(from, this.pos) };
  }

  /** Text and `{expression}`s, up to the end of a <textarea> or <title>. */
  private parseOnlyText(tag: string, start: number): ParsedNode[] {
    const children: ParsedNode[] = [], end = new RegExp(`\\{|</${tag}(?=[\\s/>])`, 'gi');
    for (;;) {
      end.lastIndex = this.pos;
      const next = end.exec(this.input) ?? this.fail(`<${tag}> is never closed`, start);
      if (next.index > this.pos) children.push({ type: 'text', content: this.input.slice(this.pos, next.index), at: this.indent + this.pos });
      this.pos = next.index;
      if (next[0] !== '{') return children;
      children.push(this.parseExpression());
    }
  }

  /** `{expression}` in text. One with only a comment in it is a comment. */
  private parseExpression(): ParsedNode {
    const { code, at } = this.readBraces();
    return code ? { type: 'expression', content: code, at } : { type: 'comment', content: '' };
  }

  private readBraces(isValue = false): { code: string; at: number } {
    const { code, at, end } = readExpression(this.input, this.pos, this.indent, isValue);
    this.pos = end;
    if (!this.isTypeScript || !code) return { code, at };
    try {
      const plain = withoutTypes(code, { isExpression: true }).code;
      return { code: plain.trim(), at: at + plain.length - plain.trimStart().length };
    } catch (error: any) {
      throw new SourceError(`cannot compile template expression {${code}}: ${String(error.message).replace(/ \(\d+:\d+\)$/, '')}`, at + (error.pos ?? 0));
    }
  }

  private parseComment(): ParsedNode {
    const end = this.input.indexOf('-->', this.pos + 4);
    if (end === -1) this.fail('this comment is never closed');
    const content = this.input.slice(this.pos + 4, end).trim();
    this.pos = end + 3;
    return { type: 'comment', content };
  }

  private peek(n: number): string {
    return this.input.slice(this.pos, this.pos + n);
  }

  /** What a sticky pattern finds at the current position. */
  private match(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = this.pos;
    return pattern.exec(this.input);
  }

  private skipWhitespace(): void {
    while (this.pos < this.input.length && /\s/.test(this.input[this.pos])) this.pos++;
  }
}
