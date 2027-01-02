/** A prop is its value. One that is called, as `value()`, is a mistake that says what to write (#273). */
import { expect, spyOn, test } from 'bun:test';
import { buildFixture, tick } from './helpers/fixture';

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
    ['<script>const { other } = props;</script><b>{other()}</b>', message('other', 'undefined')],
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
