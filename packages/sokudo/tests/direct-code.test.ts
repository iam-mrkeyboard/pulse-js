/**
 * Template blocks (component root, List row, Show branch, component children) compile to
 * plain DOM code. These tests build real pages, check the server HTML, hydrate it and
 * update it, so they hold for any code the compiler emits.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { buildFixture, $, type Fixture } from './helpers/fixture';
import { ComponentCompiler } from '../src/server/component-compiler';
import { TemplateTransformer } from '../src/server/template-transformer';
import { createDefaultConfig } from '../src/bundler/types';
import { createSignal } from '../src/runtime/core';
import { Show } from '../src/runtime/primitives/show';

const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const texts = (sel: string) => all(sel).map((e) => e.textContent);

let fx: Fixture;

beforeAll(async () => {
  fx = await buildFixture({
    'src/components/Tag.pulse': `<script>
  const [hits, setHits] = createSignal(0);
</script>
<b class="tag" onClick={() => setHits(hits() + 1)}>{props.text}:{hits}</b>
`,
    'src/components/Card.pulse': `<section class="card" title={title}><h2>{title}</h2><slot>nothing</slot></section>\n`,
    'src/components/Panel.pulse': `<script>
  const [open, setOpen] = createSignal(true);
</script>
<div class="panel"><button class="flip" onClick={() => setOpen(!open())}>flip</button><Show when={open}><div class="body">{props.children}</div></Show></div>
`,
    'src/pages/rows.pulse': `<script>
  import Tag from '../components/Tag.pulse';
  const [groups, setGroups] = createSignal([
    { id: 1, name: 'fruit', open: true, tags: ['apple', 'pear'] },
    { id: 2, name: 'veg', open: false, tags: ['kale'] },
  ]);
  const [unit, setUnit] = createSignal('kg');
  const [log, setLog] = createSignal('');
</script>
<main>
  <List each={groups} as="group" key="id">
    <!-- a comment before the row's element -->
    <section class="group" data-info={[...group.tags, unit()].join('+')}>
      <h3>{index}:{group.name} ({unit})</h3>
      <Tag text={group.name + '/' + unit()} />
      <Show when={group.open} fallback={'closed ' + group.name}>
        <ul><List each={group.tags} as="tag"><li class="leaf" onClick={() => setLog(group.name + '>' + tag + '#' + index)}>{group.name}-{tag}-{unit}</li></List></ul>
      </Show>
    </section>
  </List>
  <p class="log">{log}</p>
  <button class="unit" onClick={() => setUnit('lb')}>unit</button>
  <button class="more" onClick={() => setGroups([...groups(), { id: 3, name: 'nut', open: true, tags: ['pecan'] }])}>more</button>
</main>
`,
    'src/pages/rootrow.pulse': `<script>
  import Tag from '../components/Tag.pulse';
  const [names, setNames] = createSignal(['a', 'b']);
  const [last, setLast] = createSignal('');
</script>
<main>
  <div class="tags"><List each={names} as="name"><Tag text={name} /></List></div>
  <div class="shows"><List each={names} as="name"><Show when={name !== 'b'}><u onClick={() => setLast(name)}>{name}</u></Show></List></div>
  <p class="last">{last}</p>
  <button class="more" onClick={() => setNames([...names(), 'c'])}>more</button>
</main>
`,
    'src/pages/empty.pulse': `<script>
  const [rows, setRows] = createSignal([{ id: 1, a: '', b: 'x' }]);
  const [s, setS] = createSignal('');
  const [open, setOpen] = createSignal(true);
</script>
<main>
  <List each={rows} as="r" key={r.id}><p class="r">{r.a}{s}<i>{r.b}</i>{s}</p></List>
  <div class="branch"><Show when={open}>{s}<b>end</b></Show></div>
  <button class="fill" onClick={() => setS('S')}>fill</button>
  <button class="close" onClick={() => setOpen(false)}>close</button>
</main>
`,
    'src/pages/values.pulse': `<script>
  const [v, setV] = createSignal(null);
  const [off, setOff] = createSignal(false);
  const [n, setN] = createSignal(5);
  const [rows] = createSignal([{ id: 1, user: null }, { id: 2, user: { name: 'Ada' } }]);
  const [opts, setOpts] = createSignal(['x']);
  const [pick, setPick] = createSignal('x');
  function grow() { batch(() => { setOpts(['x', 'y']); setPick('y'); }); }
</script>
<main>
  <p class={v}>[{v}]{off() && 'on'}<Show when={!off()}>{off() && 'on'}{0}{n() * 0}</Show></p>
  <input class="check" type="checkbox" checked={off} />
  <List each={rows} as="r" key={r.id}><button class="b" disabled={off()}>{r.id}<em>{r.user.name}</em></button></List>
  <select value={pick}><List each={opts} as="o"><option value={o}>{o}</option></List></select>
  <button class="undef" onClick={() => setV(undefined)}>undef</button>
  <button class="off" onClick={() => setOff(true)}>off</button>
  <button class="opts" onClick={grow}>opts</button>
</main>
`,
    'src/pages/children.pulse': `<script>
  import Card from '../components/Card.pulse';
  import Panel from '../components/Panel.pulse';
  import Tag from '../components/Tag.pulse';
  const [msg, setMsg] = createSignal('hello');
  const [items, setItems] = createSignal(['one', 'two']);
</script>
<main>
  <Card title="first"><p class="kid" onClick={() => setMsg(msg() + '!')}>{msg}</p></Card>
  <Card title={msg() + '?'} />
  <Panel><span class="inner">{msg}</span><List each={items} as="it"><i class="it">{it} {msg}</i></List><Tag text={msg} /></Panel>
  <div class="cards"><List each={items} as="it"><Card title={it}><q>{it}/{msg}</q></Card></List></div>
  <button class="add" onClick={() => setItems([...items(), 'three'])}>add</button>
</main>
`,
    'src/pages/table.pulse': `<script>
  const [rows, setRows] = createSignal([{ id: 1, n: 'a', tags: ['t'] }, { id: 2, n: 'b', tags: [] }]);
  const [on, setOn] = createSignal(true);
  const [unit, setUnit] = createSignal('kg');
</script>
<main>
  <table class="data">
    <tr class="head"><th>{unit}</th></tr>
    <Show when={on}><List each={rows} as="r" key="id">
      <tr class="tr"><Show when={on() && r.id > 1}><td class="extra">+</td></Show><td>{r.n}{unit}</td><List each={r.tags} as="row"><td onClick={() => setUnit(row + r.n)}>{row}</td></List></tr>
    </List></Show>
    <tr class="foot"><td>{unit} total</td></tr>
  </table>
  <select value={unit}><option>none</option><List each={rows} as="r" key="id"><option value={r.n}>{r.n}</option></List><option>{unit}</option></select>
  <button class="add" onClick={() => setRows([...rows(), { id: 3, n: 'c', tags: ['u', 'v'] }])}>add</button>
  <button class="on" onClick={() => setOn(!on())}>on</button>
  <button class="clear" onClick={() => setRows([])}>clear</button>
</main>
`,
    'src/pages/svg.pulse': `<script>
  const [points, setPoints] = createSignal([{ id: 1, x: 10 }, { id: 2, x: 40 }]);
  const [on, setOn] = createSignal(true);
</script>
<main>
  <svg width="100" height="50"><List each={points} as="p" key="id"><circle cx={p.x} r="5" class={p.none}></circle></List><Show when={on}><rect width={points().length * 10}></rect></Show><List each={points} as="p" key="id"><Show when={p.id > 1}><line x1={p.x}></line></Show></List><foreignObject><List each={points} as="p"><b>{p.id}</b></List></foreignObject></svg>
  <button class="add" onClick={() => setPoints([...points(), { id: 3, x: 70 }])}>add</button>
  <button class="on" onClick={() => setOn(!on())}>on</button>
</main>
`,
    'src/pages/differs.pulse': `<script>
  const [n, setN] = createSignal(1);
</script>
<main>
  <div class="a"><Show when={globalThis.__client} fallback={'server ' + n()}><b>client {n}</b></Show></div>
  <div class="b"><Show when={!globalThis.__client} fallback={'client ' + n()}><b>server {n}</b></Show></div>
  <button class="inc" onClick={() => setN(n() + 1)}>inc</button>
</main>
`,
    'src/pages/damaged.pulse': `<script>
  const [n, setN] = createSignal(1);
</script>
<main><List each={['a', 'b']} as="r"><p class="r"><i>{r}</i>{n}</p></List><button class="inc" onClick={() => setN(n() + 1)}>inc</button></main>
`,
    'src/pages/broken.pulse': `<script>
  const [n, setN] = createSignal(1);
</script>
<main><h1><i>{n}</i></h1><button class="inc" onClick={() => setN(n() + 1)}>inc</button></main>
`,
  });
}, 60_000);

afterAll(() => fx?.cleanup());

describe('List rows', () => {
  test('nested rows, Show and components read the row, the outer row and signals', async () => {
    const app = fx.app('rows');
    expect(app).toContain('data-info="apple+pear+kg"');
    expect(app.replace(/<!---->/g, '')).toContain('0:fruit (kg)');
    expect(app.replace(/<!---->/g, '')).toContain('fruit-pear-kg');
    expect(app).toContain('closed veg');

    const hyd = await fx.hydrate('rows');
    expect(hyd.errors).toEqual([]);
    expect(hyd.replaceWith).toBe(0);

    const [first, second] = all('.group');
    all('.tag')[1].click();
    $('.unit')!.click();
    expect(texts('.group h3')).toEqual(['0:fruit (lb)', '1:veg (lb)']);
    expect(texts('.tag')).toEqual(['fruit/lb:0', 'veg/lb:1']);
    expect(texts('.leaf')).toEqual(['fruit-apple-lb', 'fruit-pear-lb']);
    expect(first.getAttribute('data-info')).toBe('apple+pear+lb');
    all('.leaf')[1].click();
    expect($('.log')!.textContent).toBe('fruit>pear#1');

    $('.more')!.click();
    expect(all('.group').slice(0, 2)).toEqual([first, second]);
    expect(texts('.leaf')).toEqual(['fruit-apple-lb', 'fruit-pear-lb', 'nut-pecan-lb']);
    all('.leaf')[2].click();
    expect($('.log')!.textContent).toBe('nut>pecan#0');
  });

  test('a row can be a component or a Show', async () => {
    const hyd = await fx.hydrate('rootrow');
    expect(hyd.errors).toEqual([]);
    expect(hyd.replaceWith).toBe(0);
    $('.more')!.click();
    expect(texts('.tag')).toEqual(['a:0', 'b:0', 'c:0']);
    all('.tag')[0].click();
    all('.tag')[2].click();
    expect(texts('.tag')).toEqual(['a:1', 'b:0', 'c:1']);
    expect(texts('.shows u')).toEqual(['a', 'c']);
    all('.shows u')[1].click();
    expect($('.last')!.textContent).toBe('c');
  });

  test('text that was empty on the server appears later, in the right place', async () => {
    const hyd = await fx.hydrate('empty');
    expect(hyd.errors).toEqual([]);
    $('.fill')!.click();
    expect($('.r')!.innerHTML.replace(/<!---->/g, '')).toBe('S<i>x</i>S');
    expect($('.branch')!.textContent).toBe('Send');
    $('.close')!.click();
    expect($('.branch')!.textContent).toBe('');
  });
});

describe('values', () => {
  test('null, undefined and false render nothing, properties are set as properties, one bad binding stays alone', async () => {
    const app = fx.app('values').replace(/<!---->/g, '');
    expect(app).toContain('<p class="">[]<!--[1-->00<!--]--></p>');
    expect(app).not.toMatch(/<input[^>]*\schecked/);

    const hyd = await fx.hydrate('values');
    // {r.user.name} fails for the first row only: reported once, the rest of the row works.
    expect(hyd.errors.length).toBe(1);
    expect(hyd.errors[0]).toMatch(/null|undefined/);
    expect(texts('.b')).toEqual(['1', '2Ada']);

    $('.undef')!.click();
    expect(document.querySelector('main p')!.textContent).toBe('[]00');
    expect((all('.b')[0] as HTMLButtonElement).disabled).toBe(false);
    $('.off')!.click();
    expect((all('.b')[1] as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector('main p')!.textContent).toBe('[]on');
    $('.opts')!.click();
    expect((document.querySelector('select') as HTMLSelectElement).value).toBe('y');
  });
});

describe('component children', () => {
  test('render on the server, hydrate in place and stay live in the parent scope', async () => {
    const app = fx.app('children').replace(/<!---->/g, '');
    expect(app).toMatch(/<h2>first<\/h2><!--\[--><p class="kid"[^>]*>hello<\/p><!--\]--><\/section>/);
    expect(app).toContain('<h2>hello?</h2><!--[-->nothing<!--]--></section>');
    expect(app).toContain('<q>two/hello</q>');
    expect(app).not.toMatch(/\[object|&lt;/);

    const hyd = await fx.hydrate('children');
    expect(hyd.errors).toEqual([]);
    expect(hyd.replaceWith).toBe(0);

    const kid = $('.kid')!;
    kid.click();
    expect($('.kid')).toBe(kid);
    expect(kid.textContent).toBe('hello!');
    expect($('.inner')!.textContent).toBe('hello!');
    expect(texts('.it')).toEqual(['one hello!', 'two hello!']);
    expect($('.panel .tag')!.textContent).toBe('hello!:0');
    expect(texts('.cards q')).toEqual(['one/hello!', 'two/hello!']);
    expect(all('.card')[1].getAttribute('title')).toBe('hello!?');

    $('.add')!.click();
    expect(texts('.it')).toEqual(['one hello!', 'two hello!', 'three hello!']);
    expect(texts('.cards h2')).toEqual(['one', 'two', 'three']);

    $('.flip')!.click();
    expect($('.inner')).toBeNull();
    $('.flip')!.click();
    expect($('.inner')!.textContent).toBe('hello!');
  });
});

/** The names of the elements in the first <tag>, itself included. */
const tagsIn = (html: string, tag: string) => [...new Set(new RegExp(`<${tag}\\b.*?</${tag}>`, 's').exec(html)![0].match(/(?<=<)\w[\w-]*/g))].sort();

describe('tables and selects', () => {
  test('List and Show are marked with comments, between other rows, cells and options', async () => {
    const app = fx.app('table');
    // A browser moves an element that is not a row out of the table.
    expect(tagsIn(app, 'table')).toEqual(['table', 'tbody', 'td', 'th', 'tr']);
    expect(tagsIn(app, 'select')).toEqual(['option', 'select']);
    expect(app).toMatch(/<table class="data"><tbody><tr class="head">/);
    const hyd = await fx.hydrate('table');
    expect(hyd.errors).toEqual([]);
    expect(hyd.replaceWith).toBe(0);

    const rows = () => texts('.data tr');
    expect(rows()).toEqual(['kg', 'akgt', '+bkg', 'kg total']);
    all('.tr td')[1].click();
    expect(rows()).toEqual(['ta', 'atat', '+bta', 'ta total']);
    $('.on')!.click();
    expect(rows()).toEqual(['ta', 'ta total']);
    // A List inside a hidden Show keeps working.
    $('.add')!.click();
    $('.on')!.click();
    expect(rows()).toEqual(['ta', 'atat', '+bta', '+ctauv', 'ta total']);
    expect(texts('option')).toEqual(['none', 'a', 'b', 'c', 'ta']);
    $('.clear')!.click();
    expect(rows()).toEqual(['ta', 'ta total']);
    expect(texts('option')).toEqual(['none', 'ta']);
  });

  test('shapes are SVG elements, on the server and when added later', async () => {
    // A browser does not draw what is inside an unknown element in <svg>.
    expect(tagsIn(fx.app('svg').replace(/<foreignObject>.*?<\/foreignObject>/s, ''), 'svg')).toEqual(['circle', 'line', 'rect', 'svg']);
    const hyd = await fx.hydrate('svg');
    expect(hyd.errors).toEqual([]);
    const shapes = () => all('circle, rect, line').map((e) => `${e.localName} ${e.namespaceURI!.split('/').pop()} ${e.getAttribute('cx') || e.getAttribute('width') || e.getAttribute('x1')}`);
    expect(shapes()).toEqual(['circle svg 10', 'circle svg 40', 'rect svg 20', 'line svg 40']);
    $('.add')!.click();
    $('.on')!.click();
    $('.on')!.click();
    expect(shapes()).toEqual(['circle svg 10', 'circle svg 40', 'circle svg 70', 'rect svg 30', 'line svg 40', 'line svg 70']);
    expect(texts('foreignObject b')).toEqual(['1', '2', '3']);
  });

  test('markup a browser would rearrange fails the build', async () => {
    const compiler = new ComponentCompiler(createDefaultConfig({}), new TemplateTransformer());
    const compile = (template: string) => compiler.compile('X.pulse', `<script>const [n, setN] = createSignal(1);</script>${template}`);
    for (const [template, message] of [
      ['<p>{n}<div>x</div></p>', '<div> cannot be inside <p>'],
      ['<p><Show when={n}><ul><li>x</li></ul></Show></p>', '<ul> cannot be inside <p>'],
      ['<table><tbody>{n}</tbody></table>', '{n} cannot be directly in <tbody>'],
      ['<a><b><a>{n}</a></b></a>', '<a> cannot be inside <a>'],
      ['<svg><g><p>{n}</p></g></svg>', '<p> cannot be inside <svg>'],
      ['<ul><li>{n}<b><li>x</li></b></li></ul>', '<li> cannot be inside <li>'],
      ['<dl><dt>{n}<b><dd>x</dd></b></dt></dl>', '<dd> cannot be inside <dt>'],
      ['<form><div><form>{n}</form></div></form>', '<form> cannot be inside <form>'],
      ['<button><b><button>{n}</button></b></button>', '<button> cannot be inside <button>'],
      ['<h1><h2>{n}</h2></h1>', '<h2> cannot be inside <h1>'],
    ]) await expect(compile(template)).rejects.toThrow(message);
    for (const template of ['<p><button><div>{n}</div></button></p>', '<ul><li>{n}<ul><li>x</li></ul></li></ul>', '<table><tr><td><p>{n}</p></td></tr></table>']) {
      expect(await compile(template)).toContain('export default');
    }
  });
});

describe('when the server page differs', () => {
  test('a Show the server rendered the other way is rendered again', async () => {
    expect(fx.app('differs')).toContain('server 1');
    (globalThis as any).__client = true;
    try {
      const hyd = await fx.hydrate('differs');
      expect(hyd.errors).toEqual([]);
      expect([$('.a')!.textContent, $('.b')!.textContent]).toEqual(['client 1', 'client 1']);
      $('.inc')!.click();
      expect([$('.a')!.textContent, $('.b')!.textContent]).toEqual(['client 2', 'client 2']);
    } finally {
      delete (globalThis as any).__client;
    }
  });

  test('a row or a page with missing nodes is built again', async () => {
    const { app } = fx;
    try {
      fx.app = (page) => app(page).replace('<i>b</i>1', '');
      const row = await fx.hydrate('damaged');
      expect(row.errors.join()).toContain('Error in a <List> row');
      $('.inc')!.click();
      expect(texts('.r')).toEqual(['a2', 'b2']);

      fx.app = (page) => app(page).replace('<i>1</i>', '');
      const page = await fx.hydrate('broken');
      expect(page.errors.join()).toContain('Error in <broken>');
      $('.inc')!.click();
      expect(texts('h1')).toEqual(['2']);
    } finally {
      fx.app = app;
    }
  });
});

test('a Show whose content failed tries again at the next change', () => {
  const [value, setValue] = createSignal(1);
  const host = document.createElement('div'), logged: unknown[][] = [], error = console.error;
  console.error = (...args) => { logged.push(args); };
  try {
    host.append(Show({ when: () => value(), children: () => {
      if (value() < 3) throw new Error(`not yet ${value()}`);
      return document.createTextNode('ready');
    } }));
    expect(host.textContent).toBe('');
    setValue(2);
    expect(logged.map(([where, reason]) => `${where} ${(reason as Error).message}`)).toEqual(['[Sokudo] Error in if or <Show>: not yet 1', '[Sokudo] Error in if or <Show>: not yet 2']);
    setValue(3);
    expect(host.textContent).toBe('ready');
  } finally {
    console.error = error;
  }
});

test('Show leaves its nodes alone while the condition stays true', () => {
  const [value, setValue] = createSignal(1);
  const host = document.createElement('div');
  let calls = 0;
  host.append(Show({ when: () => value(), children: () => { calls++; return document.createElement('input'); } }));
  const moved: number[] = [];
  const { insertBefore } = host;
  host.insertBefore = ((node: Node, ref: Node) => { moved.push(1); return insertBefore.call(host, node, ref); }) as any;
  setValue(2);
  setValue(3);
  expect(moved).toEqual([]);
  expect(calls).toBe(1);
});
