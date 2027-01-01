// ============================================================================
// FILE: src/server/props-read.ts
// Props that one component gives another one, which never reads them: nothing would happen, and
// nothing would say so.
// ============================================================================

import path from 'node:path';
import { isTypo } from './events';
import type { Reference } from './scope';

/** The props that `references` read. Null when it can be any: `props` is passed on, or taken apart with a `...rest`. */
export function propsIn(references: Reference[]): Set<string> | null {
  const names = new Set<string>(), add = (key: any) => names.add(key.name ?? String(key.value));
  for (const { name, node, parent } of references) {
    if (name !== 'props') continue;
    if (parent?.type === 'MemberExpression' && parent.object === node && (!parent.computed || parent.property.type === 'Literal')) add(parent.property);
    else if (parent?.type === 'BinaryExpression' && parent.operator === 'in' && parent.left.type === 'Literal') add(parent.left);
    else if (parent?.type === 'VariableDeclarator' && parent.id.type === 'ObjectPattern' && parent.id.properties.every((p: any) => p.type === 'Property' && !p.computed)) parent.id.properties.forEach(({ key }: any) => add(key));
    else return null;
  }
  return names;
}

/** A prop that a component gives to another one. `warn` names its place. */
export interface Given {
  tag: string;
  prop: string;
  /** The file of the component that gets it. */
  to: string;
  warn(message: string): void;
}

/** A file can be compiled before the components in it, so what it gives them waits here. */
export class PropsRead {
  private readonly reads = new Map<string, Set<string> | null>();
  private given: Given[] = [];

  add(file: string, reads: Set<string> | null, given: Given[]) {
    this.reads.set(file, reads);
    this.given.push(...given);
  }

  /** Say which props nobody reads, of the components that are known by now. */
  check() {
    this.given = this.given.filter(({ tag, prop, to, warn }) => {
      const reads = this.reads.get(to);
      if (reads === undefined) return true;
      if (!reads || reads.has(prop)) return false;
      const near = [...reads].find((name) => name.toLowerCase() === prop.toLowerCase() || isTypo(prop, name));
      const advice = near ? `Did you mean ${near}?` : /^(class|style|id|on[A-Z]\w*)$/.test(prop) ? `Put it on an element there: ${prop}={props.${prop}}` : '';
      warn(`${prop} on <${tag}> does nothing, because ${path.basename(to)} does not read it${advice && `. ${advice}`}`);
      return false;
    });
  }
}
