// ============================================================================
// FILE: src/server/expression.ts
// What an expression in a List row can do, so its bindings can share one effect.
// ============================================================================

import * as acorn from 'acorn';
import { walk } from 'estree-walker';
import { bare } from './changes';
import { isFunction } from './scope';

/** Methods of strings, numbers and arrays that are quick to repeat. */
const QUICK = new Set(('at charAt concat endsWith includes indexOf join lastIndexOf padEnd padStart slice startsWith '
  + 'substring toFixed toLowerCase toString toUpperCase trim trimEnd trimStart').split(' '));

const SIMPLE = new Set(['ParenthesizedExpression', 'Identifier', 'Literal', 'TemplateLiteral', 'TemplateElement', 'MemberExpression',
  'ChainExpression', 'ConditionalExpression', 'LogicalExpression', 'BinaryExpression', 'UnaryExpression', 'CallExpression']);

export interface ExpressionInfo {
  /**
   * Cheap to evaluate again: no calls except reads of signals and quick methods. Other
   * calls can be slow, so they must not run because a neighbor changed.
   */
  shareable: boolean;
  /** Can throw for an ordinary item, such as `row.user.name` without a user. */
  throws: boolean;
}

/** `reads` are functions known to only read state: signals, memos and selectors. */
export function inspectExpression(code: string, rowVars: string[], reads: Set<string>): ExpressionInfo {
  const info: ExpressionInfo = { shareable: true, throws: false };
  let ast: any;
  try {
    ast = acorn.parseExpressionAt(code, 0, { ecmaVersion: 'latest', sourceType: 'module', preserveParens: true });
  } catch {
    return { shareable: false, throws: true };
  }
  walk(ast, {
    enter(node: any) {
      if (!SIMPLE.has(node.type)) {
        info.shareable = false;
        this.skip();
      } else if (node.type === 'MemberExpression') {
        // `row.x` fails only when the item itself is missing. That is reported for the whole row.
        const isRowField = node.object.type === 'Identifier' && rowVars.includes(node.object.name);
        if (!isRowField && !node.optional) info.throws = true;
      } else if (node.type === 'CallExpression') {
        const { callee } = node;
        const isRead = callee.type === 'Identifier' && reads.has(callee.name);
        const isQuick = callee.type === 'MemberExpression' && !callee.computed && QUICK.has(callee.property.name);
        if (!isRead && !isQuick) info.shareable = false;
      }
    },
  });
  return info;
}

/** The function that `code` is, if it is one and does not only have one in it. */
export function functionIn(code: string): any {
  if (!/=>|\bfunction\b/.test(code)) return null;
  const node = bare(acorn.parseExpressionAt(code, 0, { ecmaVersion: 'latest', sourceType: 'module', preserveParens: true }));
  return isFunction(node) ? node : null;
}

const TEXT_METHODS = new Set('concat join padEnd padStart repeat replace replaceAll slice substring toFixed toLowerCase toString toUpperCase trim trimEnd trimStart'.split(' '));

/** Whether an expression surely gives text, or something that counts as none, and so no object. */
export function givesText(code: string): boolean {
  const isText = (node: any): boolean => {
    switch (node.type) {
      case 'ParenthesizedExpression': return isText(node.expression);
      case 'Literal': return !node.regex;
      case 'TemplateLiteral': case 'UnaryExpression': case 'BinaryExpression': return true;
      case 'Identifier': return node.name === 'undefined';
      case 'ConditionalExpression': return isText(node.consequent) && isText(node.alternate);
      // Of `a && b`, a is only given when it is false, 0 or empty.
      case 'LogicalExpression': return isText(node.right) && (node.operator === '&&' || isText(node.left));
      // An array has slice and concat too.
      case 'CallExpression': return node.callee.type === 'MemberExpression' && !node.callee.computed && TEXT_METHODS.has(node.callee.property.name)
        && (!/^(slice|concat)$/.test(node.callee.property.name) || isText(node.callee.object));
      default: return false;
    }
  };
  try {
    return isText(acorn.parseExpressionAt(code, 0, { ecmaVersion: 'latest', sourceType: 'module', preserveParens: true }));
  } catch {
    return false;
  }
}

const CONSTANT = new Set(['ParenthesizedExpression', 'Literal', 'TemplateLiteral', 'TemplateElement', 'ConditionalExpression',
  'LogicalExpression', 'BinaryExpression', 'UnaryExpression', 'ArrayExpression']);

/** What `{1 + 1}` or `{'\u00a0'}` shows, as markup. Null when the page has to work it out. */
export function constantText(code: string): string | null {
  let constant = true;
  try {
    const ast: any = acorn.parseExpressionAt(code, 0, { ecmaVersion: 'latest', sourceType: 'module', preserveParens: true });
    if (/\S/.test(code.slice(ast.end))) return null;
    walk(ast, { enter(node: any) { if (!CONSTANT.has(node.type) || node.regex) constant = false; } });
    if (!constant) return null;
    // Only literals and operators, so this cannot reach anything.
    const value = new Function(`return (${code}\n)`)();
    const text = value == null || value === false ? '' : String(value);
    // The HTML parser changes these.
    if (/^\n|[\r\0]/.test(text)) return null;
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  } catch {
    return null;
  }
}
