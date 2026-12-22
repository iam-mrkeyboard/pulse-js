/**
 * Splits a .pulse file into setup code, component CSS and markup.
 *
 * The component's own blocks are the first inline script and the first style that are not
 * inside another element. Everything else, such as JSON-LD in the page, is markup.
 */
import * as acorn from 'acorn';
import { RAW_ATTRIBUTE } from './html-parser';

export type Sections = { script: string; template: string; styles: string };

/** Elements without a closing tag. */
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/;
/** A script of any other type, such as application/ld+json, is data. */
const CODE_TYPE = /^(?:|module|ts|(?:text|application)\/(?:x-)?(?:java|ecma|type)script)$/i;
const TAG = /<(\/?)([A-Za-z][\w:-]*)/y;

/** Remove comments (JS line/block or HTML) that precede the first markup of a template. */
export function stripLeadingComments(text: string): string {
  let t = text.trim();
  for (;;) {
    if (t.startsWith('//')) {
      const nl = t.indexOf('\n');
      t = nl === -1 ? '' : t.slice(nl + 1).trimStart();
    } else if (t.startsWith('/*')) {
      const end = t.indexOf('*/');
      t = end === -1 ? '' : t.slice(end + 2).trimStart();
    } else if (t.startsWith('<!--')) {
      const end = t.indexOf('-->');
      t = end === -1 ? '' : t.slice(end + 3).trimStart();
    } else {
      return t;
    }
  }
}

interface Block {
  tag: 'script' | 'style';
  start: number;
  end: number;
  content: string;
  /** The elements that were open around it. */
  inside: Element[];
}
interface Element { tag: string; closed: boolean }

/** The position after the `}` that matches the `{` at `at`, or -1. */
function afterBraces(source: string, at: number): number {
  let depth = 0;
  for (let i = at; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

/** The position of the `>` that ends a tag. One in a quoted value or an {expression} does not count. */
function tagEnd(source: string, at: number): number {
  for (let i = at; i < source.length; i++) {
    const char = source[i];
    if (char === '>') return i;
    if (char === '"' || char === "'") {
      i = source.indexOf(char, i + 1);
      if (i === -1) return -1;
    } else if (char === '{') {
      const end = afterBraces(source, i);
      if (end !== -1) i = end - 1;
    }
  }
  return -1;
}

/** Whether a <script> with these attributes holds setup code. */
function isSetup(attributes: string): boolean {
  const names = attributes.replace(/"[^"]*"|'[^']*'/g, '""');
  if (/(?:^|\s)src(?=[\s=]|$)/i.test(names)) return false;
  const type = attributes.match(/(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/i);
  return !type || CODE_TYPE.test((type[1] ?? type[2] ?? type[3]).trim());
}

/** Every style and setup script in `source` that is not inside another element. */
function findBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  const open: Element[] = [];
  let i = 0;
  while (i < source.length) {
    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4);
      i = end === -1 ? source.length : end + 3;
      continue;
    }
    if (source[i] === '{') {
      const end = afterBraces(source, i);
      i = end === -1 ? i + 1 : end;
      continue;
    }
    TAG.lastIndex = i;
    const match = source[i] === '<' ? TAG.exec(source) : null;
    const close = match ? tagEnd(source, TAG.lastIndex) : -1;
    if (!match || close === -1) {
      i++;
      continue;
    }
    const start = i, tag = match[2].toLowerCase();
    const attributes = source.slice(start + match[0].length, close);
    i = close + 1;

    if (match[1]) {
      const at = open.map((element) => element.tag).lastIndexOf(tag);
      if (at !== -1) {
        open[at].closed = true;
        open.length = at;
      }
      continue;
    }
    if (attributes.endsWith('/') || VOID.test(tag)) continue;

    const own = tag === 'script' || tag === 'style';
    if (own || attributes.split(/[\s=]/).includes(RAW_ATTRIBUTE)) {
      // The content is text up to the closing tag.
      const length = source.slice(i).search(new RegExp(`</${tag}[\\s>]`, 'i'));
      if (length === -1) break;
      const content = source.slice(i, i + length);
      i = source.indexOf('>', i + length) + 1;
      if (own && (tag === 'style' || isSetup(attributes))) blocks.push({ tag, start, end: i, content, inside: [...open] });
      continue;
    }
    open.push({ tag, closed: false });
  }
  // An element that is never closed, such as <p>, does not hold the rest of the file.
  return blocks.filter((block) => !block.inside.some((element) => element.closed));
}

function isJavaScript(code: string): boolean {
  try {
    acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
    return true;
  } catch {
    return false;
  }
}

export function splitSections(file: string): Sections {
  let source = stripLeadingComments(file);

  // Setup code can also stand before the first tag, without a <script>.
  const firstTag = source.search(/<[A-Za-z\/!]/);
  const before = firstTag > 0 ? source.slice(0, firstTag).trim() : '';
  const mayBeCode = /\b(const|let|var|function|import|export)\b/.test(before);
  let setup = '';
  if (mayBeCode && isJavaScript(before)) {
    setup = before;
    source = source.slice(firstTag);
  }

  const blocks = findBlocks(source);
  const script = blocks.find((block) => block.tag === 'script');
  const style = blocks.find((block) => block.tag === 'style');
  let template = '', from = 0;
  for (const block of blocks) {
    if (block !== script && block !== style) continue;
    template += source.slice(from, block.start);
    from = block.end;
  }
  template = stripLeadingComments(template + source.slice(from));

  let code = [setup, script?.content].filter((part) => part?.trim()).join('\n');
  // Not plain JavaScript, so it may be TypeScript. With a <script> in the file it is text.
  if (!code && mayBeCode && template.startsWith(before)) {
    code = before;
    template = template.slice(before.length).trim();
  }
  return { script: code, template, styles: style?.content ?? '' };
}
