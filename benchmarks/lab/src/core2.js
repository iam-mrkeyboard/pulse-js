// Prototype core: linked-list graph, push-dirty / pull-value, owner tree.
let sub = null, owner = null, depth = 0, queue = [], flushing = false;
// state: 0 clean, 1 maybe stale, 2 stale, 3 disposed
function track(dep) {
  const tail = sub.dt, next = tail ? tail.nd : sub.d;
  if (tail && tail.dep === dep) return;
  if (next && next.dep === dep) { sub.dt = next; return; }
  const l = { dep, sub, nd: next, ps: dep.st, ns: null };
  if (tail) tail.nd = l; else sub.d = l;
  sub.dt = l;
  if (dep.st) dep.st.ns = l; else dep.s = l;
  dep.st = l;
}
function unlink(l) {
  for (; l; l = l.nd) {
    const dep = l.dep;
    if (l.ns) l.ns.ps = l.ps; else dep.st = l.ps;
    if (l.ps) l.ps.ns = l.ns; else dep.s = l.ns;
    if (!dep.s && dep.gone) dep.gone();
  }
}
function stale(n, level) {
  if (n.f >= level) return;
  const was = n.f; n.f = level;
  if (was) return;
  if (n.e) queue.push(n);
  else for (let l = n.s; l; l = l.ns) stale(l.sub, 1);
}
function notify(dep) { for (let l = dep.s; l; l = l.ns) stale(l.sub, 2); }
function reset(n) {
  for (let c = n.c; c; c = c.sib) dispose(c);
  n.c = null;
  const cl = n.cl;
  if (cl) { n.cl = null; for (let i = cl.length; i--;) cl[i](); }
}
function dispose(n) { n.f = 3; reset(n); unlink(n.d); n.d = n.dt = null; }
function run(n) {
  if (n.c || n.cl) reset(n);
  const ps = sub, po = owner;
  sub = owner = n; n.dt = null; n.f = 0;
  try { return n.fn(); }
  finally {
    const rest = n.dt ? n.dt.nd : n.d;
    if (rest) { unlink(rest); if (n.dt) n.dt.nd = null; else n.d = null; }
    sub = ps; owner = po;
  }
}
function refresh(n) {
  if (n.f === 1) for (let l = n.d; l && n.f === 1; l = l.nd) if (l.dep.fn) refresh(l.dep);
  if (n.f === 2) {
    const v = run(n);
    if (n.e) { if (typeof v === 'function') (n.cl ||= []).push(v); }
    else if (v !== n.v) { n.v = v; for (let l = n.s; l; l = l.ns) if (l.sub.f === 1) l.sub.f = 2; }
  } else if (n.f === 1) n.f = 0;
}
function top(n) { if (n.o) top(n.o); if (n.fn && (n.f === 1 || n.f === 2)) refresh(n); }
function flush() {
  if (flushing) return;
  flushing = true; let err, bad = false, guard = 0;
  try {
    for (let i = 0; i < queue.length; i++) {
      if (++guard > 1e6) throw Error('Sokudo: effect loop');
      try { top(queue[i]); } catch (e) { if (!bad) { bad = true; err = e; } }
    }
  } finally { queue = []; flushing = false; }
  if (bad) throw err;
}
function own(n) { if (owner) { n.o = owner; n.sib = owner.c; owner.c = n; } }
const node = (fn, e) => ({ fn, e, v: undefined, f: 2, d: null, dt: null, s: null, st: null, o: null, c: null, sib: null, cl: null });

export function createSignal(v) {
  const n = { v, s: null, st: null };
  return [() => { if (sub) track(n); return n.v; }, (x) => {
    if (typeof x === 'function') x = x(n.v);
    if (x !== n.v) { n.v = x; if (n.s) { notify(n); if (!depth) flush(); } }
  }];
}
export function createMemo(fn) {
  const n = node(fn, false); own(n);
  return () => { if (n.f) refresh(n); if (sub) track(n); return n.v; };
}
export function createEffect(fn) {
  const n = node(fn, true); n.o = owner;
  refresh(n);
  // An effect that read nothing, owns nothing and has no cleanup can never run again.
  if (n.d || n.c || n.cl) own(n);
}
/** Row effect: `n` can be re-run by the list when the row's item changes. */
export function rowEffect(fn) { const n = node(fn, true); refresh(n); return n; }
export function rerun(n) { if (n.f < 2) { n.f = 2; refresh(n); } }
export function createRoot(fn) {
  const n = { f: 0, o: owner, c: null, cl: null, d: null, dt: null }, po = owner, ps = sub;
  owner = n; sub = null;
  try { return fn(() => dispose(n)); } finally { owner = po; sub = ps; }
}
export { dispose };
export function onCleanup(fn) { if (owner) (owner.cl ||= []).push(fn); }
export function batch(fn) { depth++; try { return fn(); } finally { if (!--depth) flush(); } }
export function untrack(fn) { const p = sub; sub = null; try { return fn(); } finally { sub = p; } }
export function createSelector(source) {
  const keys = new Map(); let cur;
  createEffect(() => {
    const next = source(), prev = cur; cur = next;
    if (prev === next) return;
    const a = keys.get(prev), b = keys.get(next);
    if (a) notify(a); if (b) notify(b);
  });
  return (k) => {
    if (sub) { let n = keys.get(k); if (!n) keys.set(k, n = { s: null, st: null, gone: () => keys.delete(k) }); track(n); }
    return k === cur;
  };
}
