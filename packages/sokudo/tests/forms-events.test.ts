/** Attributes, form fields and events, in a page that was built, rendered on the server and hydrated. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ComponentCompiler } from '../src/server/component-compiler';
import { TemplateTransformer } from '../src/server/template-transformer';
import { createDefaultConfig } from '../src/bundler/types';
import { buildFixture, $, type Fixture } from './helpers/fixture';

let fx: Fixture;
const api = () => (globalThis as any).__api;
const markup = (selector: string) => { const el = $(selector)!.cloneNode() as HTMLElement; return el.outerHTML.replace(/ data-on-\w+="[^"]*"/g, ''); };
const type = (selector: string, value: string) => {
  const el = $(selector) as HTMLInputElement;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

beforeAll(async () => {
  fx = await buildFixture({
    'src/components/Card.pulse': `<div class="card" style={props.style}><b class={props.class}>{props.label}</b></div>`,
    // No script: {name} means {props.name}.
    'src/components/Plain.pulse': `<a class="plain" href={url} hidden={off} aria-pressed={off}>[{off}{label}{props.label + '!'}]</a><List each={items} as="item"><i class="item">{item}</i></List><button class="first">1</button><button class="second" onClick={onPick}>2</button>`,
    'src/pages/plain.pulse': `<script>
  import Plain from '../components/Plain.pulse';
  const [label, setLabel] = createSignal('a');
  const [picked, setPicked] = createSignal(0);
  const pick = () => setPicked(picked() + 1);
</script>
<main><Plain url="javascript:alert(1)" off={false} label={label()} items={['x', label()]} onPick={() => { pick(); setLabel('b'); }} /><p class="picked">{picked}</p></main>`,
    'src/pages/attributes.pulse': `<script>
  import Card from '../components/Card.pulse';
  const [on, setOn] = createSignal(false);
  const [text, setText] = createSignal(null);
  const [link, setLink] = createSignal(' java\\nscript:alert(1)');
  const [rows, setRows] = createSignal([{ id: 1, url: 'JavaScript:alert(1)', on: false }]);
  const api = (globalThis.__api = { setOn: (v) => setOn(v), setText: (v) => setText(v), setLink: (v) => setLink(v), setRows: (v) => setRows(v) });
</script>
<main>
  <button class="flags" disabled={on} hidden={on} title={text} aria-pressed={on} data-on={on} draggable={on}></button>
  <i id="cls" class={on() && 'lit'}></i>
  <a class="link" href={link}>link</a><form class="form" action={link}></form><img class="img" src={text} />
  <Card label="card" style="color: red" class="inner" />
  <ul><List each={rows} as="r" key="id"><li><a class="row" href={r.url} hidden={r.on}>x</a></li></List></ul>
</main>`,
    'src/pages/kept.pulse': `<script>
  const [value, setValue] = createSignal('server');
  const [on, setOn] = createSignal(true);
  globalThis.__api = { change: () => { setValue('new'); setOn(false); } };
</script>
<main><input class="kept" value={value} /><input class="kept-check" type="checkbox" checked={on} /></main>
`,
    'src/pages/fields.pulse': `<script>
  const [s, setS] = createSignal('b');
  const [num, changeNumber] = createSignal(1);
  const [level, setLevel] = createSignal(20);
  const [on, setOn] = createSignal(true);
  const [note, setNote] = createSignal('\\nfirst "line"\\n<b>');
  const [only] = createSignal('read');
  const [options, setOptions] = createSignal(['a', 'b']);
  const [log, setLog] = createSignal('');
  const api = (globalThis.__api = { s: () => s(), setS: (v) => setS(v), num: () => num(), setNum: (v) => changeNumber(v), level: () => level(), on: () => on(), setOn: (v) => setOn(v), setOptions: (v) => setOptions(v) });
</script>
<main>
  <input class="text" bind:value={s} /><input class="one-way" value={s} />
  <textarea class="area" bind:value={note}></textarea>
  <select class="select" bind:value={s}><List each={options} as="o"><option value={o}>{o}</option></List></select>
  <select class="picked"><option value="a" selected={s() === 'a'}>a</option><option value="b" selected={s() === 'b'}>b</option></select>
  <input class="num" type="number" bind:value={num} /><input class="range" type="range" bind:value={level} />
  <input class="check" type="checkbox" bind:checked={on} /><input class="check-one-way" type="checkbox" checked={on} />
  <input class="both" bind:value={s} onInput={() => setLog(log() + s())} />
  <input class="only" bind:value={only} />
  <video class="video" muted={on}></video><progress class="progress" value={num} max="10"></progress>
  <input class="static" type="range" /><input class="static-text" value="as written" />
  <p class="log">{log}</p><p class="s">{s}</p>
</main>`,
    'src/pages/events.pulse': `<script>
  const [log, setLog] = createSignal([]);
  const [rows, setRows] = createSignal([1, 2]);
  const add = (v) => setLog([...log(), v]);
  const api = (globalThis.__api = { take: () => { const l = log(); setLog([]); return l; } });
</script>
<main onClick={(e) => add('main ' + e.currentTarget.tagName)}>
  <div class="outer" data-id="o" onClick={(e) => add('outer ' + e.currentTarget.dataset.id)} onMouseEnter={() => add('enter')} onFocus={() => add('outer focus')}>
    <button class="inner" data-id="i" onClick={(e) => add('inner ' + e.currentTarget.dataset.id + ' ' + e.target.className)}><i class="deep">x</i></button>
    <button class="stop" onClick={(e) => { e.stopPropagation(); add('stop'); }}>x</button>
    <button class="throws" onClick={() => { throw new Error('from a handler'); }}>x</button>
    <input class="field" onFocus={() => add('field focus')} />
  </div>
  <ul><List each={rows} as="r"><li onClick={() => add('row ' + r)}><button class="del" onClick={() => setRows(rows().filter((x) => x !== r))}>x</button></li></List></ul>
</main>`,
  });
}, 60_000);

afterAll(() => fx?.cleanup());

describe('attributes', () => {
  test('true, false and nothing (#14)', async () => {
    const off = '<button class="flags" aria-pressed="false" data-on="false" draggable="false"></button>';
    const html = fx.app('attributes');
    expect(html).toContain(off);
    expect(html).toContain('<i id="cls" class="">');
    expect((await fx.hydrate('attributes')).errors).toEqual([]);
    expect(markup('.flags')).toBe(off);
    api().setOn(true);
    api().setText('tip');
    expect(markup('.flags')).toBe('<button class="flags" aria-pressed="true" data-on="true" draggable="true" disabled="" hidden="" title="tip"></button>');
    expect($('#cls')!.className).toBe('lit');
    api().setOn(false);
    api().setText(undefined);
    expect(markup('.flags')).toBe(off);
  });

  test('a javascript: URL from data is replaced, on the server too (#94)', () => {
    const html = fx.app('attributes');
    expect(html).not.toMatch(/script:alert/i);
    expect(html.match(/"about:blank#blocked"/g)!.length).toBe(3);
    for (const url of ['javascript:x', '\u0001 javascript:x', 'java\tscript:x', 'JAVASCRIPT:x', ['javascript:x']]) {
      api().setLink(url);
      expect($('.link')!.getAttribute('href')).toBe('about:blank#blocked');
      expect($('.form')!.getAttribute('action')).toBe('about:blank#blocked');
    }
    for (const url of ['/javascript:x', 'https://a.b/?q=javascript:x', 'mailto:a@b.c', 'data:text/csv,1', '#javascript']) {
      api().setLink(url);
      expect($('.link')!.getAttribute('href')).toBe(url);
    }
    api().setRows([{ id: 1, url: '/ok', on: true }]);
    expect(markup('.row')).toBe('<a class="row" href="/ok" hidden=""></a>');
  });

  test('a component receives style and class like any prop (#12)', () => {
    expect(($('.card') as HTMLElement).style.color || $('.card')!.className).toMatch(/red|pd-/);
    expect($('.card b')!.className).toBe('inner');
  });
});

test('a component without a script follows the same rules', async () => {
  expect(fx.app('plain').replace(/<!--.*?-->/g, '')).toContain('<a class="plain" href="about:blank#blocked" aria-pressed="false">[aa!]</a>');
  expect((await fx.hydrate('plain')).errors).toEqual([]);
  const link = $('.plain');
  ($('.second') as HTMLElement).click();
  expect([$('.picked')!.textContent, link!.textContent, $('.plain') === link]).toEqual(['1', '[bb!]', true]);
  expect(Array.from(document.querySelectorAll('.item'), (el) => el.textContent)).toEqual(['x', 'b']);
});

describe('form fields', () => {
  test('are filled in by the server (#39)', () => {
    const html = fx.app('fields');
    expect(html).toContain('<input class="text" value="b">');
    expect(html).toContain('<input class="one-way" value="b">');
    // The HTML parser drops one line break after <textarea>.
    expect(html).toContain('<textarea class="area">\n\nfirst "line"\n&lt;b&gt;</textarea>');
    expect(html.replace(/<!--.*?-->/g, '')).toContain('<option value="a">a</option><option value="b" selected="">b</option></select> <select class="picked"><option value="a">a</option><option value="b" selected="">b</option>');
    expect(html).toContain('<input class="num" type="number" value="1">');
    expect(html).toContain('<input class="check" type="checkbox" checked="">');
    expect(html).toContain('<input class="check-one-way" type="checkbox" checked="">');
    expect(html).toContain('<video class="video" muted="">');
    expect(html).toContain('<progress class="progress" max="10" value="1">');
    expect(html).toContain('<input class="static" type="range"><input class="static-text" value="as written">');
  });

  test('and a signal follow each other, numbers as numbers (#66)', async () => {
    const hyd = await fx.hydrate('fields');
    expect(hyd.errors).toEqual([]);
    type('.text', 'a');
    expect([api().s(), $('.s')!.textContent, ($('.select') as any).value, ($('.one-way') as any).value, ($('.picked') as any).value]).toEqual(['a', 'a', 'a', 'a', 'a']);
    type('.num', '5');
    expect(api().num()).toBe(5);
    type('.num', '');
    expect(api().num()).toBeNull();
    type('.range', '70');
    expect(api().level()).toBe(70);
    api().setNum(8);
    expect(($('.num') as any).value).toBe('8');
    api().setNum(null);
    expect(($('.num') as any).value).toBe('');
    ($('.check') as HTMLInputElement).click();
    expect([api().on(), ($('.check-one-way') as any).checked, ($('.video') as any).muted]).toEqual([false, false, false]);
    api().setOn(true);
    expect(($('.check') as any).checked).toBe(true);
    type('.only', 'typed'); // The script did not take the setter.
    expect(($('.only') as any).value).toBe('typed');
  });

  test('bind: and a handler for the same event both run, the signal first', () => {
    type('.both', 'q');
    expect($('.log')!.textContent).toBe('q');
  });

  test('a select shows an option that arrives after its value', async () => {
    api().setS('later');
    api().setOptions(['a', 'later']);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(($('.select') as any).value).toBe('later');
  });

  test('keep what the visitor typed before the script ran', async () => {
    const html = fx.app('fields');
    const src = fx.html('fields').match(/src="(\/assets\/[^"]+\.js)"/)![1];
    document.body.innerHTML = `<div id="app">${html}</div>`;
    ($('.text') as any).value = 'early';
    ($('.one-way') as any).value = 'mine';
    ($('.num') as any).value = '42';
    ($('.check') as any).checked = false;
    await import(`${fx.dist}${src}?early`);
    expect([api().s(), api().num(), api().on()]).toEqual(['early', 42, false]);
    expect([($('.text') as any).value, $('.s')!.textContent, ($('.num') as any).value]).toEqual(['early', 'early', '42']);
    api().setS('b');
    expect([($('.text') as any).value, ($('.one-way') as any).value]).toEqual(['b', 'b']);
  });

  test('keep it too when they only show a signal, until that changes', async () => {
    const src = fx.html('kept').match(/src="(\/assets\/[^"]+\.js)"/)![1];
    document.body.innerHTML = `<div id="app">${fx.app('kept')}</div>`;
    const state = () => [($('.kept') as any).value, ($('.kept-check') as any).checked];
    ($('.kept') as any).value = 'mine';
    ($('.kept-check') as any).checked = false;
    await import(`${fx.dist}${src}?kept`);
    expect(state()).toEqual(['mine', false]);
    ($('.kept-check') as any).checked = true;
    api().change();
    expect(state()).toEqual(['new', false]);
  });

  test('bind: that cannot work fails the build (#92)', async () => {
    const compiler = new ComponentCompiler(createDefaultConfig({}), new TemplateTransformer());
    const compile = (template: string) => compiler.compile('X.pulse', `<script>import Y from './Y.pulse'; const [n, setN] = createSignal(1); const plain = 1; let other = 1;</script>${template}`);
    for (const [template, message] of [
      ['<input bind:value={plain} />', 'bind:value on <input>: it needs a signal from createSignal, and got {plain}'],
      ['<input bind:value={other} />', 'it needs a signal from createSignal, and got {other}'],
      ['<input type="checkbox" bind:checked={props.on} />', 'got {props.on}'],
      ['<details bind:open={n}></details>', 'only bind:value and bind:checked exist'],
      ['<div bind:value={n}></div>', 'it works on <input>, <textarea> and <select>'],
      ['<input type="checkbox" bind:value={n} />', 'Use bind:checked'],
      ['<input type="radio" bind:checked={n} />', 'a radio button is not told'],
      ['<input type="file" bind:value={n} />', 'e.target.files'],
      ['<select multiple bind:value={n}></select>', 'has several values'],
      ['<Y bind:value={n} />', 'Pass the signal and its setter as props'],
    ]) await expect(compile(template)).rejects.toThrow(message);
    await expect(compiler.compile('X.pulse', '<script>const plain = 1; var old = 2;</script><input bind:value={plain} />')).rejects.toThrow('bind:value on <input>: it needs a variable declared with let, and got {plain}');
    expect(await compile('<input type={n() ? "text" : "password"} bind:value={n} />')).toContain('export default');
  });
});

describe('events', () => {
  test('handlers run from the inside out, each as currentTarget (#64, #65)', async () => {
    const { errors } = await fx.hydrate('events');
    expect(errors).toEqual([]);
    const event = new Event('click', { bubbles: true });
    $('.deep')!.dispatchEvent(event);
    expect(api().take()).toEqual(['inner i deep', 'outer o', 'main MAIN']);
    expect(Object.hasOwn(event, 'currentTarget')).toBe(false);
  });

  test('stopPropagation() stops them, an error does not', () => {
    ($('.stop') as HTMLElement).click();
    expect(api().take()).toEqual(['stop']);
    const errors: any[] = [], original = console.error;
    console.error = (...args: any[]) => { errors.push(args.map(String).join(' ')); };
    try { ($('.throws') as HTMLElement).click(); } finally { console.error = original; }
    expect(errors.join()).toContain('from a handler');
    expect(api().take()).toEqual(['outer o', 'main MAIN']);
  });

  test('a handler that removes its row does not stop the ones around it', () => {
    ($('.del') as HTMLElement).click();
    expect(api().take()).toEqual(['row 1', 'main MAIN']);
    expect(document.querySelectorAll('li').length).toBe(1);
  });

  test('events that do not bubble run only their own handler (#11)', () => {
    const send = (selector: string, name: string) => { $(selector)!.dispatchEvent(new Event(name)); return api().take(); };
    expect(send('.deep', 'mouseenter')).toEqual([]);
    expect(send('.outer', 'mouseenter')).toEqual(['enter']);
    expect(send('.field', 'focus')).toEqual(['field focus']);
  });
});

describe('a page whose only code is a handler', () => {
  let page: Fixture;
  beforeAll(async () => {
    page = await buildFixture({
      'src/pages/lower.pulse': `<button onclick="this.title = 'clicked'">a</button>`,
      'src/pages/camel.pulse': `<button onClick={(e) => e.currentTarget.title = 'clicked'}>a</button>`,
      'src/pages/plain.pulse': `<p>{[1, 2].filter( one => one === 1 ).length}</p>`,
      'src/pages/this.pulse': `<script>
  const e = 'own';
  const [rows, setRows] = createSignal([{ id: 1 }]);
  const mark = (el, text) => { el.title = text; };
</script>
<div onclick="mark(this, 'outer')"><b onClick={() => mark(this, 'arrow')}>a</b></div>
<i onclick="return mark(this, e)">a</i>
<u onclick="setTimeout(() => mark(this, 'later'))">a</u>
<s onclick="mark(this, String(function () { return this; }.call(7)))">a</s>
<List each={rows} as="row" key="id"><q onclick="mark(this, 'row ' + row.id)">a</q></List>`,
    });
  });
  afterAll(() => page.cleanup());

  test.each(['lower', 'camel'])('gets its script, whatever the case of the name: %s', async (name) => {
    expect((await page.hydrate(name)).errors).toEqual([]);
    ($('button') as HTMLElement).click();
    expect($('button')!.title).toBe('clicked');
  });

  test('a name in an expression that starts with "on" is not a handler', () => {
    expect(page.html('plain')).not.toContain('<script');
  });

  test('this in a handler is its element', async () => {
    expect((await page.hydrate('this')).errors).toEqual([]);
    const title = (selector: string) => { ($(selector) as HTMLElement).click(); return $(selector)!.title; };
    expect(['b', 'i', 's', 'q'].map(title)).toEqual(['arrow', 'own', '7', 'row 1']);
    expect($('div[title]')!.title).toBe('outer');
    title('u');
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect($('u')!.title).toBe('later');
  });
});
