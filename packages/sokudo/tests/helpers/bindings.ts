import type { Binding, Bindings } from '../../src/server/scope';

/** The names of a script by kind, for tests of the template alone. */
export function bindings(names: Partial<Record<'signal' | 'memo' | 'function' | 'value', string[]>>): Bindings {
  return new Map(Object.entries(names).flatMap(([kind, list]) => list.map((name): [string, Binding] => [
    name, kind === 'signal' ? { kind, setter: `set${name[0].toUpperCase()}${name.slice(1)}`, named: true } : { kind } as Binding,
  ])));
}
