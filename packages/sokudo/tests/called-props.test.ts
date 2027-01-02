/** A prop is its value. One that is called, as `value()`, is a mistake that says what to write (#273). */
import { expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { startDev } from './helpers/dev';
import { buildFixture, tick, writeFiles } from './helpers/fixture';

const build = async (child: string, page = '<Watcher value={n} name="a" run={add} />', start = 'let n = 1; const add = () => { n++; return n; };') => {
  const printed: unknown[][] = [], spy = spyOn(console, 'error').mockImplementation((...args) => { printed.push(args); });
  try {
    const project = await buildFixture({ 'src/Watcher.soku': child, 'src/pages/index.soku': `<script>\n  import Watcher from '../Watcher.soku';\n  ${start}\n</script>\n<main>${page}<button onClick={add}>{n}</button></main>` });
    return { project, printed };
  } finally { spy.mockRestore(); }
};
const message = (name: string, holds: string) => `${name} is a prop, and holds ${holds}, not a function. Write ${name}, without ()`;

test('the message names the prop and what it holds', async () => {
  for (const [child, text] of [
    ['<script>const { value } = props; always(() => { value(); });</script><b>{value}</b>', message('value', '1')],
    ['<script>const { value } = props; const double = value() * 2;</script><b>{double}</b>', message('value', '1')],
    ['<script>const { value, run } = props;</script><b>{value()}</b>', message('value', '1')],
    ['<script>const { name } = props;</script><b title={name()}>x</b>', message('name', '"a"')],
    ['<script>const { other } = props;</script><b>{other()}</b>', 'other is a prop, and holds undefined, not a function. If it does not have to be passed, write other?.()'],
    ['<script>const { value } = props; const [own] = createSignal(2);</script><b>{own} {value()}</b>', message('value', '1')],
  ] as const) {
    const { project, printed } = await build(child);
    project.cleanup();
    expect([child, printed]).toEqual([child, [[`[Sokudo] Error in <Watcher>:`, text]]]);
  }
});

test('another mistake keeps its own message', async () => {
  const { project, printed } = await build('<script>const { value } = props; const get = () => 1;</script><b>{value} {get()()}</b>');
  project.cleanup();
  expect(printed).toEqual([['[Sokudo] Error in <Watcher>:', expect.any(TypeError)]]);
});

test('a function in a prop runs', async () => {
  const { project, printed } = await build('<script>const { run, label } = props;</script><i onClick={() => run()}>{label()}</i>', '<Watcher run={add} label={() => `${n}!`} />');
  try {
    expect([printed, (await project.hydrate()).errors]).toEqual([[], []]);
    document.querySelector('i')!.click();
    await tick();
    expect([document.querySelector('button')!.textContent, document.querySelector('i')!.textContent]).toEqual(['2', '2!']);
  } finally { project.cleanup(); }
});

test('sokudo dev says it in the browser too, also in an event, and what visitors get has no code for it (#295)', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-called-'));
  const config = createDefaultConfig({ root, srcDir: './src', outDir: './dist', publicDir: './public', pages: { dir: './src/pages' } });
  const child = `<script>
  const { text, list, long, none, run } = props;
  const tries = { text: () => text(1), list: () => list(), long: () => long(), none: () => none(), run: () => run(text), ask: () => none?.() };
</script>
<List each={Object.keys(tries)} as="name"><button id={name} onClick={() => tries[name]()}>{name}</button></List>`;
  writeFiles(root, {
    'src/W.soku': child,
    'src/V.soku': '<script>\n  const { value, run } = props;\n  always(() => { run(value()); });\n</script>\n<b>ok</b>',
    'src/pages/index.soku': `<script>\n  import W from '../W.soku';\n  import V from '../V.soku';\n  let s = 'a', ran = 0;\n</script>\n<main><V value={1} run={() => ran++} /><W text={s} list={[s]} long={'x'.repeat(50)} run={() => ran++} /><p>{s}{ran}</p></main>`,
  });
  const dev = await startDev(config);
  try {
    const { problems } = await dev.open('/');
    expect(problems).toEqual([`[Sokudo] Error in <V>: TypeError: ${message('value', '1')}`]);
    const said = (id: string) => {
      const errors: string[] = [], print = console.error, heard = (event: any) => { errors.push(String(event.error?.message)); event.preventDefault(); };
      console.error = (...args) => { errors.push(args.map((arg) => arg?.message ?? arg).join(' ')); };
      window.addEventListener('error', heard);
      try { document.getElementById(id)!.click(); } catch (error: any) { errors.push(error.message); } finally { console.error = print; window.removeEventListener('error', heard); }
      return errors.join();
    };
    expect(said('text')).toContain(message('text', '"a"'));
    expect(said('list')).toContain(message('list', 'a list'));
    expect(said('long')).toContain(message('long', `"${'x'.repeat(40)}…"`));
    expect(said('none')).toContain('none is a prop, and holds undefined, not a function. If it does not have to be passed, write none?.()');
    expect([said('run'), said('ask')]).toEqual(['', '']);
    await tick();
    expect(document.querySelector('p')!.textContent).toBe('a1');
  } finally {
    dev.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
  const code = await new ComponentCompiler(config).compile(path.join(root, 'src/W.soku'), child);
  expect(code).not.toMatch(/_\$called|is a prop/);
});
