/**
 * Splits a component file into setup code, component CSS and markup.
 *
 * The component's own blocks are the first inline script, and every style, that are not inside
 * another element. Everything else, such as JSON-LD in the page, is markup.
 */
import * as acorn from 'acorn';
import { afterBraces } from './braces';
import { SourceError, type Section } from './errors';
import { htmlName, rawEnd, RAW_ATTRIBUTE } from './html-parser';
import { withoutTypes } from './typescript';
import { decodeEntities } from '../../server/template-transformer';

export interface Sections {
  /** JavaScript, also when it was written in TypeScript. */
  script: string;
  /** The same as it is in the file, with its types. */
  written: string;
  template: string;
  styles: string;
  /** `<script lang="ts">`. The expressions in `template` can still have types. */
  isTypeScript: boolean;
  /** Why the types could not be taken out of `script`. */
  problem?: SourceError;
  /** Where in the file a character of a section is. */
  offsetIn(section: Section, at: number): number;
}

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
  isTypeScript: boolean;
  /** `<style media="print">`. */
  media?: string;
  /** Where the content starts. */
  from: number;
  /** The elements that were open around it. */
  inside: Element[];
}
interface Element { tag: string; closed: boolean }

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

/** The value of an attribute in the text of a tag. */
function valueOf(name: string, attributes: string): string | undefined {
  const match = attributes.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"']+))`, 'i'));
  return match ? (match[1] ?? match[2] ?? match[3])!.trim() : undefined;
}

/** Whether a <script> with these attributes holds setup code. */
function isSetup(attributes: string): boolean {
  const names = attributes.replace(/"[^"]*"|'[^']*'/g, '""');
  return !/(?:^|\s)src(?=[\s=]|$)/i.test(names) && CODE_TYPE.test(valueOf('type', attributes) ?? '');
}

/** `lang="ts"`, or a type that says the same. */
const isTypeScript = (attributes: string): boolean => /^(ts|typescript)$/i.test(valueOf('lang', attributes) ?? '') || /(^ts|typescript)$/i.test(valueOf('type', attributes) ?? '');

/**
 * What the parser says about a script, with the reason when it stops inside text or a comment. As in a
 * page, `</script>` ends the script there too.
 */
export function scriptProblem(code: string, error: { message?: string; pos?: number }): string {
  const message = String(error.message).replace(/ \(\d+:\d+\)$/, '');
  const isCut = /^Unterminated (string|template|comment)/.test(message) && (message.includes('string') ? !code.slice(error.pos).includes('\n') : true);
  return isCut ? `${message}. If </script> is in it, the script ends there, also in text and in a comment. Write <\\/script>` : message;
}

/** What can hold any text in CSS. */
const CSS_TEXT = /\/\*[^]*?\*\/|"(?:\\[^]|[^"\\\n])*"|'(?:\\[^]|[^'\\\n])*'/g;

/** Whether `</style>` ended these styles inside text or a comment. `after` has the rest then, and the tag that was meant. */
const isCutStyle = (css: string, after: string): boolean => /\/\*|["'][^\n]*$/.test(css.replace(CSS_TEXT, ' ')) && /^<\/style/i.test(/<\/?style\b/i.exec(after)?.[0] ?? '');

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
    const start = i, tag = htmlName(match[2]);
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
      const last = own ? i + source.slice(i).search(new RegExp(`</${tag}[\\s>]`, 'i')) : rawEnd(source, i, tag);
      if (last < i) break;
      const content = source.slice(i, last), from = i;
      i = source.indexOf('>', last) + 1;
      if (own && (tag === 'style' || isSetup(attributes))) blocks.push({ tag, start, end: i, content, isTypeScript: tag === 'script' && isTypeScript(attributes), media: valueOf('media', attributes), from, inside: [...open] });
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

/** Attributes whose text is code, also without braces: `<List each="items">` and `onclick="save()"`. */
const QUOTED_CODE = /\s(?:each|when|key|on[a-z][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

/** The names that a template with types uses as values: components, and what its expressions read. */
function namesIn(template: string): Set<string> {
  const names = new Set(Array.from(template.matchAll(/<([A-Z][\w$]*)/g), ([, name]) => name!));
  const read = (code: string) => {
    try {
      withoutTypes(code.trim(), { isExpression: true }).values.forEach((name) => names.add(name));
    } catch { /* It is text, or the template parser says what is wrong. */ }
  };
  for (let i = template.indexOf('{'); i !== -1;) {
    const end = afterBraces(template, i);
    if (end !== -1) read(template.slice(i + 1, end - 1));
    i = template.indexOf('{', end === -1 ? i + 1 : end);
  }
  for (const [, text, other] of template.matchAll(QUOTED_CODE)) read(decodeEntities(text ?? other!));
  return names;
}

/** Text put together from parts of a file, that knows where each part was. */
class Pieces {
  text = '';
  private readonly parts: { at: number; from: number }[] = [];

  add(text: string, from: number) {
    this.parts.push({ at: this.text.length, from });
    this.text += text;
  }

  offset(at: number): number {
    const part = this.parts.filter((p) => p.at <= at).pop();
    return part ? part.from + at - part.at : at;
  }
}

/** What setup code without a `<script>` has in it. */
const CODE = /\b(const|let|var|function|import|export)\b/;

/**
 * Where the markup starts in a file that can have setup code before it. A tag stands on a line of its own or
 * after a statement. The `<` in `a<b` does not, and what is before one in text is not JavaScript.
 */
function firstTagIn(source: string): number {
  const first = source.search(/<[A-Za-z\/!]/);
  if (!CODE.test(source.slice(0, Math.max(first, 0)))) return first;
  let start = -1;
  for (const { index } of source.matchAll(/(?<=(?:^|[;}])[ \t]*)<(?:[A-Za-z][^\s\/>;]*(?=[\s\/>])|[\/!])/gm)) {
    if (isJavaScript(source.slice(0, index))) return index;
    if (start === -1) start = index;
  }
  return start === -1 ? first : start;
}

export function splitSections(file: string): Sections {
  let source = stripLeadingComments(file);
  // It only took text off the start and whitespace off the end.
  let start = file.trimEnd().length - source.length;

  // Setup code can also stand before the first tag, without a <script>.
  const firstTag = firstTagIn(source);
  const before = firstTag > 0 ? source.slice(0, firstTag).trim() : '';
  const mayBeCode = CODE.test(before);
  const script = new Pieces(), template = new Pieces();
  if (mayBeCode && isJavaScript(before)) {
    script.add(before, start);
    source = source.slice(firstTag);
    start += firstTag;
  }

  const blocks = findBlocks(source);
  const setup = blocks.find((block) => block.tag === 'script');
  const styles = blocks.filter((block) => block.tag === 'style');
  let from = 0;
  for (const block of blocks) {
    if (block !== setup && block.tag !== 'style') continue;
    template.add(source.slice(from, block.start), start + from);
    from = block.end;
  }
  template.add(source.slice(from), start + from);
  let markup = stripLeadingComments(template.text);
  let skipped = template.text.trimEnd().length - markup.length;

  if (setup?.content.trim()) script.add((script.text && '\n') + setup.content, start + setup.from - (script.text ? 1 : 0));
  // Not plain JavaScript, so it may be TypeScript. With a <script> in the file it is text.
  if (!script.text && mayBeCode && markup.startsWith(before)) {
    script.add(before, template.offset(skipped));
    markup = markup.slice(before.length).trim();
    skipped = template.text.trimEnd().length - markup.length;
  }
  let code = script.text, problem: SourceError | undefined;
  if (setup?.isTypeScript) try {
    let inTemplate: Set<string>;
    ({ code } = withoutTypes(code, { isUsed: (name) => (inTemplate ??= namesIn(markup)).has(name) }));
  } catch (error: any) {
    problem = new SourceError(`the script is not valid TypeScript: ${scriptProblem(code, error)}`, error.pos ?? 0, 'script');
  }
  const css = new Pieces();
  for (const { content, from, end, media } of styles) {
    if (media?.startsWith('{')) problem ??= new SourceError('the media of a <style> cannot change. Write it as text: media="print"', css.text.length, 'style');
    else if (media) css.add(`@media ${media} {`, start + from);
    css.add(content, start + from);
    if (isCutStyle(content, source.slice(end))) problem ??= new SourceError('</style> ends the styles here, also in text and in a comment. Write <\\/style>', css.text.length, 'style');
    // The end of a <style> closes what is open in it, and nothing of it goes on in the next one.
    const rest = content.replace(CSS_TEXT, ' '), open = rest.split('{').length - rest.split('}').length + (media ? 1 : 0);
    if (styles.length > 1 || media) css.add(`${rest.includes('/*') ? '*/' : ''}${'}'.repeat(Math.max(open, 0))}\n`, start + from + content.length);
  }
  return {
    script: code, written: script.text, template: markup, styles: css.text, isTypeScript: !!setup?.isTypeScript, problem,
    offsetIn: (section, at) => (section === 'script' ? script.offset(at) : section === 'style' ? css.offset(at) : template.offset(skipped + at)),
  };
}

/** Drop the contents of `is:raw` elements (literal code samples) before scanning markup. */
export function stripRawContent(template: string): string {
  let text = '', from = 0;
  for (const match of template.matchAll(/<([A-Za-z][\w-]*)[^>]*\sis:raw\b[^>]*>/g)) {
    if (match.index < from) continue;
    const start = match.index + match[0].length, end = rawEnd(template, start, match[1]!);
    if (end === -1) continue;
    text += template.slice(from, start);
    from = end;
  }
  return text + template.slice(from);
}
