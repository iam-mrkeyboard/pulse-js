// What the compiler would emit for this page: only the interactive parts, design C rows, server DOM adopted in place.
import { createSignal, createMemo, createEffect, createRoot, rowEffect, rerun, dispose, untrack } from '../src/core2.js'; import { keyed } from '../src/list2.js'; import { on } from '../src/dom2.js';
import { makeItems, match, toggle, total } from './app/src/lib/items.js';
const tpl = (h) => { let c; return () => (c ||= Object.assign(document.createElement('template'), { innerHTML: h }).content.firstChild).cloneNode(true); };
const CARD = tpl('<li class="card"><h3> </h3><p class="note"> </p><p class="price"> </p><button class="add"> </button></li>'), IN = tpl('<p class="in">In your cart</p>');
const [items, setItems] = createSignal(makeItems()), [query, setQuery] = createSignal('');
const visible = createMemo(() => match(items(), query())), count = createMemo(() => total(items()));
class Row { constructor(item, i, node) { this.item = item; const n = this.node = node || CARD(), h = n.firstChild, o = h.nextSibling, p = o.nextSibling, b = p.nextSibling; let a, c, d, e, s = !!b.nextSibling && b.nextSibling;
    if (node) { a = item.name; c = item.note; d = item.price; e = item.added ? 'Remove' : 'Add'; }
    this.fx = rowEffect(() => { const r = this.item; let v; (v = r.name) !== a && (h.firstChild.data = a = v); (v = r.note) !== c && (o.firstChild.data = c = v); (v = r.price) !== d && (p.firstChild.data = d = v); (v = r.added ? 'Remove' : 'Add') !== e && (b.firstChild.data = e = v);
      if (!!r.added !== !!s) { if (s) { s.remove(); s = null; } else n.append(s = IN()); } });
    on(b, 'click', () => setItems(toggle(items(), this.item.id))); }
  set(v) { this.item = v; rerun(this.fx); } dispose() { dispose(this.fx); } }
createRoot(() => { const s = document.querySelector('section'), q = s.firstChild, c = q.nextSibling, ul = c.nextSibling;
  on(q, 'input', (e) => setQuery(e.target.value)); createEffect(() => { c.textContent = count(); });
  const l = keyed(ul, (x) => x.id, (x, i, n) => new Row(x, i, n)); let first = true;
  createEffect(() => { const v = visible(); untrack(() => { if (first) { first = false; l.adopt(v, ul.firstElementChild); } else l.patch(v); }); }); });
performance.mark('ready');
