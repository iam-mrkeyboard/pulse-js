// ============================================================================
// FILE: src/runtime/core.ts
// Reactive core: signals, memos, effects and the owners that dispose them.
//
// A write marks everything downstream as possibly stale, then runs the affected
// effects. An effect first brings the memos it reads up to date, so it runs at most
// once per write and never sees a half-updated state. Memos compute when read.
//
// Subscriptions are doubly linked lists. A rerun that reads the same sources in the
// same order reuses its links and allocates nothing.
// ============================================================================

export type Accessor<T> = () => T;
/**
 * Sets a signal. A function is called with the current value and gives the new one:
 * `setCount(n => n + 1)`. To store a function, return it: `setHandler(() => handler)`.
 */
export type Setter<T> = (newValue: T | ((prev: T) => T)) => void;
export type Signal<T> = [Accessor<T>, Setter<T>];

const enum State {
  /** A memo whose last computation threw; `value` holds the error. */
  Failed = -2,
  Running = -1,
  Clean = 0,
  /** A memo it reads may have changed. */
  Check = 1,
  Dirty = 2,
  Disposed = 3,
  /** A branch of a Show that is not on the page. What is in it waits. */
  Hidden = 4,
}

const enum Kind {
  Memo = 0,
  /** One that writes the page, or that calls `createEffect` in a component without plain state. */
  Effect = 1,
  Selector = 2,
  Row = 3,
  /** `createEffect` in a component with plain state. Its `value` is a `See`. */
  Written = 5,
}

/** One subscription: `reader` read `source`. */
interface Link {
  source: Source;
  reader: Computation;
  /** The run of `reader` that last used this link. */
  run: number;
  nextSource: Link | null;
  prevReader: Link | null;
  nextReader: Link | null;
}

/** Anything that can be read: a signal, a memo, or one key of a selector. */
interface Source {
  readers: Link | null;
  lastReader: Link | null;
  /** Called when the last reader leaves. */
  unused?: () => void;
}

/** Disposes what was created while it was current: a root, a scope, an effect or a memo. */
export interface Owner {
  state: State;
  owner: Owner | null;
  children: Owner | null;
  sibling: Owner | null;
  cleanups: (() => void)[] | null;
  sources: Link | null;
  lastSource: Link | null;
}

interface Computation extends Owner, Source {
  fn: ((item?: any, index?: number) => any) | null;
  kind: Kind;
  value: any;
  /** It starts work that can change something later. Few do, so the others do not have this. */
  isStarter?: boolean;
}

/**
 * One row of a List. It owns what the row creates, its `fn` writes the row's bindings,
 * and nested parts read it to run again when the row gets another item or index.
 */
export interface Row extends Computation {
  item: any;
  index: number;
  key: any;
  /** Its element, or the comment that opens its range, which then ends at `end`. */
  node: Node;
  end: Node | null;
  /** For event handlers: those of the component, and the rows around this one. */
  handlers: object | null;
  outer: { item: any }[] | null;
}

/** The computation that reads subscribe to. */
let reader: Computation | null = null;
/** What new effects, memos and cleanups belong to. */
let owner: Owner | null = null;
/** Identifies the current run, so a source read twice is linked once. */
let run = 0;
let runs = 0;
/** Above zero, effects wait: inside batch(), a computation or a flush. */
let depth = 0;
let queue: Computation[] = [];
const enum Rounds {
  /** More is an endless loop. */
  Max = 100,
}
/** Runs what waits until the page is written, and says whether there was something. */
let after: (() => unknown) | undefined;
/** @internal */
export const afterEffects = (fn: () => unknown) => { after = fn; };

// ----------------------------------------------------------------------------
// Graph
// ----------------------------------------------------------------------------

function track(source: Source) {
  const node = reader!;
  const last = node.lastSource;
  if (last && last.source === source) return;
  const next = last ? last.nextSource : node.sources;
  if (next && next.source === source) {
    next.run = run;
    node.lastSource = next;
    return;
  }
  const tail = source.lastReader;
  if (tail && tail.reader === node && tail.run === run) return;
  const link: Link = { source, reader: node, run, nextSource: next, prevReader: tail, nextReader: null };
  if (last) last.nextSource = link;
  else node.sources = link;
  node.lastSource = link;
  if (tail) tail.nextReader = link;
  else source.readers = link;
  source.lastReader = link;
}

/** Unsubscribe `first` and every source after it. Only called with a link: see `execute`. */
function unlink(first: Link) {
  for (let link: Link | null = first; link; link = link.nextSource) {
    const { source, prevReader, nextReader } = link;
    if (nextReader) nextReader.prevReader = prevReader;
    else source.lastReader = prevReader;
    if (prevReader) prevReader.nextReader = nextReader;
    else if (!(source.readers = nextReader) && source.unused) source.unused();
  }
}

/** While a computation runs, only what it has read in this run counts. */
function readInThisRun(link: Link) {
  const last = link.reader.lastSource;
  let l = last && link.reader.sources;
  while (l && l !== link) l = l === last ? null : l.nextSource;
  return l;
}

function mark(link: Link, state: State.Check | State.Dirty) {
  const node = link.reader, was = node.state;
  if (was >= state || (was === State.Running && !readInThisRun(link))) return;
  // A failed memo has no value to keep, so it always computes again.
  node.state = was === State.Failed ? State.Dirty : state;
  if (was > State.Clean) return; // Already queued, and its readers already marked.
  // A selector decides which effects are affected, so it goes first.
  if (node.kind === Kind.Memo) for (let l = node.readers; l; l = l.nextReader) mark(l, State.Check);
  else if (node.kind === Kind.Selector) queue.unshift(node);
  else queue.push(node);
}

function notify(source: Source) {
  for (let l = source.readers; l; l = l.nextReader) mark(l, State.Dirty);
}

// ----------------------------------------------------------------------------
// Running and disposing
// ----------------------------------------------------------------------------

/** Run `fn` with new effects owned by `node`, without subscribing anything. */
function runOwned<T>(node: Owner | null, fn: () => T): T {
  const prevOwner = owner, prevReader = reader;
  owner = node;
  reader = null;
  try {
    return fn();
  } finally {
    owner = prevOwner;
    reader = prevReader;
    // Disposed from inside: drop what it created afterwards.
    if (node?.state === State.Disposed) dispose(node);
  }
}

/** Dispose what `node` created, newest first, then run its cleanups. */
function reset(node: Owner) {
  for (let child = node.children; child; child = child.sibling) dispose(child);
  node.children = null;
  const cleanups = node.cleanups;
  if (cleanups) {
    node.cleanups = null;
    for (const fn of cleanups) {
      try { runOwned(null, fn); } catch (error) { report(error); }
    }
  }
}

function dispose(node: Owner) {
  if (node.state === State.Failed) (node as Computation).value = undefined;
  node.state = State.Disposed;
  if (node.children || node.cleanups) reset(node);
  if (node.sources) {
    unlink(node.sources);
    node.sources = node.lastSource = null;
  }
}

function execute(node: Computation) {
  if (node.children || node.cleanups) reset(node);
  const prevOwner = owner, prevReader = reader, prevRun = run;
  owner = reader = node;
  run = ++runs;
  node.lastSource = null;
  node.state = State.Running;
  depth++;
  try {
    const result = node.fn!();
    if (node.kind & Kind.Effect && typeof result === 'function') onCleanup(result);
    return result;
  } finally {
    depth--;
    owner = prevOwner;
    reader = prevReader;
    run = prevRun;
    settle(node);
  }
}

/** After a run: keep only the sources it read. */
function settle(node: Computation) {
  if (node.state === State.Disposed) {
    dispose(node);
    return;
  }
  const last = node.lastSource, unread = last ? last.nextSource : node.sources;
  // Usually there are none. Calling `unlink` anyway made V8 compile it for that case alone, and
  // drop the compiled code when a list was cleared (#125).
  if (unread) {
    unlink(unread);
    if (last) last.nextSource = null;
    else node.sources = null;
  }
  if (node.state === State.Running) node.state = State.Clean;
}

/** Bring `node` up to date. Effects throw; a memo keeps its error for its readers. */
function refresh(node: Computation) {
  // First, because a `const` that is marked while it runs would stay marked, and never tell its readers again.
  look?.();
  if (node.state === State.Check) {
    for (let l = node.sources; l && node.state === State.Check; l = l.nextSource) {
      if ((l.source as Computation).fn) refresh(l.source as Computation);
    }
    if (node.state === State.Check) node.state = State.Clean;
  }
  if (node.state !== State.Dirty) return;
  if (node.kind !== Kind.Memo) {
    // For a row, its `runRow`.
    (node.kind === Kind.Row ? node.value : execute)(node);
    return;
  }
  let value: any, failed = false;
  try { value = execute(node); } catch (error) { value = error; failed = true; }
  // Cast: execute() changed the state.
  if ((node.state as State) === State.Disposed) return;
  if (failed || value !== node.value) {
    node.value = value;
    for (let l = node.readers; l; l = l.nextReader) if (l.reader.state === State.Check) l.reader.state = State.Dirty;
  }
  if (failed) node.state = State.Failed;
}

/**
 * Owners first: rerunning one may dispose or hide `node`. An owner that throws must not hold
 * back `node`. Returns the hidden branch that `node` is in, and then it did not run.
 */
function refreshFrom(node: Owner): Owner | null | undefined {
  const hidden = node.owner && refreshFrom(node.owner);
  if (hidden || node.state === State.Hidden) return hidden || node;
  if (node.state > State.Clean && (node as Computation).fn) {
    try { refresh(node as Computation); } catch (error) { report(error); }
  }
}

/** @internal Run the waiting effects, unless something up the stack will. */
export function flush() {
  if (depth || !queue.length) return;
  depth++;
  try {
    // Effects that are caused by other effects run in another round.
    for (let round = 0; queue.length || after?.(); round++) {
      const nodes = queue;
      queue = [];
      if (round > Rounds.Max) {
        for (const node of nodes) if (node.state !== State.Disposed) node.state = State.Clean;
        // It waited here too. Without this, no later change inside an object would show.
        look = undefined;
        report(new Error('Endless loop: effects keep triggering each other'));
        return;
      }
      // One that is gone would only run its owners again, and those are here themselves.
      for (const node of nodes) if (node.state !== State.Disposed) {
        (refreshFrom(node) as Branch | null)?.waiting.push(node);
      }
    }
  } finally {
    depth--;
  }
}

/** @internal An error that must not stop the rest of the page. */
export const logError = (where: string, error: unknown) => console.error(`[Sokudo] Error in ${where}:`, error);

/** @internal Errors in effects must not reach the code that wrote the signal, or stop other effects. Those in handlers must not stop other handlers. */
export function report(error: unknown) {
  // In a browser this is an ordinary uncaught error, so monitoring sees it. On a server it would end the process.
  if (typeof process === 'undefined' && typeof reportError === 'function') reportError(error);
  // Without a development build it is not known here whether this was an effect or a handler.
  else logError(process.env.NODE_ENV === 'production' ? 'your code' : 'an effect', error);
}

/** Dispose `node` together with the current owner. */
function adopt(node: Owner) {
  if (owner) {
    node.sibling = owner.children;
    owner.children = node;
  }
}

function createOwner(): Owner {
  return { state: State.Clean, owner, children: null, sibling: null, cleanups: null, sources: null, lastSource: null };
}

function createComputation(fn: () => any, kind: Kind): Computation {
  return {
    state: State.Dirty, owner, children: null, sibling: null, cleanups: null, sources: null, lastSource: null,
    readers: null, lastReader: null, fn, kind, value: undefined,
  };
}

/** First run of an effect or selector. An error reaches the code that created it. */
function start(node: Computation) {
  try {
    refresh(node);
    // One that read and created nothing never runs again: nothing to dispose later.
    if (node.sources || node.children || node.cleanups) adopt(node);
  } catch (error) {
    dispose(node);
    throw error;
  } finally {
    flush();
  }
}

// ----------------------------------------------------------------------------
// Public API
// ----------------------------------------------------------------------------

export function createSignal<T>(initialValue: T): Signal<T> {
  let value = initialValue;
  const node: Source = { readers: null, lastReader: null };
  return [
    () => {
      if (reader) track(node);
      return value;
    },
    (newValue) => {
      const next = typeof newValue === 'function' ? (newValue as (prev: T) => T)(value) : newValue;
      if (value !== next) {
        value = next;
        if (node.readers) {
          notify(node);
          flush();
        }
      }
    },
  ];
}

/** Changes to plain state wait for the end of the event. After other code, for a microtask. */
const soon = () => { if (queue.length) queueMicrotask(flush); };

/**
 * @internal A plain `let` that is state. One event is one change: the page follows when the handler
 * ends, or right after other code. The setter gives the new value, as an assignment does. With
 * `update` it gets a function of the old value, which is then not followed: `count++`.
 */
export function createState<T>(value: T): [Accessor<T>, (next: any, update?: 1) => T] {
  const node: Source = { readers: null, lastReader: null };
  return [
    () => {
      if (reader) track(node);
      return value;
    },
    (next, update) => {
      if (update) next = next(value);
      if (value !== next) {
        value = next;
        const isFirst = !queue.length, writer = reader || {} as Owner, { state } = writer;
        notify(node);
        writer.state = state; // What changes it does not run again for that.
        if (isFirst) soon();
      }
      return value;
    },
  ];
}

// ----------------------------------------------------------------------------
// Changes inside objects
// ----------------------------------------------------------------------------
// `todos.push(todo)` leaves the same array in `todos`. So whatever reads an object also follows
// `inside`, and the compiler writes `touch` after code that can have changed one. It does not have
// to know which object: a look too many costs time, and one too few would show old data.

const inside: Source = { readers: null, lastReader: null };
/** @internal How often something may have changed inside an object. A List then looks at every row. */
export let changes = 0;
/** @internal Marks everything that reads objects. Set between a change and that moment, so ten changes cost one look. */
export let look: (() => void) | undefined;
/**
 * What started the work that made these changes. It does not run again for that:
 * `createEffect(async () => { await save(form); form.isSaved = true; })`.
 */
let startedBy: Computation | null | undefined;
/** Listens to errors, from the first read of an object. Only pages with code that changes one need that. */
let listen: (() => void) | undefined;
/**
 * Reads `get(from)` for an effect that somebody wrote, which has this as its `value`. The effect runs
 * again when that is really different. For a `const`, `from` is `get` too, and only another one counts:
 * what is used in it is read by itself. Without `get`, what is there now is not new for the effect.
 */
export type See = (get?: (from?: any) => any, from?: any) => any;
/** The effect or `const` that runs now. Only a row can also be the owner of something that is being set up: its state says which it is. */
const running = () => {
  const node = owner as Computation | null;
  return node && (node.kind < Kind.Row || node.state === State.Running) ? node : null;
};
/** What the code that runs now works for, after an `await` or in `.then(…)`. */
let worksFor: Computation | null = null;
/** @internal At the start of a function that changes something later: what started it. */
export const starter = () => {
  const node = running();
  if (node) node.isStarter = true;
  return node || worksFor;
};
/** @internal Runs a function of the component as part of work that `by` started. */
export function workFor<A extends any[], T>(by: Computation | null, fn: (...args: A) => T, ...args: A): T {
  const before = worksFor;
  worksFor = by;
  try { return fn(...args); } finally { worksFor = before; }
}

/** How something is read that can change inside. */
const enum Read {
  /** Other code can replace it, so a number counts too: `import { count }`. */
  Any = 1,
  /**
   * Code out of sight is called on it: `ids.next()`. A `const` does not follow that, or it would get
   * another id after every change. Functions of the component that run meanwhile can still read objects.
   */
  Call = 2,
}

/** @internal Reads something that can change inside. */
export function within<T>(value: T, how = 0): T {
  if (reader && (how & Read.Any || (value !== null && (typeof value === 'object' || typeof value === 'function')))) {
    if (reader.kind === Kind.Written) return how & Read.Call ? value : reader.value(within, value);
    if (how & Read.Call && reader.kind === Kind.Memo) return value;
    track(inside);
    listen?.();
  }
  return value;
}

/** @internal `get(from)`. An effect that somebody wrote looks at that, and not at all of the object it is in. */
export const see = <T>(get: (from?: any) => T, from?: any): T => (reader?.kind === Kind.Written ? reader.value(get, from) : get(from));

/** @internal For every file with code that changes objects. When that fails halfway, it can have changed something too. */
export function followErrors() {
  listen = () => {
    listen = undefined;
    // A second time does nothing, because it is the same function.
    if (!(globalThis as any).__SOKUDO_SSR__) for (const type of ['error', 'unhandledrejection']) globalThis.addEventListener?.(type, afterError);
  };
  // This file came later than what reads.
  if (inside.readers) listen();
}
const afterError = () => { if (!depth) touch(); };

/** Objects that the code of a component changed itself. */
const edited = new WeakSet<object>();

/**
 * @internal Something may have changed inside an object, and if `object` is given, in that one. Gives
 * `value`, so it can go around the code that did it.
 */
export function touch(value?: any, object?: any, by?: Computation | null): any {
  const node = running();
  // Other code goes on after `cart.load()`, so the page looks again when that has ended. This gives a
  // new promise, because an error must reach whoever waits for it, and only them. Some libraries put
  // functions of their own on a promise: `ky.get(url).json()`. Those stay.
  if (value instanceof Promise && !Object.keys(value).length) {
    const from = by || starter();
    value = value.finally(() => workFor(from, touch));
  }
  // What a template or a const does while it is worked out is part of what it gives.
  if (node && node.kind !== Kind.Written) return value;
  if (Object(object) === object) edited.add(object);
  if (!inside.readers) return value;
  changes++;
  // What an effect does while it runs is in what it has seen, at its end.
  by = node ? null : by || worksFor;
  // One look is for the changes of one. An effect can read what the other one changed.
  if (by !== startedBy) look?.();
  startedBy = by;
  if (!look) {
    look = markAll;
    // Whatever runs first looks. This does nothing else, for when nothing else waits.
    queue.push({ state: State.Check, fn: touch } as any);
    soon();
  }
  return value;
}

function markAll() {
  const by = startedBy, isWritten = by?.kind === Kind.Written;
  look = undefined;
  // `{load()}` does not load again because that has ended. Neither does `{track()}`: two would start each other forever.
  for (let l = inside.readers; l; l = l.nextReader) if (!(by && !isWritten && l.reader.isStarter) && !stays(l.reader)) mark(l, State.Dirty);
  // For what it reads, all of this is not new. The consts in that are marked now.
  if (isWritten) {
    depth++;
    untrack(by!.value);
    depth--;
  }
}

/** @internal An effect that reads with `see`. */
export function startSeeing(fn: () => void | (() => void), see: See) {
  const node = createComputation(fn, Kind.Written);
  node.value = see;
  start(node);
  return node;
}

/** How a `const` was made, when that says whether it is made again for a change inside something. */
const enum Made {
  /** By code out of sight, from what can change: `createEditor(user)`. An editor stays, and data is made again. */
  Elsewhere = 1,
  /** It is a new object: `{ name: user.name }`. When the component changes that, it stays, or the change would be lost. */
  Object = 2,
  /** The same for what is in it: `todos.map((todo) => ({ ...todo, open: false }))`. */
  Items = 4,
}
type Maker = (() => any) & { made?: Made };

/** Whether a `const` stays when something changed inside an object. For another value of a `let` it is always made again. */
function stays({ fn, value }: Computation): boolean {
  const made = (fn as Maker | null)?.made;
  if (!made) return false;
  if (value === null || typeof value !== 'object') return typeof value === 'function';
  if (made & (Made.Object | Made.Elsewhere) && edited.has(value)) return true;
  const isList = Array.isArray(value) || value instanceof Map || value instanceof Set;
  const parts: any[] = isList ? Array.from(value as any[]) : Object.values(value);
  if (made & Made.Items && parts.some((part) => edited.has(part))) return true;
  if (!(made & Made.Elsewhere) || isList || value instanceof Date) return false;
  const proto = Object.getPrototypeOf(value);
  return (proto !== null && proto !== Object.prototype) || parts.some((part) => typeof part === 'function');
}

/** @internal A plain `const` that follows state, but not everything. */
export function createMade<T>(made: Made, fn: () => T): Accessor<T> {
  (fn as Maker).made = made;
  return createConst(fn);
}

/** @internal For `onClick={save}` and `when(query, search)`, where that is not a function of this component. */
export const calling = (handler: any) => (...given: any[]) => {
  try {
    return touch(typeof handler === 'function' ? handler(...given) : handler);
  } catch (error) {
    touch();
    throw error;
  }
};

/** Runs `fn` now, and again after a signal or memo it read changes. */
export function createEffect(fn: () => void | (() => void)) {
  start(createComputation(fn, Kind.Effect));
}

/** A read-only value computed from others. Computes when read, then only after a change. */
export function createMemo<T>(fn: () => T): Accessor<T> {
  const node = createComputation(fn, Kind.Memo);
  adopt(node);
  return () => {
    if (node.state) {
      refresh(node);
      flush();
    }
    if (reader) track(node);
    if (node.state === State.Failed) throw node.value;
    return node.value;
  };
}

/** @internal A plain `const` that follows state. Reading it in a handler is not the end of the event. */
export function createConst<T>(fn: () => T): Accessor<T> {
  const node = createComputation(fn, Kind.Memo);
  adopt(node);
  const get = (): T => {
    if (reader?.kind === Kind.Written) return reader.value(get, get);
    look?.();
    if (node.state) {
      refresh(node);
      soon(); // It can call code that sets a signal.
    }
    if (reader) track(node);
    if (node.state === State.Failed) throw node.value;
    return node.value;
  };
  return get;
}

/**
 * Run `fn` and return its result. Effects created inside stop when `dispose` is called,
 * not when the effect around it reruns. List gives each row its own root.
 */
export function createRoot<T>(fn: (dispose: () => void) => T): T {
  const root = createOwner();
  return runOwned(root, () => fn(() => batch(() => dispose(root))));
}

/** What a Show renders for one answer. It stays while hidden, with effects that wait to run again. */
export interface Branch extends Owner { waiting: Computation[] }

/** @internal A branch that is disposed together with the current owner. */
export function createBranch(): Branch {
  const branch = createOwner() as Branch;
  branch.waiting = [];
  adopt(branch);
  return branch;
}

/** @internal Run `fn` in a branch. The current effect decides whether it shows, so that goes first. */
export function runBranch<T>(branch: Branch, fn: () => T): T {
  branch.owner = owner;
  return runOwned(branch, fn);
}

/** @internal While a branch is hidden, nothing in it runs. Shown again, what changed meanwhile does. */
export function hideBranch(branch: Branch, hidden: boolean) {
  branch.state = hidden ? State.Hidden : State.Clean;
  if (!hidden) for (const node of branch.waiting.splice(0)) queue.push(node);
}

/**
 * @internal An owner disposed together with the current one. The returned function
 * runs code in it at any time, with `isNew` after what it made before is gone.
 */
export function createScope(): <T>(fn: () => T, isNew?: boolean) => T {
  const scope = createOwner();
  adopt(scope);
  return (fn, isNew) => {
    if (isNew) reset(scope);
    return runOwned(scope, fn);
  };
}

/** @internal Run `fn`. If it throws, what it created is disposed, and nothing else. */
export function attempt<T>(fn: () => T): T {
  const node = owner, before = node?.children, cleanups = node?.cleanups?.length;
  try {
    return fn();
  } catch (error) {
    if (node) {
      const failed = createOwner(), rest = node.cleanups?.splice(cleanups || 0);
      failed.cleanups = rest || null;
      for (let child = node.children; child && child !== before; child = child.sibling) dispose(child);
      node.children = before || null;
      reset(failed);
    }
    throw error;
  }
}

/** @internal A row owned by the current effect. It stays when that effect reruns, until `disposeRow`. */
export function createRow(item: any, index: number, key: any, children: (item: any, index: number, server?: Node, row?: Row) => Node, server?: Node): Row {
  const row: Row = {
    state: State.Clean, owner, children: null, sibling: null, cleanups: null, sources: null, lastSource: null,
    readers: null, lastReader: null, fn: null, kind: Kind.Row, value: runRow, // Here, so a page without rows does not carry it.
    item, index, key, node: null!, end: null, handlers: null, outer: null,
  };
  const prevOwner = owner, prevReader = reader;
  owner = row;
  reader = null;
  try {
    row.node = children(item, index, server, row);
  } catch (error) {
    row.fn = row.end = null;
    logError('a <List> row', error);
    row.node = document.createComment('list-error');
    // The code stops at the first missing node, so the List builds that row again.
    if (server) row.index = -1;
  } finally {
    owner = prevOwner;
    reader = prevReader;
  }
  runRow(row);
  return row;
}

/** `execute` for a row: its bindings run again, but what it contains stays. */
function runRow(row: Row) {
  if (!row.fn) return;
  const prevOwner = owner, prevReader = reader, prevRun = run;
  owner = reader = row;
  run = ++runs;
  row.lastSource = null;
  row.state = State.Running;
  depth++;
  try {
    row.fn(row.item, row.index);
  } catch (error) {
    report(error);
  }
  depth--;
  owner = prevOwner;
  reader = prevReader;
  run = prevRun;
  settle(row);
}

/** @internal Give the row another item or index: write what differs, then update nested parts. */
export function updateRow(row: Row, item: any, index: number) {
  row.item = item;
  row.index = index;
  runRow(row);
  if (row.readers) {
    notify(row);
    flush();
  }
}

/** @internal Reads of a row's variables outside its own bindings run again when the row changes. */
export function follow(row: Row) {
  if (reader?.kind === Kind.Written) reader.value(inRow, row);
  else if (reader) track(row);
}
const inRow = (row: Row) => (follow(row), [row.item, row.index]);

/** @internal */
export const disposeRow: (row: Row) => void = dispose;

/** Runs `fn` before the current effect or memo reruns, and when its owner is disposed. */
export function onCleanup(fn: () => void) {
  if (owner) (owner.cleanups ||= []).push(fn);
  else if (process.env.NODE_ENV !== 'production' && !(globalThis as any).__SOKUDO_SSR__) {
    // The server renders once and keeps nothing, so there a component has nothing to clean up.
    console.warn('[Sokudo] onCleanup called outside a root or effect. The cleanup will not run.');
  }
}

/** Effects wait until `fn` returns, then each affected one runs once. */
export function batch(fn: () => void) {
  depth++;
  try {
    fn();
  } finally {
    depth--;
    flush();
  }
}

/** Reads inside `fn` do not subscribe. */
export function untrack<T>(fn: () => T): T {
  const prev = reader;
  reader = null;
  try {
    return fn();
  } finally {
    reader = prev;
  }
}

/**
 * `isSelected(key)` for a source such as a selected id. A change wakes only the keys
 * whose result changed (usually two), found by lookup unless `equals` is given.
 * Inside a batch, a memo that reads `isSelected` updates when the batch ends.
 */
export function createSelector<T, U = T>(
  source: Accessor<T>,
  equals?: (key: U, value: T) => boolean,
): (key: U) => boolean {
  const keys = new Map<U, Source>();
  let current: T;
  const selector = createComputation(() => {
    const prev = current, next = source();
    if (prev === next) return;
    current = next;
    if (equals) {
      for (const [key, node] of keys) if (equals(key, prev) !== equals(key, next)) notify(node);
    } else {
      for (const value of [prev, next]) {
        const node = keys.get(value as unknown as U);
        if (node) notify(node);
      }
    }
  }, Kind.Selector);
  start(selector);

  return (key) => {
    // The source changed but the queue has not run yet (inside a batch or another effect).
    if (selector.state) refresh(selector);
    if (reader) {
      let node = keys.get(key);
      if (!node) keys.set(key, (node = { readers: null, lastReader: null, unused: () => keys.delete(key) }));
      track(node);
    }
    return equals ? equals(key, current) : (key as unknown as T) === current;
  };
}
