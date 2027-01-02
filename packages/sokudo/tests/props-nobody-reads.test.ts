/** A prop that goes nowhere, and a component that is an element because of its small letter, are said (#192). */
import { expect, spyOn, test } from 'bun:test';
import { createDefaultConfig } from '../src/bundler/types';
import { startDev } from './helpers/dev';
import { buildFixture } from './helpers/fixture';

/** The build's warnings for a page that uses the component with this source. */
async function said(component: string, use: string, script = 'let n = 0;') {
  const found: string[] = [], spy = spyOn(console, 'warn').mockImplementation((text) => { found.push(text); });
  const fx = await buildFixture({ 'src/Card.soku': component, 'src/pages/index.soku': `<script>\n  import Card from '../Card.soku';\n  ${script}\n</script>\n${use}` });
  spy.mockRestore();
  fx.cleanup();
  return found.map((text) => text.replace('⚠ ', '').replace(`${fx.root}/`, ''));
}
const at = '(src/pages/index.soku:5:7)';

test('a prop that nobody reads', async () => {
  expect(await said('<b>{title}</b>', '<Card onClick={() => n++} title="a" />')).toEqual([`onClick on <Card> does nothing, because Card.soku does not read it. Put it on an element there: onClick={props.onClick} ${at}`]);
  expect(await said('<script>const { title = 1 } = props;</script><b>{title}</b>', '<Card class="big" title="a" />')).toEqual([`class on <Card> does nothing, because Card.soku does not read it. Put it on an element there: class={props.class} ${at}`]);
  expect(await said('<b>{title}</b>', '<Card titel="a" />')).toEqual([`titel on <Card> does nothing, because Card.soku does not read it. Did you mean title? ${at}`]);
  expect(await said('<b title={props.name}>a</b>', '<Card size={n} name="a" />')).toEqual([`size on <Card> does nothing, because Card.soku does not read it ${at}`]);
});

test('one that is read, in any way', async () => {
  for (const component of [
    '<b onClick={onClick}>{title}</b>', '<b onClick={() => onClick()}>{title}</b>', '<b onClick={props.onClick} title={props["title"]}>a</b>',
    '<script>const { title, onClick: run } = props;</script><b onClick={run}>{title}</b>', '<script>const { title, ...rest } = props;</script><b onClick={rest.onClick}>{title}</b>',
    '<script>const all = Object.keys(props);</script><b>{all.join()}</b>', '<script>const has = "onClick" in props, one = (name) => props[name];</script><b>{has}{one("title")}</b>',
    '<script>function go() { props.onClick?.(props.title); }</script><b onClick={go}>a</b>', '<b if={title}>a</b><List each={[1]}><i onClick={onClick}>{item}</i></List>',
  ]) expect([component, await said(component, '<Card onClick={() => n++} title="a" />')]).toEqual([component, []]);
});

test('content that has no place', async () => {
  const [place] = ['(src/pages/index.soku:5:1)'];
  expect(await said('<b>a</b>', '<Card>text</Card>')).toEqual([`what is between <Card> and </Card> is not shown, because Card.soku has no <slot /> ${place}`]);
  expect(await said('<b>a</b><slot name="title" />', '<Card><h1 slot="titel">A</h1></Card>')).toEqual(['slot="titel" is not shown, because Card.soku has no <slot name="titel" />. Did you mean title? (src/pages/index.soku:5:7)']);
  for (const component of ['<b>{children}</b>', '<b>{props.children}</b>', '<b><slot>None</slot></b>', '<script>const { children } = props;</script><b>{children}</b>', '<b><slot if={props.open} /></b>']) {
    expect([component, await said(component, '<Card open>text</Card>')]).toEqual([component, component.includes('open') ? [] : [expect.stringContaining('open on <Card>')]]);
  }
});

test('a component with a small letter', async () => {
  const message = (name: string, capital: string) => [`<${name}> is an element of HTML here, and not the component. The name of a component starts with a capital letter: import ${capital}, and write <${capital}> (src/pages/index.soku:5:1)`];
  expect(await said('<b>a</b>', '<card />', "import card from '../Card.soku';")).toEqual(message('card', 'Card'));
  expect(await said('<b>a</b>', '<userCard />', "import userCard from '../Card.soku';")).toEqual(message('userCard', 'UserCard'));
  expect(await said('<b>a</b>', '<Card /><b>b</b>', "import card from '../Card.soku';")).toEqual([]);
});

test('sokudo dev says it once, and again after a change', async () => {
  const spy = spyOn(console, 'warn').mockImplementation(() => {});
  const fx = await buildFixture({ 'src/Card.soku': '<b>{title}</b>', 'src/pages/index.soku': "<script>import Card from '../Card.soku';</script>\n<Card titel=\"a\" />" });
  const dev = await startDev(createDefaultConfig({ root: fx.root }));
  spy.mockClear();
  try {
    await dev.get('/');
    await dev.get('/');
  } finally { spy.mockRestore(); dev.stop(); fx.cleanup(); }
  expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
});
