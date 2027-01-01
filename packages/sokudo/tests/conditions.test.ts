/** `if={…}`, `else if={…}` and `else` on elements. The random pages in template-fuzz have them too. */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { buildFixture, $, type Fixture } from './helpers/fixture';
import { ComponentCompiler } from '../src/server/component-compiler';
import { HTMLParser } from '../src/bundler/compiler/html-parser';
import { createDefaultConfig } from '../src/bundler/types';

const compile = (template: string) => new ComponentCompiler(createDefaultConfig({})).compile('src/components/A.pulse',
  `<script>import Card from './Card.pulse'; const [n, setN] = createSignal(1);</script>\n${template}`);

let fx: Fixture;
beforeAll(async () => {
  fx = await buildFixture({
    'src/components/Note.pulse': '<b class={props.class}><slot /></b>',
    'src/pages/index.pulse': `<script>
  import Note from '../components/Note.pulse';
  const [n, setN] = createSignal(0);
  const [log, setLog] = createSignal('');
  const rows = [{ id: 1, kind: 'a' }, { id: 2, kind: 'b' }, { id: 3, kind: 'c' }];
</script>
<main>
  <p class="count">You have <i if={n() === 0}>nothing</i> <Note else if={n() === 1} class="one">one thing</Note>
    <!-- a comment -->
    <i else onClick={() => setLog('many ' + n())}>{n} things</i> here.</p>
  <table><tr if={n() > 0}><td>row {n}</td></tr><tr else><td>no rows</td></tr></table>
  <ul><List each={rows} as="row" key="id"><li if={row.kind === 'a'}>first</li><li else if={n() > 1} onClick={() => setLog(row.kind + index)}>{row.kind}{n}</li></List></ul>
  <pre><b if={n()}>on</b>
<b else>off</b></pre>
  <section if={n() > 5} is:raw>{raw}</section>
  <button onClick={() => setN(n() + 1)}>+</button><output>{log}</output>
</main>`,
  });
});
afterAll(() => fx.cleanup());

test('one part of a chain is on the page, from the server and after each change', async () => {
  const shown = () => ['.count', 'table', 'ul', 'pre'].map((sel) => $(sel)!.textContent!.replace(/\s+/g, ' '));
  expect(fx.app()).toContain('<i>nothing</i>');
  expect(fx.app()).not.toContain('one thing');
  expect((await fx.hydrate()).errors).toEqual([]);
  expect(shown()).toEqual(['You have nothing here.', 'no rows', 'first', 'off']);
  $('button')!.click();
  expect(shown()).toEqual(['You have one thing here.', 'row 1', 'first', 'on']);
  expect($('.one')!.tagName).toBe('B');
  $('button')!.click();
  expect(shown()).toEqual(['You have 2 things here.', 'row 2', 'firstb2c2', 'on']);
  $('.count i')!.click();
  expect($('output')!.textContent).toBe('many 2');
  $('li:last-of-type')!.click();
  expect($('output')!.textContent).toBe('c2');
});

test('spaces around a chain stay, and those in it go', () => {
  const words = (template: string) => new HTMLParser().parse(template).children!.map((node) => (node.type === 'text' ? node.content : (node.tag === 'Show' ? node.children![0]! : node).tag));
  expect(words('a <b if={x}>1</b> <i else>2</i> <u if={y}>3</u> <s>4</s> z')).toEqual(['a ', 'b', ' ', 'u', ' ', 's', ' z']);
  expect(words('<b if={x}>1</b> <u if={y}>3</u>')).toEqual(['b', ' ', 'u']);
  expect(words('<b if={x}>1</b> z')).toEqual(['b', ' z']);
  expect(words('<b if={x}>1</b> {z}').slice(0, 2)).toEqual(['b', ' ']);
});

test('nothing of it is left in the markup, also with is:raw', () => {
  expect(fx.app()).not.toMatch(/<[^!>]*\s(?:if|else)[\s=>]/);
  expect(fx.app()).not.toContain('{raw}');
});

describe('what cannot work stops the build, with its place', () => {
  for (const [name, template, message] of [
    ['else without if', '<p>{n}</p><p else>x</p>', '<p else> must come right after an element with if={…} or else if={…} (src/components/A.pulse:2:11)'],
    ['text in between', '<p if={n}>1</p> or <p else>2</p>', '<p else> must come right after'],
    ['two else', '<p if={n}>1</p><p else>2</p><p else>3</p>', '<p else> must come right after an element with if={…} or else if={…} (src/components/A.pulse:2:29)'],
    ['else in another element', '<div><p if={n}>1</p></div><p else>2</p>', '<p else> must come right after'],
    ['a quoted condition', '<p if="n">1</p>', 'if on <p> needs a condition in braces, as in if={open} (src/components/A.pulse:2:1)'],
    ['no condition', '<Card if />', 'if on <Card> needs a condition in braces'],
    ['else with a value', '<p if={n}>1</p><p else={n}>2</p>', 'else on <p> takes no value. For another condition, write else if={…}'],
    ['a name that does not exist', '<p if={m}>1</p>', '{m} uses m, which the script does not declare'],
    ['elements in braces', '<p>{n && <b class="x">1</b>}</p>', '{n && <b class="x">1</b>}: braces take JavaScript, and not elements. Write <b if={…}> for a condition, and <List each={…}> for the items of a list (src/components/A.pulse:2:10)'],
    ['elements in braces that are JavaScript too', '<p>{n ? <b>1</b> / 1 : 2}</p>', 'Write <b if={…}> for a condition'],
    ['elements in braces on several lines', '<p>{n && (\n  <b>{n}</b>\n)}</p>', '{n && (: braces take JavaScript, and not elements. Write <b if={…}> for a condition, and <List each={…}> for the items of a list (src/components/A.pulse:3:3)'],
    ['map', '<ul>{[1].map((x) => <li>{x}</li>)}</ul>', 'braces take JavaScript, and not elements. Write <li if={…}> for a condition, and <List each={…}>'],
    ['elements as a fallback (#73)', '<Show when={n} fallback={<i>no</i>}>1</Show>', 'braces take JavaScript, and not elements'],
    ['a brace that is text', '<p>{ <b>1</b></p>', 'this { is never closed'],
    ['a place where the element cannot be', '<p>{n}<b if={n}>1</b><div else>2</div></p>', '<div> cannot be inside <p>'],
  ] as const) test(name, () => expect(compile(template)).rejects.toThrow(message));
});

test('what an if hides ends, and is made again when it shows (#154)', async () => {
  const g = globalThis as any, log: string[] = (g.log = []);
  const built = await buildFixture({
    'src/Chat.soku': `<script>
  const { name } = props;
  let own = 0;
  const timer = setInterval(() => globalThis.log.push('tick'), 1);
  createEffect(() => {
    globalThis.log.push('open ' + name);
    return () => globalThis.log.push('close, and the page has ' + document.querySelectorAll('#chat').length);
  });
  onCleanup(() => clearInterval(timer));
</script>
<p id="chat">{name}{own}<input /><button id="own" onClick={() => own++}>+</button></p>`,
    'src/Card.soku': '<script>\n  let isOpen = true;\n</script>\n<button id="card" onClick={() => isOpen = !isOpen}>card</button><div if={isOpen}><slot /></div>',
    'src/pages/index.soku': `<script>
  import Chat from '../Chat.soku';
  import Card from '../Card.soku';
  let open = 1, name = 'Ana', count = 0;
</script>
<main><Chat if={open} name={name} /><i else>closed<input /></i>
<Card><u id="in" onClick={() => count++}>{count}</u></Card>
<button id="toggle" onClick={() => open = open ? 0 : 1}>x</button><button id="more" onClick={() => open++}>y</button><button id="name" onClick={() => name += '!'}>z</button></main>` });
  const click = (id: string) => $(`#${id}`)!.click(), field = (at: string) => $(`${at} input`) as HTMLInputElement, text = () => $('#chat')?.textContent;
  try {
    log.length = 0;
    expect((await built.hydrate()).errors).toEqual([]);
    click('own');
    field('#chat').value = 'typed';
    // Another condition that is true too changes nothing.
    const chat = $('#chat');
    click('more');
    click('name');
    expect([$('#chat') === chat, text(), field('#chat').value, log.filter((line) => line !== 'tick')]).toEqual([true, 'Ana!1+', 'typed', ['open Ana', 'close, and the page has 1', 'open Ana!']]);

    log.length = 0;
    click('toggle');
    expect([text(), log.filter((line) => line !== 'tick')]).toEqual([undefined, ['close, and the page has 1']]);
    field('i').value = 'typed';
    log.length = 0;
    click('name');
    await Bun.sleep(10);
    expect(log).toEqual([]);

    click('toggle');
    expect([text(), field('#chat').value, log[0]]).toEqual(['Ana!!0+', '', 'open Ana!!']);
    click('toggle');
    expect(field('i').value).toBe('');

    // What a component got from its parent is made again too, with the state of that parent.
    click('in');
    click('card');
    expect($('#in')).toBeNull();
    click('card');
    click('in');
    expect($('#in')!.textContent).toBe('2');
  } finally {
    built.cleanup();
    delete g.log;
  }
});

test('nothing in a hidden part runs, also after else (#189), and next to your own Show (#190)', async () => {
  const built = await buildFixture({
    'src/components/Show.pulse': '<u>{text}</u>',
    'src/pages/index.pulse': `<script>import Show from '../components/Show.pulse';
  const [user, setUser] = createSignal(null), [name, setName] = createSignal('Ada');
  const reads = [];
  const note = (part, value) => { reads.push(part); return value; };
  const report = () => { document.title = reads.join(); reads.length = 0; };</script>
<main><Show text={name()} /><b if={user()}>{note('in', user().name)}<input /></b><i else>{note('out', name())}<List each={['1', '2']} as="n">{n}</List><input /></i>
<button onClick={() => { setUser(user() ? null : { name: 'Bo' }); report(); }}>x</button><button onClick={() => { setName(name() + '!'); report(); }}>y</button></main>` });
  const { error } = console, logged: unknown[] = [];
  try {
    expect((await built.hydrate()).errors).toEqual([]);
    console.error = (...args: unknown[]) => { logged.push(args); };
    const [x, y] = [...document.querySelectorAll('button')], shown = () => $('main')!.textContent!.trim().replace(/\s*xy$/, '');
    $<HTMLInputElement>('i input')!.value = 'typed';
    x.click();
    expect(shown()).toBe('AdaBo');
    y.click();
    y.click();
    document.title = '';
    y.click(); // Only your own Show reads the name now.
    expect([shown(), document.title]).toEqual(['Ada!!!Bo', '']);
    x.click();
    expect([shown(), $<HTMLInputElement>('i input')!.value]).toEqual(['Ada!!!Ada!!!12', '']);
    expect(logged).toEqual([]);
  } finally {
    console.error = error;
    built.cleanup();
  }
});

test('a condition that throws counts as false, and is reported', async () => {
  const built = await buildFixture({ 'src/pages/index.pulse': `<script>const [user, setUser] = createSignal({ name: '' });</script>
<main><b if={user().name.length}>{user().name}</b><i else>nobody</i><button onClick={() => setUser(user() ? null : { name: 'Ada' })}>x</button></main>` });
  const { error } = console, logged: string[] = [];
  try {
    await built.hydrate();
    console.error = (where: any) => { logged.push(String(where)); };
    $('button')!.click();
    expect($('main')!.textContent).toBe('nobodyx');
    expect(logged).toEqual(['[Sokudo] Error in if or <Show>:']);
    $('button')!.click();
    expect($('main')!.textContent).toBe('Adax');
  } finally {
    console.error = error;
    built.cleanup();
  }
});
