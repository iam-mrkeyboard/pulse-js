// ============================================================================
// FILE: src/bundler/compiler/braces.ts
// Finds the end of a {template expression}.
// ============================================================================

import * as acorn from 'acorn';
import { SourceError } from './errors';

/** The `}` that closes the `{` at `at`, or why there is none. `code` is false when only comments are inside. */
function matchBrace(source: string, at: number): { end: number; code: boolean; problem?: string } {
  let depth = 0, tokens = 0;
  try {
    // After "(" a brace starts an expression, so a "/" in it is read the right way.
    for (const token of acorn.tokenizer('(' + source.slice(at), { ecmaVersion: 'latest', sourceType: 'module' })) {
      const { label } = token.type;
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

/** The code in the braces at `at`. `code` is empty when there is only a comment. `offset` is added to positions. */
export function readExpression(source: string, at: number, offset: number, isValue: boolean): { code: string; at: number; end: number } {
  const match = matchBrace(source, at);
  if (match.end === -1) {
    // Up to the first "}", if there is one, the text says what was meant.
    const close = source.indexOf('}', at), line = source.indexOf('\n', at);
    if (match.problem && close !== -1 && (line === -1 || close < line)) {
      throw new SourceError(`cannot compile template expression ${source.slice(at, close + 1)}: ${match.problem}`, offset + at);
    }
    const shown = source.slice(at, line === -1 ? undefined : line).trim();
    throw new SourceError(`this { is never closed: ${shown.length > 40 ? shown.slice(0, 40) + '…' : shown}. For the character itself, write {'{'}`, offset + at);
  }
  const inside = source.slice(at + 1, match.end - 1), code = match.code ? inside.trim() : '';
  if (!code && (isValue || !inside.trim())) throw new SourceError("{} has no expression in it. For the characters themselves, write {'{}'}", offset + at);
  return { code, at: offset + at + 1 + inside.length - inside.trimStart().length, end: match.end };
}
