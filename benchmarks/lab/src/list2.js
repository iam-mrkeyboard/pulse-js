// Prototype list: entries array, no per-render Map unless the middle really changed.
// render(item, index) -> entry { k, item, node, set(item), dispose }
import { createEffect, untrack, onCleanup } from './core2.js';
/** Keyed reconciler without an effect: call patch(items) when the array may have changed. */
export function keyed(host, key, render, end = null) {
  let old = [];
  const drop = (e) => { e.dispose(); e.node.remove(); };
  const dispose = () => { for (const e of old) e.dispose(); };
  const mount = (items, i) => { const e = render(items[i], i); e.k = key(items[i]); return e; };
  const fill = (items, next, a, z, ref) => { const f = document.createDocumentFragment(); for (; a <= z; a++) f.appendChild((next[a] = mount(items, a)).node); host.insertBefore(f, ref); };
  const patch = (items) => {
    const n = items.length, next = new Array(n), m = old.length;
    if (!n) {
      if (m) { if (end) for (let i = 0; i < m; i++) drop(old[i]); else { dispose(); host.textContent = ''; } }
      old = next; return;
    }
    const make = (i, ref) => { const e = mount(items, i); host.insertBefore(e.node, ref); return e; };
    const keep = (e, i) => { if (e.item !== items[i]) e.set(items[i]); return next[i] = e; };
    let a = 0, b = m - 1, z = n - 1;
    while (a <= b && a <= z && old[a].k === key(items[a])) keep(old[a], a), a++;
    while (b >= a && z >= a && old[b].k === key(items[z])) keep(old[b--], z--);
    let ref = z + 1 < n ? next[z + 1].node : end;
    if (a > b) { if (a <= z) fill(items, next, a, z, ref); }
    else if (a > z) { for (; a <= b; a++) drop(old[a]); }
    else {
      const at = new Map(); for (let i = a; i <= z; i++) at.set(key(items[i]), i);
      const src = new Int32Array(z - a + 1); let last = -1, moved = false, kept = 0;
      for (let i = a; i <= b; i++) {
        const j = at.get(old[i].k);
        if (j === undefined || next[j]) drop(old[i]);
        else { keep(old[i], j); src[j - a] = i + 1; kept++; if (j < last) moved = true; else last = j; }
      }
      if (!kept) fill(items, next, a, z, ref);
      else {
        const seq = moved ? lis(src) : null; let q = seq ? seq.length - 1 : 0;
        for (let i = z; i >= a; i--) {
          if (!next[i]) next[i] = make(i, ref);
          else if (moved) { if (q >= 0 && seq[q] === i - a) q--; else host.insertBefore(next[i].node, ref); }
          ref = next[i].node;
        }
      }
    }
    old = next;
  };
  /** Hydration: take over server-rendered rows, starting at element `n`, without creating DOM. */
  const adopt = (items, n) => { old = items.map((it, i) => { const nx = n && n.nextElementSibling, e = render(it, i, n); e.k = key(it); n = nx; return e; }); };
  return { patch, dispose, adopt };
}
export function list(host, each, key, render) {
  const k = keyed(host, key, render);
  // Rows outlive a re-run of the list effect, so they are owned by the list, not by that run.
  onCleanup(k.dispose);
  createEffect(() => { const items = each(); untrack(() => k.patch(items)); });
}
function lis(a) {
  const p = new Int32Array(a.length), r = [];
  for (let i = 0; i < a.length; i++) { if (!a[i]) continue;
    let u = 0, v = r.length; while (u < v) { const c = (u + v) >> 1; if (a[r[c]] < a[i]) u = c + 1; else v = c; }
    p[i] = u ? r[u - 1] : -1; r[u] = i; }
  let k = r.length, x = k ? r[k - 1] : -1; while (k--) { r[k] = x; x = p[x]; } return r;
}
