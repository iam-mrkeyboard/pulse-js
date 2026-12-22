// Design C: B, but a function call has its own effect and re-runs only when an argument or a signal it read changes.
import './fmt.js'; import { createSignal, createEffect, createRoot, createSelector, rowEffect, rerun, dispose } from '../src/core2.js'; import { list } from '../src/list2.js'; import { start } from './bench.js';
const t = document.createElement('template'); t.innerHTML = '<div class="row"><span class="c2"> </span><span class="c3"> </span><span class="c4"> </span></div>'; const tpl = t.content.firstChild;
const h = document.createElement('div'); h.className = 'table'; document.body.append(h);
const [rows, setRows] = createSignal([]), [selected, select] = createSignal(0), [tick, setTick] = createSignal(0), isSelected = createSelector(() => selected());
class Row { constructor(item) { this.item = item; const n = this.node = tpl.cloneNode(true), a = n.firstChild, b = a.nextSibling, x = a.firstChild, y = b.firstChild, z = b.nextSibling.firstChild; let c, l, f, k; let arg = item.body;
    this.f1 = rowEffect(() => { const v = fmt(arg); v !== f && (y.data = f = v); });
    this.fx = rowEffect(() => { const r = this.item; let v; (v = isSelected(r.id) ? 'row danger' : 'row') !== c && (n.className = c = v); (v = r.label) !== l && (x.data = l = v); (v = r.body) !== arg && (arg = v, rerun(this.f1)); (v = r.n + tick()) !== k && (z.data = k = v); }); }
  set(v) { this.item = v; rerun(this.fx); } dispose() { dispose(this.fx); dispose(this.f1); } }
const row = (r) => new Row(r);
createRoot(() => list(h, rows, (r) => r.id, row)); start({ rows, setRows, select, tick: setTick });
