import { build } from '../src/data.js';
export function start(app) {
  const S = app.sig, flush = app.flush || (() => {}); let T = 0, sel = 0;
  const make = (n) => build(n).map((o, i) => { const b = { id: o.id, body: 'body of row ' + o.id + ' ' + o.label, n: i }; if (!S) return { ...b, label: o.label }; const [l, s] = S(o.label); return { ...b, label: l, set: s }; });
  const set = (r) => { app.setRows(r); flush(); }, need = () => { if (app.rows().length !== 1000) set(make(1000)); return 0; };
  const edit = (t) => { const d = app.rows(); if (S) app.batch(() => { for (let i = 0; i < d.length; i += 10) d[i].set(t); }); else { const l = d.slice(); for (let i = 0; i < l.length; i += 10) l[i] = { ...l[i], label: t }; app.setRows(l); } flush(); };
  const B = {
    'create+clear': [4, () => make(1000), (d) => { set(d); set([]); }],
    'edit label': [20, need, (_, i) => edit('L' + i)],
    'select': [60, need, (_, i) => { app.select(sel = app.rows()[(i * 7) % 1000].id); flush(); }],
    'page signal': [10, need, () => { app.tick(++T); flush(); }],
  };
  let hold; window.batches = Object.keys(B); window.fill = (n) => set(make(n)); window.clearRows = () => set([]);
  window.prep = async (b) => { hold = Array.from({ length: B[b][0] }, B[b][1]); await new Promise((r) => setTimeout(r)); };
  window.go = (b) => { for (let i = 0; i < hold.length; i++) B[b][2](hold[i], i); return hold.length; };
  window.verify = () => { const errs = [], n = {}; const count = (k, f) => { const a = window.calls; f(); n[k] = window.calls - a; };
    const chk = (w) => { const c = window.calls; [...document.querySelectorAll('.row')].forEach((e, i) => { const r = app.rows()[i], want = [(S ? r.label() : r.label), window.fmt(r.body), r.n + T, r.id === sel].join('|'), got = [...e.children].map((x) => x.textContent).concat(e.className === 'row danger').join('|'); if (want !== got && errs.length < 2) errs.push(w + ' ' + i + ' ' + want + ' / ' + got); }); window.calls = c; };
    count('create 1000', () => set(make(1000))); chk('create'); count('edit 100 labels', () => edit('x')); chk('edit'); count('select', () => { app.select(sel = app.rows()[5].id); flush(); }); chk('select'); count('page signal', () => { app.tick(++T); flush(); }); chk('tick');
    if (!S) { const l = app.rows().slice(); l[3] = { ...l[3], body: 'changed body' }; count('edit 1 body', () => set(l)); chk('body'); }
    set([]); return { errs, slowCalls: n }; };
}
