import { afterEffects, createMemo, createScope, look, onCleanup, report, startSeeing, untrack, within, workFor, type See } from '../core.js';

/** Of these, two with the same in them are the same. */
const DATA = [null, ...[Object, Array, Map, Set, Date].map((type) => type.prototype)];
const isData = (value: any) => value != null && DATA.includes(Object.getPrototypeOf(value));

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
  const isPlain = isData(value);
  if (!isPlain && value.nodeType) list.push(value);
  // Objects can point at each other.
  else if (seen.has(value)) list.push(listOf, seen.get(value));
  else {
    seen.set(value, seen.size);
    const parts = value instanceof Map || value instanceof Set ? [...value] : value, isList = Array.isArray(parts), names = isList ? parts : Object.keys(parts);
    list.push(isPlain ? Object.getPrototypeOf(value) : value, value instanceof Date ? +value : names.length);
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
const waiting: Record<number, () => void> = {};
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
    look?.();
    // One before it changed this. It comes again when the page shows that.
    if (!isSame(shown, now())) return;
    scope(() => {
      const stop = new AbortController();
      onCleanup(() => stop.abort());
      // An error is reported when the effects are done, as one in a handler is. Work that was stopped has not failed.
      (async () => workFor(node, () => fn(value, stop.signal)))().catch((error) => { if (!stop.signal.aborted) report(error); });
    }, true);
    look?.();
    old = now();
  };
  const now = createMemo(() => listOf(watch()));
  const node = startSeeing(() => {
    shown = now();
    old ??= shown;
    if (isSame(old, shown)) return;
    waiting[id] = run;
    return () => { delete waiting[id]; };
  }, () => {
    // Its own work changed this, so it is not new. An error is reported when the effect runs.
    if (!waiting[id]) try { old = shown = now(); } catch {}
  });
  afterEffects(runWaiting);
}

/** In the order they were made. */
function runWaiting() {
  let hasRun: true | undefined;
  // Numbers come in their order, and one that another one stopped does not come.
  for (const id in waiting) {
    const run = waiting[id]!;
    delete waiting[id];
    hasRun = true;
    try { run(); } catch (error) { report(error); }
  }
  return hasRun;
}

/**
 * @internal `createEffect` in a component with plain state. It runs again when something that it has
 * read is really different, and not for what it changed itself while it ran.
 */
export function createWritten(fn: () => void | (() => void)) {
  /** What it has read in this run: with which function, and from which objects. */
  let seen: Map<any, Map<any, () => void>>;
  const see: See = (get, from) => {
    if (!get) return seen.forEach((all) => all.forEach((follow) => follow()));
    const all = seen.get(get) || new Map<any, () => void>();
    if (!all.has(from)) {
      let old: any[] | undefined, changes = 0;
      const compare = () => {
        let value: any = see;
        // There can be nothing at the end of that path now. What is in a const can change too.
        try { value = within(get(from)); } catch {}
        // `cart.save()` with a const: what the methods of a class use is not known, so only another cart counts.
        const list = from === get && !isData(value) ? [value] : listOf(value);
        if (old && !isSame(old, list)) changes++;
        old = list;
        return changes;
      };
      const count = createMemo(compare);
      // From now on the effect reads a number, which goes up when there is something else in it.
      seen.set(get, all.set(from, () => {
        old = undefined;
        count();
        old || untrack(compare);
      }));
    }
    return untrack(() => get(from));
  };
  startSeeing(() => {
    seen = new Map();
    try { return fn(); } finally {
      // It follows what it has read from here on, so not what it changed itself.
      look?.();
      see();
    }
  }, see);
}
