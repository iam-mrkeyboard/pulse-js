// ============================================================================
// FILE: src/server/props-read.ts
// What one component gives another one that never uses it: a prop that it does not read, or content for a
// slot that it does not have. Nothing would happen, and nothing would say so.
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

/** What a component uses. `props` is null when it can be any, and '' in `slots` is the one without a name. */
export interface Uses {
  props: Set<string> | null;
  slots: Set<string>;
}

/** A prop that a component gives to another one, or content for a slot of it. `warn` names its place. */
export interface Given {
  tag: string;
  prop?: string;
  slot?: string;
  /** The file of the component that gets it. */
  to: string;
  warn(message: string): void;
}

const closest = (name: string, all: Iterable<string>) => [...all].find((other) => other && (other.toLowerCase() === name.toLowerCase() || isTypo(name, other)));

/** A file can be compiled before the components in it, so what it gives them waits here. */
export class PropsRead {
  private readonly uses = new Map<string, Uses>();
  private given: Given[] = [];

  add(file: string, uses: Uses, given: Given[]) {
    this.uses.set(file, uses);
    this.given.push(...given);
  }

  /** Say what nobody uses, of the components that are known by now. */
  check() {
    this.given = this.given.filter((given) => {
      const uses = this.uses.get(given.to);
      if (uses) this.checkOne(given, uses);
      return !uses;
    });
  }

  private checkOne({ tag, prop, slot, to, warn }: Given, { props, slots }: Uses) {
    const file = path.basename(to);
    if (slot === undefined) {
      if (!props || props.has(prop!)) return;
      const near = closest(prop!, props);
      const advice = near ? `Did you mean ${near}?` : /^(class|style|id|on[A-Z]\w*)$/.test(prop!) ? `Put it on an element there: ${prop}={props.${prop}}` : '';
      warn(`${prop} on <${tag}> does nothing, because ${file} does not read it${advice && `. ${advice}`}`);
    } else if (!slots.has(slot)) {
      const near = slot && closest(slot, slots);
      warn(slot ? `slot="${slot}" is not shown, because ${file} has no <slot name="${slot}" />${near ? `. Did you mean ${near}?` : ''}` : `what is between <${tag}> and </${tag}> is not shown, because ${file} has no <slot />`);
    }
  }
}
