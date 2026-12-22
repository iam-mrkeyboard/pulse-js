import { build } from '../src/data.js';
export function start(app) {
  const S = app.sig, flush = app.flush || (() => {}); let tid = 1;
  const g = (v) => S ? v() : v;
  const make = (n) => build(n).map((o, i) => { const open = i % 2 === 0, tags = [0, 1, 2].map((j) => ({ id: tid++, t: 't' + j })), note = 'note ' + o.id;
    if (!S) return { ...o, open, note, tags };
    const [l, sl] = S(o.label), [op, so] = S(open), [tg, st] = S(tags); return { id: o.id, label: l, open: op, tags: tg, note, sl, so, st }; });
  const set = (r) => { app.setRows(r); flush(); };
  const need = () => { if (app.rows().length !== 1000) set(make(1000)); return 0; };
  // change every `step`th row: f returns a patch for plain rows, h writes signals
  const each = (step, f, h) => { const d = app.rows();
    if (S) app.batch(() => { for (let i = 0; i < d.length; i += step) h(d[i]); });
    else { const l = d.slice(); for (let i = 0; i < l.length; i += step) l[i] = { ...l[i], ...f(l[i]) }; app.setRows(l); } flush(); };
  const editTags = (t) => t.map((x, j) => j === 1 ? { id: x.id, t: x.t === 'A' ? 'B' : 'A' } : x);
  const B = {
    'create+clear': [6, () => make(1000), (d) => { set(d); set([]); }],
    'edit label': [40, need, (_, i) => each(10, () => ({ label: 'L' + i }), (r) => r.sl('L' + i))],
    'toggle Show': [40, need, () => each(10, (r) => ({ open: !r.open }), (r) => r.so(!r.open()))],
    'edit a tag': [40, need, () => each(10, (r) => ({ tags: editTags(r.tags) }), (r) => r.st(editTags(r.tags())))],
  };
  let hold; window.batches = Object.keys(B); window.fill = (n) => set(make(n)); window.clearRows = () => set([]);
  window.prep = async (b) => { hold = Array.from({ length: B[b][0] }, B[b][1]); await new Promise((r) => setTimeout(r)); };
  window.go = (b) => { for (let i = 0; i < hold.length; i++) B[b][2](hold[i], i); return hold.length; };
  window.verify = () => {
    const errs = [], T = (e, q) => e.querySelector(q)?.textContent;
    const chk = (w) => { const rs = [...document.querySelectorAll('.row')], d = app.rows(); if (rs.length !== d.length) return errs.push(w + ' len');
      d.forEach((r, i) => { const e = rs[i], want = [r.id, g(r.label), g(r.label), g(r.open) ? r.note : undefined, g(r.open) ? g(r.tags).map((t) => t.t).join() : ''].join('|');
        const got = [T(e, '.c1'), T(e, '.c2'), T(e, '.badge i'), T(e, '.more em'), [...e.querySelectorAll('.more u')].map((u) => u.textContent).join()].join('|'); if (want !== got && errs.length < 2) errs.push(w + ' row ' + i + ' want ' + want + ' got ' + got); }); };
    let s = 11; const rnd = (m) => (s = (s * 48271) % 2147483647) % m;
    set(make(30)); chk('fill');
    for (let k = 0; k < 120 && !errs.length; k++) { let l = app.rows().slice();
      for (let j = 0; j < 4; j++) { const o = rnd(6), q = rnd(l.length || 1), r = l[q];
        if (o === 0) l.splice(q, 0, ...make(rnd(3))); else if (o === 1) l.splice(q, rnd(3)); else if (o === 2) l.sort(() => rnd(3) - 1);
        else if (r) { const nt = g(r.tags).slice(); rnd(2) ? nt.reverse() : nt.splice(rnd(3), 1, { id: tid++, t: 'z' + k });
          if (o === 3) S ? r.sl('n' + k) : l[q] = { ...r, label: 'n' + k }; else if (o === 4) S ? r.so(!r.open()) : l[q] = { ...r, open: !r.open }; else S ? r.st(nt) : l[q] = { ...r, tags: nt }; } }
      set(l); chk('step ' + k); }
    set(make(20)); document.querySelector('.badge button').click(); flush(); each(10, () => ({ label: 'kept?' }), (r) => r.sl('kept?')); chk('edit');
    const state = document.querySelector('.badge button').textContent; set([]); chk('clear');
    return { errs, componentStateAfterEdit: state };
  };
}
