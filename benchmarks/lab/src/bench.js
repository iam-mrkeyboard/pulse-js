import { build } from './data.js';
// app: { rows(), setRows(r), select(id), batch?, sig?(label) -> [get,set] }
export function start(app, name) {
  const host = document.querySelector('.table'), sig = app.sig;
  const make = (n) => { const d = build(n); if (!sig) return d; return d.map((o) => { const [g, s] = sig(o.label); return { id: o.id, label: g, set: s }; }); };
  const flush = app.flush || (() => {});
  const swap = () => { const l = app.rows().slice(); const t = l[1]; l[1] = l[998]; l[998] = t; app.setRows(l); };
  const upd = () => { const d = app.rows();
    if (sig) { const f = () => { for (let i = 0; i < d.length; i += 10) d[i].set(d[i].label() + ' !!!'); }; app.batch ? app.batch(f) : f(); }
    else { const l = d.slice(); for (let i = 0; i < l.length; i += 10) l[i] = { ...l[i], label: l[i].label + ' !!!' }; app.setRows(l); } };
  const clear = () => { app.setRows([]); flush(); };
  const fill = (n) => { app.setRows(make(n)); flush(); };
  const need = (n) => { if (app.rows().length !== n) { clear(); fill(n); } };
  const noop = () => 0; let k = 0;
  // [prepare (untimed), argument (untimed), timed step]
  const ops = {
    create1k: [clear, () => make(1000), (d) => app.setRows(d)],
    update10th: [() => need(1000), noop, () => upd()],
    select: [() => need(1000), () => app.rows()[(k = (k + 7) % 1000)].id, (id) => app.select(id)],
    swap: [() => need(1000), noop, () => swap()],
    remove: [() => { if (app.rows().length < 900) need(1000); }, () => app.rows().filter((_, i) => i !== 4), (d) => app.setRows(d)],
    append1k: [() => { if (app.rows().length === 2000) { app.setRows(app.rows().slice(0, 1000)); flush(); } else need(1000); }, () => app.rows().concat(make(1000)), (d) => app.setRows(d)],
    clear1k: [() => need(1000), noop, () => app.setRows([])],
    create10k: [clear, () => make(10000), (d) => app.setRows(d)],
  };
  const med = (a) => a.sort((x, y) => x - y)[a.length >> 2];
  const frame = () => new Promise((r) => setTimeout(r));
  window.runOp = async (op, warm, n) => {
    const [pre, mk, go] = ops[op], js = [], all = [];
    for (let i = 0; i < warm + n; i++) {
      pre(); const arg = mk(); await frame();
      const t0 = performance.now(); go(arg); flush(); const t1 = performance.now(); const t2 = t1;
      if (i >= warm) { js.push(t1 - t0); all.push(t2 - t0); }
    }
    return { js: med(js), all: med(all) };
  };
  let hold; const idle = () => new Promise((r) => setTimeout(r));
  // Synchronous batches for CPU-time measurement; data is built beforehand.
  const batches = {
    'create+clear': [12, () => make(1000), (d) => { app.setRows(d); flush(); app.setRows([]); flush(); }],
    'update10th': [60, () => { need(1000); return 0; }, () => { upd(); flush(); }],
    'select': [300, () => { need(1000); return 0; }, (_, i) => { app.select(app.rows()[(i * 7) % 1000].id); flush(); }],
    'swap': [60, () => { need(1000); return 0; }, () => { swap(); flush(); }],
    'replace1k': [12, () => make(1000), (d) => { app.setRows(d); flush(); }],
  };
  window.prep = async (b) => { const [n, mk] = batches[b]; if (b[0] === 'r') need(1000); hold = Array.from({ length: n }, mk); await idle(); };
  window.go = (b) => { const f = batches[b][2]; for (let i = 0; i < hold.length; i++) f(hold[i], i); return hold.length; };
  window.batches = Object.keys(batches);
  window.ops = Object.keys(ops); window.fill = fill; window.clearRows = clear;
  // correctness: DOM equals data after a random sequence, and what survives an immutable update
  window.verify = () => {
    const errs = []; const lab = (r) => sig ? r.label() : r.label;
    const chk = (w) => { flush(); const rs = [...document.querySelectorAll('.row')]; const d = app.rows();
      if (rs.length !== d.length) return errs.push(w + ': len ' + rs.length + '/' + d.length);
      for (let i = 0; i < d.length; i++) if (rs[i].children[0].textContent !== String(d[i].id) || rs[i].children[1].textContent !== lab(d[i])) return errs.push(w + ': row ' + i); };
    fill(50); chk('fill'); let s = 7; const rnd = (m) => (s = (s * 48271) % 2147483647) % m;
    for (let k = 0; k < 150; k++) { let l = app.rows().slice(); for (let j = 0; j < 4; j++) { const o = rnd(4);
      if (o === 0) l.splice(rnd(l.length + 1), 0, ...make(rnd(4))); else if (o === 1) l.splice(rnd(l.length + 1), rnd(4)); else if (o === 2) l.sort(() => rnd(3) - 1); else if (l.length && !sig) { const q = rnd(l.length); l[q] = { ...l[q], label: 'n' + k }; } }
      app.setRows(l); chk('step ' + k); if (errs.length) break; }
    fill(1000); const first = document.querySelector('.row'); upd(); flush(); const kept = document.querySelector('.row') === first; chk('update');
    app.select(app.rows()[5].id); flush(); if (document.querySelectorAll('.danger').length !== 1) errs.push('select');
    clear(); chk('clear'); return { errs, rowKeptOnUpdate: kept };
  };
}
