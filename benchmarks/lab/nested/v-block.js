// Design B: one effect per row compares values and pushes changes into nested parts. Only component props are signals.
import { createSignal, createEffect, createRoot, rowEffect, rerun, dispose, untrack } from '../src/core2.js'; import { list, keyed } from '../src/list2.js';
import { ROW, MORE, TAG, BADGE, on } from './parts.js'; import { start } from './bench.js';
function Badge(props) { const el = BADGE.cloneNode(true), t = el.firstChild.firstChild, b = el.lastChild, x = b.firstChild; const [n, setN] = createSignal(0);
  createEffect(() => { t.data = props.text; }); createEffect(() => { x.data = n(); }); on(b, 'click', () => setN(n() + 1)); return el; }
const id = (t) => t.id;
class Tag { constructor(item) { this.item = item; const x = (this.node = TAG.cloneNode(true)).firstChild; let p; this.fx = rowEffect(() => { const v = this.item.t; v !== p && (x.data = p = v); }); }
  set(v) { this.item = v; rerun(this.fx); } dispose() { dispose(this.fx); } }
const tag = (t) => new Tag(t);
class Row { constructor(item) { this.item = item; const n = this.node = ROW.cloneNode(true), a = n.firstChild, x = a.firstChild, y = a.nextSibling.firstChild;
    const [text, setText] = createSignal(item.label);
    n.append(createRoot((d) => { this.d = d; return Badge({ get text() { return text(); } }); }));
    let p, q, o = false, m, z, s, tl, tk;
    this.fx = rowEffect(() => { const r = this.item; let v;
      (v = r.id) !== p && (x.data = p = v); (v = r.label) !== q && (y.data = q = v, setText(v));
      if ((v = !!r.open) !== o) { if (o = v) { m = MORE.cloneNode(true); z = m.firstChild.firstChild; s = tk = undefined; tl = keyed(m, id, tag, m.appendChild(document.createTextNode(''))); this.tl = tl; n.append(m); } else { m.remove(); tl.dispose(); this.tl = null; } }
      if (o) { (v = r.note) !== s && (z.data = s = v); (v = r.tags) !== tk && (tk = v, untrack(() => tl.patch(v))); } }); }
  set(v) { this.item = v; rerun(this.fx); } dispose() { dispose(this.fx); this.d(); if (this.tl) this.tl.dispose(); } }
const h = document.createElement('div'); h.className = 'table'; document.body.append(h);
const [rows, setRows] = createSignal([]); createRoot(() => list(h, rows, id, (r) => new Row(r))); start({ rows, setRows });
