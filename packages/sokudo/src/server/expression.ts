// ============================================================================
// FILE: src/server/expression.ts
// What an expression in a List row can do, so its bindings can share one effect.
// ============================================================================

import * as acorn from 'acorn';
import { walk } from 'estree-walker';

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
