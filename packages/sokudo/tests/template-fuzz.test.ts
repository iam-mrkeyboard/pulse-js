/**
 * Random components: a page rendered on the server and hydrated must look the same as one
 * rendered in the browser, at first and after every click and update. After each update it
 * must also look like a page rendered from scratch with the same data, and like the same page with
 * every if and else written as a <Show> of its own.
 */
import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ComponentCompiler } from '../src/server/component-compiler';
import { sokudoPlugin } from '../src/server/sokudo-plugin';
import { createDefaultConfig } from '../src/bundler/types';

const PROGRAMS = Number(process.env.FUZZ) || 120;

/** Components with one element, several nodes, only a component, a List or text, and ones that fit in a table or <svg>. */
const counter = '<script>const [k, setK] = createSignal(0);</script>', own = 'class="own" onClick={() => setK(k() + 1)}';
const COMPONENTS: Record<string, string> = {
  Leaf: `${counter}<i ${own}>{props.text}:{k}</i>`,
  Card: `${counter}<div><em ${own}>{props.label}{k}</em><Show when={k() % 2 === 0}><slot>none</slot></Show></div>`,
  Pair: `${counter}{props.text}<i ${own}>{k}</i><Show when={k() % 2 === 0} fallback={'odd' + k()}><b>{props.text}</b>{k}</Show>`,
  Only: "<script>import Pair from './Pair.pulse';</script><Pair text={props.text} />",
  Frame: `${counter}<slot>none</slot><u ${own}>{k}</u>{props.label}`,
  Pass: '{props.children}',
  Items: `<script>import Leaf from './Leaf.pulse'; import Pair from './Pair.pulse';</script><List each={props.items} as="it"><Show when={it !== 'b'}><Pair text={it} /></Show><Leaf text={it} /></List>`,
  Tree: `<script>import Tree from './Tree.pulse'; ${counter.slice(8, -9)}</script><i ${own}>{props.depth}{k}</i><Show when={props.depth > 0}><Tree depth={props.depth - 1} /></Show>`,
  Cells: `${counter}<td>{props.text}</td><td ${own}>{k}</td>`,
  Line: "<script>import Cells from './Cells.pulse';</script><tr><Cells text={props.text} /><slot /></tr>",
  Lines: "<script>import Line from './Line.pulse';</script><Line text={props.text} /><Show when={props.text}><Line text={props.text}><td>+</td></Line></Show>",
  Dots: `${counter}<circle r={props.r} ${own}/><text>{props.r}{k}</text>`,
};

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

function component(next: () => number, conditions: 'else' | 'show'): string {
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
  /** One to three elements with if, else if and else. `make` writes one, with those attributes. */
  const chain = (v: Vars, make: (attributes: string) => string) => {
    const tests = Array.from({ length: 1 + Math.floor(next() * 3) }, () => when(v)), last = tests.length - 1;
    const endsWithElse = last > 0 && chance(0.6), gap = pick(['', ' ', '\n', '<!-- or -->']);
    return tests.map((test, i) => {
      const isElse = i === last && endsWithElse;
      if (conditions === 'else') return make(`${i ? ' else' : ''}${isElse ? '' : ` if={${test}}`}`);
      return `<Show when={${[...tests.slice(0, i).map((t) => `!(${t})`), ...(isElse ? [] : [`(${test})`])].join(' && ')}}>${make('')}</Show>`;
    }).join(conditions === 'else' ? gap : '');
  };
  const many = (depth: number, v: Vars) => Array.from({ length: 1 + Math.floor(next() * 3) }, () => node(depth, v)).join('');
  const box = (depth: number, v: Vars, condition = '') => `<div${condition}${attrs(v)}>${many(depth - 1, v)}</div>`;
  const cell = (v: Vars) => (chance(0.2) ? chain(v, (condition) => `<td${condition}${attrs(v)}>{${text(v)}}</td>`) : chance(0.3) ? `<Show when={${when(v)}}><td>{${text(v)}}</td></Show>` : `<td${attrs(v)}>{${text(v)}}</td>`);
  const line = (v: Vars) => (chance(0.5) ? `<tr${attrs(v)}>${cell(v)}${chance(0.3) ? `<Cells text={${text(v)}} />` : cell(v)}</tr>`
    : chance(0.5) ? `<Line text={${text(v)}}>${cell(v)}</Line>` : `<Lines text={${text(v)}} />`);
  const table = () => `<table><tbody>${chance(0.5) ? `<tr${attrs([])}>${cell([])}</tr>` : ''}<Show when={${when([])}}><List each={rows} as="row"${
    chance(0.7) ? ' key="id"' : ''}>${line(['row'])}${chance(0.3) ? line(['row']) : ''}${chance(0.3) ? chain(['row'], (condition) => `<tr${condition}>${cell(['row'])}</tr>`) : ''}</List></Show>${chance(0.5) ? '<tr><td>{s}</td></tr>' : ''}</tbody></table>`;

  const shape = (v: Vars) => (chance(0.7) ? `<g${attrs(v)}><text>{${text(v)}}</text><circle r={n() + 1}/></g>` : '<Dots r={n() + 1} />');
  const svg = () => `<svg>${shape([])}${chance(0.4) ? chain([], (condition) => `<circle${condition} r={n() + 1}/>`) : ''}<List each={rows} as="row" key="id">${chance(0.5) ? shape(['row']) : `<Show when={${when(['row'])}}>${shape(['row'])}</Show>`}</List><Show when={${
    when([])}}>${shape([])}<path d="M0 0"/></Show><foreignObject>${node(1, [])}</foreignObject></svg>`;

  function node(depth: number, v: Vars): string {
    const x = next();
    if (depth <= 0 || x < 0.15) return pick(['alpha', ' beta ', 'x &amp; y']);
    if (x < 0.4) return `{${text(v)}}`;
    if (x < 0.55) return box(depth, v);
    if (x < 0.62) return chain(v, (condition) => (chance(0.7) ? box(depth, v, condition) : `<${pick(['Leaf', 'Pair', 'Only'])}${condition} text={${text(v)}} />`));
    if (x < 0.72) return `<Show when={${when(v)}}${chance(0.5) ? ` fallback={${text(v)}}` : ''}>${many(depth - 1, v)}</Show>`;
    if (x < 0.85 && !v.includes('tag')) {
      return v.includes('row') ? `<List each={row.tags} as="tag">${box(depth - 1, [...v, 'tag'])}</List>`
        : `<List each={rows} as="row"${chance(0.7) ? ' key="id"' : ''}>${chance(0.5) ? box(depth, ['row']) : many(depth, ['row'])}</List>`;
    }
    if (x < 0.9 && !v.length) return chance(0.5) ? table() : svg();
    return pick([
      () => `<${pick(['Leaf', 'Pair', 'Only'])} text={${text(v)}} />`,
      () => `<${pick(['Card', 'Frame', 'Pass'])} label={${text(v)}}>${many(depth - 1, v)}</${''}>`,
      () => (chance(0.5) ? `<Items items={${v.includes('row') ? 'row.tags' : 'rows().map((r) => r.label)'}} />` : '<Tree depth={n() % 3} />'),
    ])().replace(/^<(\w+)(.*)<\/>$/s, '<$1$2</$1>');
  }

  return `<script>
  ${Object.keys(COMPONENTS).map((name) => `import ${name} from './${name}.pulse';`).join(' ')}
  const init = globalThis.__init;
  const [s, setS] = createSignal(init ? init.s : ${pick(["''", "'str'"])});
  const [n, setN] = createSignal(init ? init.n : ${pick([0, 1])});
  const [b, setB] = createSignal(init ? init.b : ${chance(0.5)});
  const [pick, setPick] = createSignal(init ? init.pick : 2);
  const picked = createSelector(() => pick());
  const [rows, setRows] = createSignal(init ? init.rows : [{ id: 1, label: 'one', open: true, tags: ['a', 'b'] }, { id: 2, label: 'two', open: false, tags: [] }, { id: 3, label: '', open: true, tags: ['c'] }]);
  const api = (globalThis.__api = { rows: () => rows(), setRows: (v) => setRows(v), state: () => ({ 's': s(), 'n': n(), 'b': b(), 'pick': pick(), 'rows': rows() }) });
</script>
${((html) => (chance(0.5) ? `<main>${html}</main>` : html))(many(3, []) + node(4, []) + node(4, []))}`;
}

/** The page as a reader sees it: text, elements and attributes, without comments. */
function view(node: Node): string {
  return Array.from(node.childNodes).map((child) => {
    if (child.nodeType === 3) return (child as Text).data;
    if (child.nodeType !== 1) return '';
    const el = child as Element, tag = el.tagName.toLowerCase();
    const attributes = Array.from(el.attributes).filter((a) => !a.name.startsWith('data-')).map((a) => ` ${a.name}=${a.value}`).sort();
    return `<${tag}${attributes.join('')}>${view(el)}</${tag}>`;
  }).join('');
}

test(`${PROGRAMS} random components hydrate to what the browser would render`, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-fuzz-'));
  for (const [name, source] of Object.entries(COMPONENTS)) fs.writeFileSync(`${dir}/${name}.pulse`, source);
  const g = globalThis as any, { error, warn } = console;
  // A part that fails looks the same everywhere, so what is reported counts too.
  let reported: string[] = [], chains = 0;
  console.error = console.warn = (...args: any[]) => { reported.push(args.map((a) => a?.stack || String(a)).join(' ').slice(0, 400)); };
  try {
    for (let seed = 1; seed <= PROGRAMS; seed++) {
      const next = random(seed), source = component(next, 'else'), shows = component(random(seed), 'show');
      const load = async (code: string, name: string) => {
        fs.writeFileSync(`${dir}/${name}.pulse`, code);
        const compiler = new ComponentCompiler(createDefaultConfig({ root: dir }));
        const built = await Bun.build({ entrypoints: [`${dir}/${name}.pulse`], target: 'bun', plugins: [sokudoPlugin(compiler)] });
        fs.writeFileSync(`${dir}/${name}.mjs`, await built.outputs[0].text());
        return (await import(`${dir}/${name}.mjs`)).default;
      };
      const Page = await load(source, `Page${seed}`);
      const steps = Array.from({ length: 8 }, () => [pickStep(next()), Math.floor(next() * 1000)] as const);

      const run = (hydrate: boolean, Page: any) => {
        const app = document.createElement('div');
        document.body.replaceChildren(app);
        if (hydrate) {
          g.__SOKUDO_SSR__ = true;
          const server = document.createElement('div');
          try { server.append(Page({})); } finally { g.__SOKUDO_SSR__ = false; }
          app.innerHTML = server.innerHTML;
          const nodes: Node[] = [];
          const collect = (node: Node) => { if (node.nodeType !== 3) nodes.push(node); node.childNodes.forEach(collect); };
          collect(app);
          Page({ _hydrationNode: app.firstChild });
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
      reported = [];
      const seen = run(true, Page);
      expect({ seed, source, seen }).toEqual({ seed, source, seen: run(false, Page) });
      if (shows !== source) {
        // A <Show> can be a word in a sentence, so a space next to it stays. Next to a <div if> it goes.
        const written = (pages: string[]) => pages.map((page) => page.replace(/\s+/g, ''));
        expect({ seed, source, seen: written(seen) }).toEqual({ seed, source, seen: written(run(false, await load(shows, `Shows${seed}`))) });
        chains++;
      }
      expect({ seed, source, reported }).toEqual({ seed, source, reported: [] });
    }
    if (PROGRAMS >= 100) expect(chains).toBeGreaterThan(PROGRAMS / 4);
  } finally {
    Object.assign(console, { error, warn });
    document.body.innerHTML = '';
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 600_000);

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
