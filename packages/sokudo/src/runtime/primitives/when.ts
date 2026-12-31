import { afterEffects, createEffect, createScope, isSettled, onCleanup, report } from '../core.js';

/** Of these, two with the same in them are the same. */
const DATA = [null, ...[Object, Array, Map, Set, Date].map((type) => type.prototype)];

/**
 * Everything in a value as one list, to compare with an earlier one: for each object what it is, how
 * much is in it, and its names and values. An object of a class, an element or a function is only
 * the same as itself. Where the same object is in two places, the list says so.
 */
function listOf(value: any, list: any[] = [], seen = new Map<any, number>()) {
  if (value === null || typeof value !== 'object') {
    list.push(value);
    return list;
  }
  const proto = Object.getPrototypeOf(value), isData = DATA.includes(proto);
  if (!isData && typeof Node === 'function' && value instanceof Node) list.push(value);
  // Objects can point at each other.
  else if (seen.has(value)) list.push(listOf, seen.get(value));
  else {
    seen.set(value, seen.size);
    const parts = value instanceof Map || value instanceof Set ? [...value] : value, isList = Array.isArray(parts), names = isList ? parts : Object.keys(parts);
    list.push(isData ? proto : value, value instanceof Date ? +value : names.length);
    for (let i = 0; i < names.length; i++) {
      if (!isList) list.push(names[i]);
      listOf(isList ? parts[i] : parts[names[i]], list, seen);
    }
  }
  return list;
}
/** A list says how much is in each object, so none is the beginning of another one. */
const isSame = (a: any[], b: any[]) => a.every((part, i) => Object.is(part, b[i]));

/** Those whose value is different, with their number. They wait until the page is written. */
const waiting = new Map<number, () => void>();
let made = 0;

/**
 * Runs `fn` each time what `watch` gives is really different, and not at the start. The page already
 * shows the change then. What `fn` reads is not followed, and what it changes in the value itself does
 * not run it again. Its second argument is stopped at the next change, or when the component goes.
 */
export function when<T>(watch: () => T, fn: (value: T, signal: AbortSignal) => unknown) {
  if ((globalThis as any).__SOKUDO_SSR__) return;
  const scope = createScope(), id = made++;
  /** What was in the value when `fn` ended, and what the page shows. */
  let old: any[] | undefined, shown: any[];
  const run = () => {
    const value = watch();
    // One before it changed this. It comes again when the page shows that.
    if (!isSettled() && !isSame(shown, listOf(value))) return;
    scope(() => {
      const stop = new AbortController();
      onCleanup(() => stop.abort());
      // An error is reported when the effects are done, as one in a handler is. Work that was stopped has not failed.
      (async () => fn(value, stop.signal))().catch((error) => { if (!stop.signal.aborted) report(error); });
    }, true);
    old = isSettled() ? shown : listOf(watch());
  };
  createEffect(() => {
    shown = listOf(watch());
    old ??= shown;
    if (isSame(old, shown)) return;
    waiting.set(id, run);
    return () => { waiting.delete(id); };
  });
  afterEffects(runWaiting);
}

/** In the order they were made. */
function runWaiting() {
  const ids = [...waiting.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const run = waiting.get(id);
    waiting.delete(id);
    try { run?.(); } catch (error) { report(error); }
  }
  return ids.length > 0;
}
