/**
 * A component, a List, a Show and a <slot> add no element of their own to the page. What is
 * not exactly one element is marked by two comments (runtime/ranges.ts).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import { SokudoBundler } from '../src/bundler/index';
import { createRoot, createSignal } from '../src/runtime/core';
import { List } from '../src/runtime/primitives/list';
import { around, moveRange, rangeEnd } from '../src/runtime/ranges';
import { buildFixture, $, type Fixture } from './helpers/fixture';

const all = (selector: string) => Array.from(document.querySelectorAll(selector)) as HTMLElement[];
const texts = (selector: string) => all(selector).map((el) => el.textContent);
const click = (selector: string, at = 0) => all(selector)[at].click();
const markup = (html: string) => html.replace(/ data-[\w-]+="[^"]*"/g, '');
const bare = (html: string) => markup(html).replace(/<!--.*?-->/g, '');

const count = '<script>const [n, setN] = createSignal(0);</script>';
const parts = {
  Row: `${count}<tr class="row"><slot /><Cells text={props.text} /></tr>`.replace('<script>', "<script>import Cells from './Cells.pulse'; "),
  Cells: `${count}<td class="name">{props.text}</td><td class="n" onClick={() => setN(n() + 1)}>{n}</td>`,
  Item: `${count}<li class="item" onClick={() => setN(n() + 1)}>{props.text}{n}</li>`,
  Choice: '<option value={props.text}>{props.text}</option>',
  Term: '<dt>{props.text}</dt><dd>{props.children}</dd>',
  Dot: '<circle cx={props.x} r="1"/><text>{props.x}</text>',
  Body: '<tbody class="body"><slot /></tbody>',
  Chart: '<svg class="chart"><slot /></svg>',
  Both: `${count}<b class="both" onClick={() => setN(n() + 1)}>{props.text}</b><i class="count" onClick={() => setN(n() + 10)}>{n}</i>`,
  Outer: "<script>import Both from './Both.pulse';</script><Both text={props.text} />",
  Tree: "<script>import Tree from './Tree.pulse';</script><b class=\"level\">{props.depth}</b><Show when={props.depth > 0}><Tree depth={props.depth - 1} /></Show>",
  Nothing: '',
};

let fx: Fixture;
beforeAll(async () => {
  const use = (...names: string[]) => names.map((name) => `import ${name} from '../components/${name}.pulse';`).join(' ');
  fx = await buildFixture({
    ...Object.fromEntries(Object.entries(parts).map(([name, source]) => [`src/components/${name}.pulse`, source])),
    'src/pages/parents.pulse': `<script>${use('Row', 'Item', 'Choice', 'Term', 'Dot', 'Body', 'Chart')}
  const [names, setNames] = createSignal(['a', 'b']);
</script>
<table><Body><Row text="first"><th>{names().length}</th></Row><List each={names} as="name"><Row text={name} /></List></Body></table>
<ul><List each={names} as="name"><Item text={name} /></List><Item text="last" /></ul>
<select><Choice text="x" /><List each={names} as="name"><Choice text={name} /></List></select>
<dl><List each={names} as="name"><Term text={name}>about {name}</Term></List></dl>
<svg class="own"><List each={names} as="name"><Dot x={name} /></List></svg>
<Chart><circle r="2"/><Dot x="c" /></Chart>
<button class="add" onClick={() => setNames(['c', ...names()])}>add</button>
<button class="turn" onClick={() => setNames([...names()].reverse())}>turn</button>
<button class="drop" onClick={() => setNames(names().slice(1))}>drop</button>`,
    'src/pages/events.pulse': `<script>${use('Both', 'Outer', 'Tree', 'Nothing')}
  const [log, setLog] = createSignal('');
  const [show, setShow] = createSignal(true);
</script>
<p class="log">{log}</p><Outer text="one" /><Both text="two" /><Nothing /><Show when={show}><Both text="three" /><Tree depth={2} /></Show>
<List each={['r', 's']} as="row"><u class="u" onClick={() => setLog(log() + row + index)}>{row}</u><s class="s" onClick={() => setLog(log() + index + row)}>{row}</s></List>
<button class="toggle" onClick={() => setShow(!show())}>toggle</button><!--[if IE]><p>old</p><![endif]--><em>end</em>`,
  });
}, 60_000);
afterAll(() => fx?.cleanup());

describe('markup', () => {
  test('a component with one element is that element', () => {
    expect(markup(fx.app('parents'))).toContain('<li class="item">last<!---->0</li></ul>');
  });

  test('no elements, classes or attributes are added', () => {
    for (const page of ['parents', 'events']) {
      const app = fx.app(page);
      expect(app).not.toMatch(/sokudo|<slot|display/i);
      expect(app.match(/<!--(\[1?|\]|)-->/g)!.length).toBe(app.match(/<!--/g)!.length);
    }
    // A comment that a template has itself could look like a marker.
    expect(fx.app('events')).not.toContain('[if');
    expect(fx.html('events')).not.toContain('stylesheet');
  });

  test('nothing the build writes says pulse', () => {
    const files = [...new Bun.Glob('**/*.{html,js,css,json}').scanSync(fx.dist)];
    expect(files.length).toBeGreaterThan(4);
    for (const file of files) expect(fs.readFileSync(`${fx.dist}/${file}`, 'utf8').match(/.{0,40}(?<!\.)pulse.{0,20}/i)).toBeNull();
  });

  test('only handlers that can be in a range look for one', () => {
    expect(fx.app('parents')).toMatch(/<li class="item" data-on-click="\w+:0"/);
    expect(fx.app('parents')).toMatch(/<td class="n" data-on-click="\w+:0\["/);
  });

  test('table parts, list items, options, terms and shapes can be components', () => {
    const app = bare(fx.app('parents'));
    expect(app).toContain('<table><tbody class="body"><tr class="row"><th>2</th><td class="name">first</td><td class="n">0</td></tr><tr class="row"><td class="name">a</td>');
    expect(app).toContain('<select><option value="x">x</option><option value="a">a</option><option value="b">b</option></select>');
    expect(app).toContain('<dl><dt>a</dt><dd>about a</dd><dt>b</dt><dd>about b</dd></dl>');
    expect(app).toContain('<svg class="own"><circle r="1" cx="a"></circle><text>a</text>');
  });
});

describe('in the browser', () => {
  test('rows of several nodes are added, moved and removed as a whole, and keep their nodes', async () => {
    const { errors, replaceWith } = await fx.hydrate('parents');
    expect({ errors, replaceWith }).toEqual({ errors: [], replaceWith: 0 });
    expect(all('.chart *, .own *').every((el) => el.namespaceURI === 'http://www.w3.org/2000/svg')).toBe(true);

    click('.n', 2); // Row b
    click('.item', 1);
    const terms = all('dt'), dots = all('.own text');
    click('.turn');
    expect(texts('.name')).toEqual(['first', 'b', 'a']);
    expect(texts('.n')).toEqual(['0', '1', '0']);
    expect(texts('.item')).toEqual(['b1', 'a0', 'last0']);
    expect(all('dt')).toEqual([...terms].reverse());
    expect(texts('dt, dd')).toEqual(['b', 'about b', 'a', 'about a']);
    expect(all('.own text')).toEqual([...dots].reverse());

    click('.add');
    expect(texts('dt, dd')).toEqual(['c', 'about c', 'b', 'about b', 'a', 'about a']);
    expect(texts('option')).toEqual(['x', 'c', 'b', 'a']);
    expect(texts('.own text')).toEqual(['c', 'b', 'a']);
    expect(all('.own circle').every((el) => el.namespaceURI === 'http://www.w3.org/2000/svg')).toBe(true);
    expect(texts('.name')).toEqual(['first', 'c', 'b', 'a']);
    expect($('th')!.textContent).toBe('3');

    click('.drop');
    click('.drop');
    expect(texts('dt, dd')).toEqual(['a', 'about a']);
    click('.drop');
    expect($('dl')!.innerHTML).toBe('<!--[--><!--]-->');
    expect(texts('.name')).toEqual(['first']);
    click('.add');
    expect(texts('.item')).toEqual(['c0', 'last0']);
  });

  test('events find the component and row around them', async () => {
    expect(await fx.hydrate('events')).toEqual({ errors: [], replaceWith: 0 });
    click('.both', 0); click('.count', 1); click('.both', 1); click('.count', 2);
    expect(texts('.count')).toEqual(['1', '11', '10']);
    click('.u', 1); click('.s', 0);
    expect($('.log')!.textContent).toBe('s10r');

    expect(texts('.level')).toEqual(['2', '1', '0']);
    click('.toggle');
    expect(texts('.both')).toEqual(['one', 'two']);
    expect(texts('.level')).toEqual([]);
    click('.toggle');
    expect(texts('.count')).toEqual(['1', '11', '10']);
    click('.count', 2);
    expect(texts('.count')).toEqual(['1', '11', '20']);
    expect($('em')!.textContent).toBe('end');
  });
});

describe('ranges', () => {
  const holder = (html: string) => {
    const el = document.createElement('div');
    el.innerHTML = html;
    return el;
  };

  test('the end is the matching comment, and an element is its own end', () => {
    const { childNodes } = holder('<!--[--><!--[1--><b></b><!--]--><!----><!--]--><i></i>');
    expect(rangeEnd(childNodes[0])).toBe(childNodes[5]);
    expect(rangeEnd(childNodes[1])).toBe(childNodes[3]);
    expect(rangeEnd(childNodes[2])).toBe(childNodes[2]);
    expect(rangeEnd(childNodes[4])).toBe(childNodes[4]);
  });

  test('around a node is the range it is in, then its parent', () => {
    const el = holder('<!--[--><!--[--><b></b><!--]--><i></i><!--]--><u></u>'), [outer, inner, b, , i, , u] = Array.from(el.childNodes);
    expect([b, inner, i, outer, u].map(around)).toEqual([inner, outer, outer, el, el]);
  });

  test('a range moves in order', () => {
    const el = holder('<i></i><!--[--><b></b>x<!--]-->');
    moveRange(el.childNodes[1], el.childNodes[4], el, el.firstChild);
    expect(el.innerHTML).toBe('<!--[--><b></b>x<!--]--><i></i>');
    moveRange(el.firstChild!, rangeEnd(el.firstChild!));
    expect(el.innerHTML).toBe('<i></i>');
  });

  test('a row that fails leaves the nodes after it alone', () => {
    const el = holder('<!--[--><!--]--><p>after</p>'), { error } = console;
    console.error = () => {};
    const [items, setItems] = createSignal(['bad', 'good']);
    createRoot(() => List({
      start: el.childNodes[0], end: el.childNodes[1], each: items, adopt: true,
      children: (item, _index, _server, row) => {
        const range = holder(`<!--[-->${item}<!--]-->`);
        row!.end = range.lastChild;
        if (item === 'bad') throw new Error('bad row');
        return range.firstChild!;
      },
    }));
    console.error = error;
    expect(el.textContent).toBe('goodafter');
    setItems(['good']);
    expect(el.innerHTML).toBe('<!--[--><!--[-->good<!--]--><!--]--><p>after</p>');
  });
});

describe('a component where HTML does not allow its element', () => {
  const build = async (page: string) => {
    const wrong = await buildFixture({ 'src/pages/index.pulse': '<p>ok</p>', 'src/components/Box.pulse': '<div>box</div>', 'src/components/Line.pulse': '<tr><td>{props.x}</td></tr>', 'src/components/Text.pulse': 'text {props.x}' });
    try {
      await Bun.write(`${wrong.root}/src/pages/index.pulse`, `<script>import Box from '../components/Box.pulse'; import Line from '../components/Line.pulse'; import Text from '../components/Text.pulse';</script>${page}`);
      return await new SokudoBundler(wrong.config).build();
    } finally { wrong.cleanup(); }
  };
  const go = '<button onClick={() => console.log(1)}>go</button>';

  test('fails the build of a page with a script', async () => {
    for (const [page, message] of [
      ['<p><Box /></p>', '<div> cannot be inside <p>. Browsers move or drop it, so the page would not match its components.'],
      ['<table><Line x="1" /></table>', '<tr> cannot be inside <table>. Write the <tbody> around it. Browsers'],
      ['<table><tbody><Text x="1" /></tbody></table>', 'the text "text" cannot be directly in <tbody>. Browsers'],
    ]) {
      const { success, errors } = await build(page + go);
      expect(success).toBe(false);
      expect(errors[0]).toMatchObject({ file: 'src/pages/index.pulse', message: expect.stringContaining(message) });
    }
  });

  test('warns for a page without one', async () => {
    const { success, warnings } = await build('<p><Box /></p>');
    expect(success).toBe(true);
    expect(warnings[0].message).toBe('<div> cannot be inside <p>. Browsers move or drop it.');
  });
});
