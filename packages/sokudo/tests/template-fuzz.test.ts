/**
 * Random components: a page rendered on the server and hydrated must look the same as one
 * rendered in the browser, at first and after every click and update. After each update it
 * must also look like a page rendered from scratch with the same data.
 */
import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ComponentCompiler } from '../src/server/component-compiler';
import { ScriptParser } from '../src/server/script-parser';
import { TemplateTransformer } from '../src/server/template-transformer';
import { sokudoPlugin } from '../src/server/sokudo-plugin';
import { createDefaultConfig } from '../src/bundler/types';

const PROGRAMS = 60;

/** mulberry32: the same seed gives the same program. */
function random(seed: number) {
  let a = Math.imul(seed, 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function component(next: () => number): string {
  const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)];
  const chance = (p: number) => next() < p;
  type Vars = ('row' | 'tag')[];
  const text = (v: Vars) => pick(['s()', 'n()', "'k' + n()", ...v.flatMap((x) => (x === 'row'
    ? ['row.label', 'row.label + s()', 'index', "(picked(row.id) ? 'on' : 'off')"] : ['tag', 'row.label + tag', 'index']))]);
  const when = (v: Vars) => pick(['b()', 'n() % 2 === 0', 's()', ...(v.length ? ['row.open'] : [])]);
  const act = (v: Vars) => pick(['() => setN(n() + 1)', '() => setB(!b())', "() => setS(s() ? '' : 'str')",
    ...v.map((x) => (x === 'row' ? '() => setPick(row.id)' : "() => setS(row.label + tag + index)"))]);
  const attrs = (v: Vars) => (chance(0.4) ? ` class={${text(v)}}` : '') + (chance(0.3) ? ` title={${text(v)}}` : '')
    + (chance(0.2) ? ` ${pick(['hidden', 'aria-busy', 'lang'])}={${pick(['b()', 'null', 'n() > 1 && s()'])}}` : '') + (chance(0.3) ? ` onClick={${act(v)}}` : '');
  const many = (depth: number, v: Vars) => Array.from({ length: 1 + Math.floor(next() * 3) }, () => node(depth, v)).join('');
  const box = (depth: number, v: Vars) => `<div${attrs(v)}>${many(depth - 1, v)}</div>`;
  const cell = (v: Vars) => (chance(0.3) ? `<Show when={${when(v)}}><td>{${text(v)}}</td></Show>` : `<td${attrs(v)}>{${text(v)}}</td>`);
  const table = () => `<table>${chance(0.5) ? `<tr${attrs([])}>${cell([])}</tr>` : ''}<Show when={${when([])}}><List each={rows} as="row" key="id"><tr${
    attrs(['row'])}>${cell(['row'])}${cell(['row'])}</tr></List></Show>${chance(0.5) ? '<tr><td>{s}</td></tr>' : ''}</table>`;

  const shape = (v: Vars) => `<g${attrs(v)}><text>{${text(v)}}</text><circle r={n() + 1}/></g>`;
  const svg = () => `<svg>${shape([])}<List each={rows} as="row" key="id">${chance(0.5) ? shape(['row']) : `<Show when={${when(['row'])}}>${shape(['row'])}</Show>`}</List><Show when={${
    when([])}}>${shape([])}<path d="M0 0"/></Show><foreignObject>${node(1, [])}</foreignObject></svg>`;

  function node(depth: number, v: Vars): string {
    const x = next();
    if (depth <= 0 || x < 0.15) return pick(['alpha', ' beta ', 'x &amp; y']);
    if (x < 0.4) return `{${text(v)}}`;
    if (x < 0.55) return box(depth, v);
    if (x < 0.7) return `<Show when={${when(v)}}${chance(0.5) ? ` fallback={${text(v)}}` : ''}>${many(depth - 1, v)}</Show>`;
    if (x < 0.85 && !v.includes('tag')) {
      return v.includes('row') ? `<List each={row.tags} as="tag">${box(depth - 1, [...v, 'tag'])}</List>`
        : `<List each={rows} as="row"${chance(0.7) ? ' key="id"' : ''}>${chance(0.8) ? box(depth, ['row']) : many(depth, ['row'])}</List>`;
    }
    if (x < 0.9 && !v.length) return chance(0.5) ? table() : svg();
    return chance(0.5) ? `<Leaf text={${text(v)}} />` : `<Card label={${text(v)}}>${many(depth - 1, v)}</Card>`;
  }

  return `<script>
  import Leaf from './Leaf.pulse';
  import Card from './Card.pulse';
  const init = globalThis.__init;
  const [s, setS] = createSignal(init ? init.s : ${pick(["''", "'str'"])});
  const [n, setN] = createSignal(init ? init.n : ${pick([0, 1])});
  const [b, setB] = createSignal(init ? init.b : ${chance(0.5)});
  const [pick, setPick] = createSignal(init ? init.pick : 2);
  const picked = createSelector(() => pick());
  const [rows, setRows] = createSignal(init ? init.rows : [{ id: 1, label: 'one', open: true, tags: ['a', 'b'] }, { id: 2, label: 'two', open: false, tags: [] }, { id: 3, label: '', open: true, tags: ['c'] }]);
  const api = (globalThis.__api = { rows: () => rows(), setRows: (v) => setRows(v), state: () => ({ 's': s(), 'n': n(), 'b': b(), 'pick': pick(), 'rows': rows() }) });
</script>
<main>${many(3, [])}${node(4, [])}${node(4, [])}</main>`;
}

/** The page as a reader sees it: text, elements and attributes, without hosts and markers. */
function view(node: Node): string {
  return Array.from(node.childNodes).map((child) => {
    if (child.nodeType === 3) return (child as Text).data;
    if (child.nodeType !== 1) return '';
    const el = child as Element, tag = el.tagName.toLowerCase();
    if (tag === 'pulse-list' || tag === 'pulse-show' || tag === 'slot') return view(el);
    const attributes = Array.from(el.attributes).filter((a) => !a.name.startsWith('data-')).map((a) => ` ${a.name}=${a.value}`).sort();
    return `<${tag}${attributes.join('')}>${view(el)}</${tag}>`;
  }).join('');
}

test(`${PROGRAMS} random components hydrate to what the browser would render`, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-fuzz-'));
  const counter = '<script>const [k, setK] = createSignal(0);</script>';
  fs.writeFileSync(`${dir}/Leaf.pulse`, `${counter}<i class="own" onClick={() => setK(k() + 1)}>{props.text}:{k}</i>`);
  fs.writeFileSync(`${dir}/Card.pulse`, `${counter}<div><em class="own" onClick={() => setK(k() + 1)}>{props.label}{k}</em><Show when={k() % 2 === 0}><slot>none</slot></Show></div>`);
  const g = globalThis as any;
  try {
    for (let seed = 1; seed <= PROGRAMS; seed++) {
      const next = random(seed), source = component(next);
      fs.writeFileSync(`${dir}/Page.pulse`, source);
      const compiler = new ComponentCompiler(createDefaultConfig({ root: dir } as any), new ScriptParser(), new TemplateTransformer({ extractStyles: true }));
      const built = await Bun.build({ entrypoints: [`${dir}/Page.pulse`], target: 'bun', plugins: [sokudoPlugin(compiler)] });
      fs.writeFileSync(`${dir}/${seed}.mjs`, await built.outputs[0].text());
      const Page = (await import(`${dir}/${seed}.mjs`)).default;
      const steps = Array.from({ length: 8 }, () => [pickStep(next()), Math.floor(next() * 1000)] as const);

      const run = (hydrate: boolean) => {
        const app = document.createElement('div');
        document.body.replaceChildren(app);
        if (hydrate) {
          g.__SOKUDO_SSR__ = true;
          const server = document.createElement('div');
          try { server.append(Page({})); } finally { g.__SOKUDO_SSR__ = false; }
          app.innerHTML = server.innerHTML;
          const nodes = Array.from(app.querySelectorAll('*'));
          Page({ _hydrationNode: app.firstElementChild });
          expect(nodes.every((n) => n.isConnected)).toBe(true);
        } else app.append(Page({}));
        const seen = [view(app)];
        let ownState = false;
        for (const [step, x] of steps) {
          const rows = g.__api.rows();
          if (step === 'add') g.__api.setRows([...rows, { id: 10 + rows.length + x, label: 'new', open: true, tags: ['n'] }]);
          else if (step === 'remove') g.__api.setRows(rows.slice(1));
          else if (step === 'edit') g.__api.setRows(edit(rows, x));
          else if (step === 'reverse') g.__api.setRows([...rows].reverse());
          else {
            const targets = app.querySelectorAll<HTMLElement>('[data-on-click]');
            const target = targets[x % targets.length];
            ownState ||= !!target?.closest('.own');
            target?.dispatchEvent(new Event('click', { bubbles: true }));
          }
          seen.push(view(app));
          if (ownState) continue; // A component's own counter is not in the data.
          const api = g.__api;
          g.__init = api.state();
          const fresh = document.createElement('div');
          fresh.append(Page({}));
          g.__init = undefined;
          g.__api = api;
          expect({ seed, step, source, page: seen.at(-1) }).toEqual({ seed, step, source, page: view(fresh) });
        }
        return seen;
      };
      expect({ seed, source, seen: run(true) }).toEqual({ seed, source, seen: run(false) });
    }
  } finally {
    document.body.innerHTML = '';
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);

const pickStep = (x: number) => (x < 0.45 ? 'click' : x < 0.55 ? 'add' : x < 0.65 ? 'remove' : x < 0.9 ? 'edit' : 'reverse');

/** Replace some rows by changed copies, and sometimes add, remove or move others in the same update. */
function edit(rows: any[], x: number): any[] {
  const next = rows.map((row, i) => ((x >> i) & 1 ? {
    ...row, label: row.label + x, open: x % 3 ? row.open : !row.open, tags: x % 5 ? row.tags : [...row.tags.slice(1), 'e' + x, 'a'],
  } : row));
  if (x % 4 === 1) next.splice(x % (next.length + 1), 0, { id: 1000 + x, label: 'in', open: x % 2 === 0, tags: ['z', 'z'] });
  if (x % 4 === 2) next.splice(x % (next.length || 1), 1);
  if (x % 7 === 3) next.push(...next.splice(0, 2));
  return next;
}
