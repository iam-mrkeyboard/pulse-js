// Design A: the row item is a signal; every binding is its own effect.
import './fmt.js'; import { createSignal, createEffect, createRoot, createSelector, rowEffect, rerun, dispose } from '../src/core2.js'; import { list } from '../src/list2.js'; import { start } from './bench.js';
const t = document.createElement('template'); t.innerHTML = '<div class="row"><span class="c2"> </span><span class="c3"> </span><span class="c4"> </span></div>'; const tpl = t.content.firstChild;
const h = document.createElement('div'); h.className = 'table'; document.body.append(h);
const [rows, setRows] = createSignal([]), [selected, select] = createSignal(0), [tick, setTick] = createSignal(0), isSelected = createSelector(() => selected());
const row = (item) => createRoot((dispose) => { const [r, set0] = createSignal(item), n = tpl.cloneNode(true), a = n.firstChild, b = a.nextSibling, x = a.firstChild, y = b.firstChild, z = b.nextSibling.firstChild;
  createEffect(() => { n.className = isSelected(r().id) ? 'row danger' : 'row'; }); createEffect(() => { x.data = r().label; }); createEffect(() => { y.data = fmt(r().body); }); createEffect(() => { z.data = r().n + tick(); });
  const e = { item, node: n, set(v) { e.item = v; set0(v); }, dispose }; return e; });
createRoot(() => list(h, rows, (r) => r.id, row)); start({ rows, setRows, select, tick: setTick });
