/** What people write by habit, or with a letter wrong, and what does nothing here, is a message (#257). */
import { expect, spyOn, test } from 'bun:test';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { str } from '../src/runtime/dom';
import { startDev } from './helpers/dev';
import { buildFixture } from './helpers/fixture';

const SCRIPT = `<script>
  import { List as Rows } from 'sokudo/runtime';
  import Card from './Card.soku';
  import Nav from './Nav.soku';
  let open = true, items = [1], name = 'a', n = 0;
  const go = () => { n++; };
</script>
`;
/** What the compiler says about a template: its warnings, and an error as the last one. */
async function said(template: string): Promise<string[]> {
  const found: string[] = [], spy = spyOn(console, 'warn').mockImplementation((text) => { found.push(text); });
  try {
    await new ComponentCompiler(createDefaultConfig()).compile(path.join(process.cwd(), 'src/A.soku'), SCRIPT + template);
  } catch (error: any) { found.push(error.message.replace('Sokudo Error: ', '✗ ')); }
  spy.mockRestore();
  return found.map((text) => text.replace(/^⚠ /, ''));
}

const ATTRIBUTES: [template: string, written: string, on: string, write: string][] = [
  ['<main className="box">a</main>', 'className', 'main', 'class="box"'],
  ['<main className={open ? "a" : "b"}>a</main>', 'className', 'main', 'class={open ? "a" : "b"}'],
  ['<label htmlFor="a">a</label>', 'htmlFor', 'label', 'for="a"'],
  ['<input defaultValue={name} />', 'defaultValue', 'input', 'value={name}'],
  ['<svg><path strokeWidth="2" /></svg>', 'strokeWidth', 'path', 'stroke-width="2"'],
  ['<p v-if="open">a</p>', 'v-if', 'p', 'if={open}'],
  ['<Card v-if="open" />', 'v-if', 'Card', 'if={open}'],
  ['<p *ngIf="open">a</p>', '*ngIf', 'p', 'if={open}'],
  ['<p v-else>a</p>', 'v-else', 'p', 'else'],
  ['<p if={open}>a</p><p elseif={n}>b</p>', 'elseif', 'p', 'else if={n}'],
  ['<p if={open}>a</p><p else-if={n}>b</p>', 'else-if', 'p', 'else if={n}'],
  ['<li v-for="(x, i) in items">a</li>', 'v-for', 'li', '<List each={items} as="x"> around it'],
  ['<li *ngFor="let x of items; trackBy: f">a</li>', '*ngFor', 'li', '<List each={items} as="x"> around it'],
  ['<li :key="x.id">a</li>', ':key', 'li', 'key="id" on the <List>'],
  ['<p v-show="n > 1">a</p>', 'v-show', 'p', 'hidden={!(n > 1)}'],
  ['<input v-model="name" />', 'v-model', 'input', 'bind:value={name}'],
  ['<b @click.prevent="go">a</b>', '@click.prevent', 'b', 'onClick={go}'],
  ['<b (click)="go()">a</b>', '(click)', 'b', 'onClick={go()}'],
  ['<b v-on:keydown="go">a</b>', 'v-on:keydown', 'b', 'onKeydown={go}'],
  ['<b :title="name">a</b>', ':title', 'b', 'title={name}'],
  ['<b [title]="name">a</b>', '[title]', 'b', 'title={name}'],
  ['<b class:is-on={open}>a</b>', 'class:is-on', 'b', "class={{ 'is-on': open }}"],
  ['<b class:open>a</b>', 'class:open', 'b', 'class={{ open: open }}'],
  ['<b style:color="red">a</b>', 'style:color', 'b', 'style={{ color: "red" }}'],
];
test('an attribute of another framework, with what to write instead', async () => {
  for (const [template, written, on, write] of ATTRIBUTES) {
    const column = template.indexOf(written) + 1;
    expect([template, await said(template)]).toEqual([template, [`${written} on <${on}> does nothing. Write ${write} (src/A.soku:8:${column})`]]);
  }
  // The reason comes before the error that it makes.
  expect(await said('<b :class="{ on: open }">a</b>')).toEqual([':class on <b> does nothing. Write class={{ on: open }} (src/A.soku:8:4)', expect.stringMatching(/^✗ cannot compile/)]);
  // A long one is not repeated.
  expect((await said(`<b className={${'open && '.repeat(20)}"a"}>a</b>`))[0]).toContain('Write class={…} (');
});

test('a component that is not there', async () => {
  const empty = (name: string, advice: string, column = 1) => [`there is no component ${name} here, so the page has an empty <${name.toLowerCase()}>. ${advice} (src/A.soku:8:${column})`];
  expect(await said('<Crad />')).toEqual(empty('Crad', 'Did you mean <Card>?'));
  expect(await said('<div><NAv /></div>')).toEqual(empty('NAv', 'It is imported as Nav', 6));
  expect(await said('<Widget />')).toEqual(empty('Widget', "Import it: import Widget from '…/Widget.soku'"));
  expect(await said('<Lits each={items}>a</Lits>')).toEqual(empty('Lits', 'Did you mean <List>?'));
});

test('a <List> without its items, and a key in the wrong place', async () => {
  expect(await said('<List as="x">{x}</List>')).toEqual(['<List> shows nothing without each. Write <List each={items} as="item"> (src/A.soku:8:1)']);
  // Code between quotes is code (quoted-code.test.ts).
  expect(await said('<List each="items" as="x">{x}</List>')).toEqual([]);
  expect(await said('<List each={items} as="x"><li key={x.id}>a</li></List>')).toEqual(['key on <li> does nothing. It belongs on the <List>: <List … key="id"> (src/A.soku:8:31)']);
});

test('braces and tags that are not of Sokudo', async () => {
  const blocks = 'Put the condition on the element: <p if={open}>, and <p else> after it';
  expect(await said('<p>{#if open}a{/if}</p>')).toEqual([`✗ cannot compile template expression {/if}: Sokudo has no {#if}. ${blocks} (src/A.soku:8:16)`]);
  expect(await said('<p>{#if open}a</p>')).toEqual([`✗ cannot compile template expression {#if open}: Sokudo has no {#if}. ${blocks} (src/A.soku:8:5)`]);
  expect((await said('{#each items as x}<p>{x}</p>{/each}'))[0]).toContain('Sokudo has no {#each}. Write <List each={items} as="item"> around what is repeated');
  expect((await said('{@html name}'))[0]).toContain('Sokudo has no {@html}.');
  expect(await said('<p>{{ name }}</p>')).toEqual(['{{ name }} shows an object. One pair of braces is enough: {name} (src/A.soku:8:5)']);
  expect(await said('<p>{{ items.length }}</p>')).toEqual(['✗ cannot compile template expression {{ items.length }}: one pair of braces is enough: {items.length} (src/A.soku:8:5)']);
  expect(await said('<><b>a</b></>')).toEqual(['<> and </> are shown as text here. Leave them out: a component can have several elements at the top (src/A.soku:8:1)']);
});

test('what is right gets no message', async () => {
  for (const template of [
    '<Card className="a" defaultValue="b" key="c" /><Nav>{name}</Nav>', '<my-card className="a" @click="b" :c="d" />', '<Rows each={items} as="x"><p>{x}</p></Rows>',
    '<p if={open}>a</p><p else if={n}>b</p><p else>c</p>', '<List each={items} as="x" key="id"><li key={x.id}>{x}</li></List>', '<List each={[1]}><p>{item}</p></List>',
    '<svg viewBox="0 0 1 1"><linearGradient id="a" gradientUnits="userSpaceOnUse" /><marker markerWidth="2" /></svg>', '<DIV>a<BR></DIV>', '<p tabIndex="1" contentEditable="true" xml:lang="en">a</p>',
    '<p>{n} <> {items.length}</p>', '<p>{/if/.test(name) ? 1 : 2}{/each}/.test(name)}</p>', '<p style={{ color: name }} class={{ open }}>a</p>', '<p>{JSON.stringify({ name })}</p>',
    '<code is:raw>{#if open}<Crad>{{ name }}</code>', '<div x-init="go()"><b @click="go()">Alpine</b></div>',
  ]) expect([template, await said(template)]).toEqual([template, []]);
});

test('a page that shows an object or a promise', async () => {
  const files = {
    'src/pages/user.soku': "<script>\n  const user = { name: 'Ana' };\n</script>\n<p title={user}>Hello {user}</p>",
    'src/pages/wait.soku': '<script>\n  const name = (async () => 1)();\n</script>\n<p>{name}</p>',
    'src/pages/about.soku': '<p>It shows [object Object].</p>',
    'src/pages/fine.soku': '<script>\n  const list = [1, 2], day = new Date(0), own = { toString: () => "own" };\n</script>\n<p>{list} {day} {own} {null}</p>',
  };
  const user = 'Show something in it, as in {user.name}', wait = 'A promise has no value yet. Wait for it: load().then((answer) => { name = answer; })';
  const fx = await buildFixture(files);
  expect(fx.result.warnings.map(({ file, message }: any) => `${file}: ${message}`).sort()).toEqual([
    `src/pages/user.soku: <p> shows [object Object]. ${user}`, `src/pages/user.soku: title of <p> is [object Object]. ${user}`, `src/pages/wait.soku: <p> shows [object Promise]. ${wait}`,
  ]);
  const dev = await startDev(createDefaultConfig({ root: fx.root }));
  try {
    for (const page of ['user', 'about', 'fine']) await dev.get(`/${page}`);
  } finally { dev.stop(); fx.cleanup(); }
  expect(dev.printed.filter((text) => text.includes('[object ')).length).toBe(2);
});

test('an object that comes later is named in the console of the browser', () => {
  const said: any[][] = [], spy = spyOn(console, 'warn').mockImplementation((...args) => { said.push(args); });
  const user = { name: 'Ana' }, shown = [user, [1, 2], new Date(0), null, 'a', { toString: () => 'own' }].map(str);
  spy.mockRestore();
  expect([shown[0], shown[1], shown[5]]).toEqual(['[object Object]', '1,2', 'own']);
  expect(said).toEqual([['[Sokudo] The page shows "[object Object]" for this. Show something in it, as in {user.name}:', user]]);
});

test('a component in an object, as in JSX, says how to import it (#302)', async () => {
  const message = (tag: string, name: string, file: string, place: string) => `<${tag}> shows no component. One has a name of its own here: import ${name} from '…/${file}.soku', and write <${name}> (src/A.soku:8:${place})`;
  expect(await said('<UI.Badge />')).toEqual([message('UI.Badge', 'Badge', 'Badge', '1')]);
  expect(await said('<b><ui.Badge>new</ui.Badge></b>')).toEqual([message('ui.Badge', 'Badge', 'Badge', '4')]);
  expect(await said('<Tabs.List /><My.UI.Button />')).toEqual([message('Tabs.List', 'TabsList', 'List', '1'), message('My.UI.Button', 'Button', 'Button', '14')]);
  // A custom element, and a tag that is nobody's.
  expect(await said('<my-el.a></my-el.a><x.y></x.y>')).toEqual([]);
});
