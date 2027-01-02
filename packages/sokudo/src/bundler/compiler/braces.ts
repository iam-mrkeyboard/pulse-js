// ============================================================================
// FILE: src/bundler/compiler/braces.ts
// Finds the end of a {template expression}.
// ============================================================================

import * as acorn from 'acorn';
import { SourceError } from './errors';

const { name, num, string, regexp, parenR, bracketR, backQuote, prefix } = acorn.tokTypes;
/** What a value can end with. */
const VALUE_END = new Set([name, num, string, regexp, parenR, bracketR, backQuote, acorn.tokTypes._this]);

/** The `}` that closes the `{` at `at`, or why there is none. `code` is false when only comments are inside. */
function matchBrace(source: string, at: number): { end: number; code: boolean; problem?: string } {
  let depth = 0, tokens = 0, last: acorn.TokenType | undefined;
  try {
    // After "(" a brace starts an expression, so a "/" in it is read the right way.
    const reader = acorn.tokenizer('(' + source.slice(at), { ecmaVersion: 'latest', sourceType: 'module' });
    for (const token of reader) {
      const { label } = token.type;
      // `total! / 2` in TypeScript: what follows is a division, and not a regular expression.
      if (token.type === prefix && (token as any).value === '!' && last && VALUE_END.has(last)) (reader as any).exprAllowed = false;
      last = token.type;
      if (label === '{' || label === '${') depth++;
      else if (label === '}' && --depth === 0) return { end: at + token.end - 1, code: tokens > 2 };
      tokens++;
    }
    return { end: -1, code: true };
  } catch (error: any) {
    return { end: -1, code: true, problem: String(error.message).replace(/ \(\d+:\d+\)$/, '') };
  }
}

/**
 * The position after the `}` that closes the `{` at `at`, or -1. Braces in strings,
 * comments and regular expressions do not count.
 */
export const afterBraces = (source: string, at: number): number => matchBrace(source, at).end;

/** What to write instead of a block such as `{#if open}`, of Svelte. */
const BLOCKS: Record<string, string> = {
  if: 'Put the condition on the element: <p if={open}>, and <p else> after it', each: 'Write <List each={items} as="item"> around what is repeated',
  await: 'Keep what comes later in a let, and show it with if={…}',
};

/**
 * What to write in the place of code that is not JavaScript: of the first element in it, as in
 * `open && <b>Hi</b>`, or of something from another framework. The error of a JavaScript parser is
 * about regular expressions there, and does not help.
 */
export function elementIn(code: string): { at: number; message: string } | null {
  const [, mark, block] = /^\s*([#:@]|\/(?=[a-z]+\s*\}?\s*$|[a-z]+\s*\}))(if|else|each|await|then|catch|key|html|const|render|snippet|debug)\b/.exec(code) ?? [];
  if (block) return { at: 0, message: `Sokudo has no {${mark === '/' ? '#' : mark}${block}}. ${BLOCKS[block === 'else' ? 'if' : block] ?? 'Braces take JavaScript'}` };
  const double = /^\{([^{}:,]*)\}$/.exec(code.trim());
  if (double) return { at: 0, message: `one pair of braces is enough: {${double[1]!.trim()}}` };
  const tag = /^[^<]*(?:&&|\|\||\?|:|=>|^)[\s(]*<([A-Za-z][\w.-]*)/.exec(code)?.[1];
  return tag ? { at: code.indexOf('<'), message: `braces take JavaScript, and not elements. Write <${tag} if={…}> for a condition, and <List each={…}> for the items of a list` } : null;
}

/** The code in the braces at `at`. `code` is empty when there is only a comment. `offset` is added to positions. */
export function readExpression(source: string, at: number, offset: number, isValue: boolean): { code: string; at: number; end: number } {
  const match = matchBrace(source, at);
  if (match.end === -1) {
    // Up to the first "}", if there is one, the text says what was meant.
    const close = source.indexOf('}', at), line = source.indexOf('\n', at);
    const element = elementIn(source.slice(at + 1, at + 500));
    if (match.problem && close !== -1 && (line === -1 || close < line)) {
      throw new SourceError(`cannot compile template expression ${source.slice(at, close + 1)}: ${element?.message ?? match.problem}`, offset + at + (element ? element.at + 1 : 0));
    }
    const shown = source.slice(at, line === -1 ? undefined : line).trim();
    // In { <b>Hi</b> the brace is text. After an operator it is code.
    if (element && !/^\{[\s(]*</.test(source.slice(at))) throw new SourceError(`cannot compile template expression ${shown}: ${element.message}`, offset + at + element.at + 1);
    throw new SourceError(`this { is never closed: ${shown.length > 40 ? shown.slice(0, 40) + '…' : shown}. For the character itself, write {'{'}`, offset + at);
  }
  const inside = source.slice(at + 1, match.end - 1), code = match.code ? inside.trim() : '';
  if (!code && (isValue || !inside.trim())) throw new SourceError("{} has no expression in it. For the characters themselves, write {'{}'}", offset + at);
  return { code, at: offset + at + 1 + inside.length - inside.trimStart().length, end: match.end };
}
