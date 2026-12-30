/** The imports in a module: what they ask for, and where they are. */
import * as acorn from 'acorn';
import { isType } from './file-imports';
import type { Edit } from './scope';

/** The name under which a bundle exports everything of its package. */
export const WHOLE = '_$whole';

/** An import in a module: where it is, and which names it asks for. */
export interface Import {
  name: string;
  at: { start: number; end: number };
  /** What it says after the name: `with { type: 'json' }`. */
  type?: { is: string; start: number; end: number };
  /** Whether it is an `import()`. */
  late: boolean;
  asks: string[];
  edit(url: string): Edit[];
  without(): Edit;
}

/** The imports in JavaScript, and how to change each. */
export function importsIn(code: string): Import[] {
  let ast: any;
  try {
    ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
  } catch {
    return []; // The browser says what is wrong with it.
  }
  const found: Import[] = [];
  const nameOf = (node: any) => (node.type === 'Literal' ? node.raw : node.name) as string;
  const visit = (node: any): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.source?.type === 'Literal' && typeof node.source.value === 'string') {
      const { source } = node, name = source.value, late = node.type === 'ImportExpression', at = { start: source.start, end: source.end };
      // `with { type: 'text' }`, and in import(): `{ with: { type: 'text' } }`.
      const said = late ? node.options?.properties?.[0]?.value?.properties : node.attributes;
      const is = said?.find(({ key }: any) => (key.name ?? key.value) === 'type')?.value.value;
      const type = isType(is) ? { is, start: source.end, end: late ? node.options.end : code.indexOf('}', said.at(-1).end) + 1 } : undefined;
      const without = () => ({ start: node.start, end: node.end, text: late ? 'Promise.resolve({})' : '' });
      const replace = (text: string) => ({ ...at, text });
      if (late) {
        found.push({ name, at, type, late, without, asks: [WHOLE], edit: (url) => [replace(JSON.stringify(url)), { start: node.end, end: node.end, text: `.then((m) => m.${WHOLE})` }] });
      } else if (node.type === 'ExportAllDeclaration') {
        found.push({ name, at, type, late, without, asks: [node.exported ? WHOLE : '*'], edit: (url) => [replace(JSON.stringify(url)), ...(node.exported ? [{ start: node.start, end: source.start, text: `export { ${WHOLE} as ${nameOf(node.exported)} } from ` }] : [])] });
      } else {
        const asks = node.specifiers.map((s: any) => (s.type === 'ImportNamespaceSpecifier' ? WHOLE : s.type === 'ImportDefaultSpecifier' ? 'default' : nameOf(s.imported ?? s.local)));
        const whole = node.specifiers.some((s: any) => s.type === 'ImportNamespaceSpecifier');
        const list = () => node.specifiers.map((s: any, i: number) => `${asks[i]} as ${s.local.name}`).join(', ');
        found.push({ name, at, type, late, without, asks, edit: (url) => [replace(JSON.stringify(url)), ...(whole ? [{ start: node.start, end: source.start, text: `import { ${list()} } from ` }] : [])] });
      }
    }
    for (const key in node) if (key !== 'type') visit(node[key]);
  };
  visit(ast.body);
  return found;
}

/** The file that a name means in a folder. */
export function resolve(name: string, folder: string): string | undefined {
  try {
    return Bun.resolveSync(name, folder);
  } catch {
    return undefined;
  }
}
