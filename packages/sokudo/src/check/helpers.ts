/** Types that the TypeScript of a component uses (`component.ts`). Each file has its own, so nothing has to be installed or found. */

export const HELPERS = `declare const _$any: any;
type _$Element<T> = T extends keyof HTMLElementTagNameMap ? HTMLElementTagNameMap[T] : T extends keyof SVGElementTagNameMap ? SVGElementTagNameMap[T] : HTMLElement;
type _$Event<K, T> = (K extends keyof HTMLVideoElementEventMap ? HTMLVideoElementEventMap[K] : CustomEvent)
  & { readonly currentTarget: _$Element<T> } & (T extends 'input' | 'textarea' | 'select' ? { readonly target: _$Element<T> } : unknown);
type _$Handler<K, T> = (this: void, event: _$Event<K, T>) => unknown;
declare function _$on<K extends string, T extends string>(event: K, tag: T, handler: _$Handler<K, T> | false | null | undefined): void;
declare function _$run<K extends string, T extends string>(event: K, tag: T, handler: (this: _$Element<T>, event: _$Event<K, T>) => _$Handler<K, T> | {} | null | undefined | void): void;
type _$Item<L> = 0 extends 1 & L ? any : L extends Iterable<infer T> ? T : L extends () => infer T ? _$Item<T> : never;
type _$List = Iterable<any> | null | undefined;
declare function _$each<L extends _$List | (() => _$List)>(list: L): Iterable<[_$Item<L>, number]>;
declare const _$field: { string: string; number: number; boolean: boolean; any: any };
`;

/** What a script can use without an import. */
export const RUNTIME_TYPES: Record<string, string> = {
  when: '<T extends string | number | bigint | boolean | symbol | object | null | undefined | []>(value: T, run: (now: T, signal: AbortSignal) => unknown): void',
  always: '(run: () => unknown): void',
  createEffect: '(run: () => unknown): void',
  onCleanup: '(run: () => unknown): void',
  batch: '(run: () => unknown): void',
  untrack: '<T>(read: () => T): T',
  createSignal: '<T>(value: T): [() => T, (next: T | ((before: T) => T)) => void]',
  createMemo: '<T>(read: () => T): () => T',
  createSelector: '<T, U = T>(value: () => T, same?: (key: U, value: T) => boolean): (key: U) => boolean',
  createRoot: '<T>(run: (dispose: () => void) => T): T',
};
