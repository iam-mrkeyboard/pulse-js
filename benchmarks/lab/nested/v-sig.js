// Design A: the row item is a signal; every binding is its own effect.
import { createSignal, createMemo, createEffect, createRoot, batch, untrack } from '../src/core2.js'; import { list } from '../src/list2.js';
import { ROW, MORE, TAG, BADGE, on } from './parts.js'; import { start } from './bench.js';
function Badge(props) { const el = BADGE.cloneNode(true), t = el.firstChild.firstChild, b = el.lastChild, x = b.firstChild; const [n, setN] = createSignal(0);
  createEffect(() => { t.data = props.text; }); createEffect(() => { x.data = n(); }); on(b, 'click', () => setN(n() + 1)); return el; }
const row = (make) => (item, i) => createRoot((dispose) => { const [get, set0] = createSignal(item); const e = { item, node: make(get), set(v) { e.item = v; set0(v); }, dispose }; return e; });
const Tag = row((tag) => { const u = TAG.cloneNode(true), x = u.firstChild; createEffect(() => { x.data = tag().t; }); return u; });
const Row = row((r) => { const n = ROW.cloneNode(true), a = n.firstChild, x = a.firstChild, y = a.nextSibling.firstChild;
  createEffect(() => { x.data = r().id; }); createEffect(() => { y.data = r().label; });
  n.append(Badge({ get text() { return r().label; } }));
  const open = createMemo(() => !!r().open);
  createEffect(() => { if (!open()) return; const m = MORE.cloneNode(true), z = m.firstChild.firstChild; createEffect(() => { z.data = r().note; });
    const end = m.appendChild(document.createTextNode('')); list(m, () => r().tags, (t) => t.id, Tag, end); n.append(m); return () => m.remove(); });
  return n; });
const h = document.createElement('div'); h.className = 'table'; document.body.append(h);
const [rows, setRows] = createSignal([]); createRoot(() => list(h, rows, (r) => r.id, Row)); start({ rows, setRows });
