/** Handlers in what a component passes to another run in the copy that wrote them (#134). */
import { expect, test } from 'bun:test';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { buildFixture } from './helpers/fixture';

/** Run a page in happy-dom. `click` clicks what matches, `text` is what the page shows. */
async function open(files: Record<string, string>) {
  const fx = await buildFixture(files);
  const { errors } = await fx.hydrate();
  return {
    errors, done: () => fx.cleanup(),
    all: (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)],
    text: (selector: string) => [...document.querySelectorAll(selector)].map((el) => el.textContent!.trim().replace(/\s+/g, ' ')),
  };
}

test('a component that passes children to itself', async () => {
  const { errors, all, text, done } = await open({
    'src/pages/index.pulse': '<script>\n  import Tree from "../Tree.pulse";\n</script>\n<Tree depth={2} name="a" />',
    'src/Tree.pulse': `<script>
      import Tree from './Tree.pulse';
      const [k, setK] = createSignal(0);
    </script>
    <div>
      <b>{props.name}{k}</b>
      <slot />
      <Show when={props.depth > 0}>
        <Tree depth={props.depth - 1} name={props.name + 'a'}><p><i onClick={() => setK(k() + 1)}>add</i></p></Tree>
      </Show>
    </div>`,
  });
  // Each "add" is in the copy inside the one that wrote it.
  expect([errors, text('b')]).toEqual([[], ['a0', 'aa0', 'aaa0']]);
  const [first, second] = all('i');
  first!.click();
  expect(text('b')).toEqual(['a1', 'aa0', 'aaa0']);
  second!.click(); second!.click();
  expect(text('b')).toEqual(['a1', 'aa2', 'aaa0']);
  done();
});

test('two components that pass children through each other', async () => {
  const { errors, all, text, done } = await open({
    'src/pages/index.pulse': '<script>\n  import Comment from "../Comment.pulse";\n</script>\n<Comment depth={1} />',
    'src/Comment.pulse': `<script>
      import Thread from './Thread.pulse';
      const [likes, setLikes] = createSignal(0);
    </script>
    <article><b>{likes}</b><slot /><Show when={props.depth > 0}><Thread depth={props.depth}><i onClick={() => setLikes(likes() + 1)}>like</i></Thread></Show></article>`,
    'src/Thread.pulse': '<script>\n  import Comment from "./Comment.pulse";\n</script>\n<section><Comment depth={props.depth - 1}><slot /></Comment></section>',
  });
  all('i')[0]!.click();
  expect([errors, text('b')]).toEqual([[], ['1', '0']]);
  done();
});

test('rows around, inside and between, on the server\'s page and on nodes made later', async () => {
  const { errors, all, text, done } = await open({
    'src/pages/index.pulse': '<script>\n  import Box from "../Box.pulse";\n  const [n, setN] = createSignal(2);\n</script>\n<Box depth={1} items={Array.from({ length: n() }, (_, i) => i)} /><button onClick={() => setN(3)} />',
    'src/Box.pulse': `<script>
      import Box from './Box.pulse';
      const [log, setLog] = createSignal('');
      const add = (text) => setLog(log() + text + ' ');
    </script>
    <div>
      <b>{log}</b><slot />
      <Show when={props.depth > 0}>
        <List each={props.items} as="a">
          <Box depth={0}>
            <i class="around" onClick={() => add('a' + a)} />
            <u onClick={() => add('plain')}><i class="plain" onClick={() => add('and')} /></u>
            <List each={['x', 'y']} as="c">
              <i class="inside" onClick={() => add(c + index)} />
              <i class="both" onClick={() => add(a + c)} />
            </List>
            <List each={['x']} as="c"><i class="no-row" onClick={() => add('no')}>{c}</i></List>
            <p><List each={['x', 'y']} as="c">{c}<i class="deep" onClick={() => add('deep' + a + c)} /></List></p>
            <Show when={true}><i class="shown" onClick={() => add('shown' + a)} /></Show>
          </Box>
        </List>
      </Show>
    </div>`,
  });
  expect(errors).toEqual([]);
  const press = (row: number) => { for (const [name, per] of [['around', 1], ['plain', 1], ['inside', 2], ['both', 2], ['no-row', 1], ['deep', 2], ['shown', 1]] as const) all(`.${name}`)[row * per + per - 1]!.click(); };
  press(1);
  const row = (a: number) => `a${a} and plain y1 ${a}y no deep${a}y shown${a}`;
  expect(text('b')).toEqual([row(1), '', '']);
  all('button')[0]!.click();
  press(2);
  expect(text('b')).toEqual([`${row(1)} ${row(2)}`, '', '', '']);
  done();
});

test('a component whose only element is another component', async () => {
  const { errors, all, text, done } = await open({
    'src/pages/index.pulse': '<script>\n  import Outer from "../Outer.pulse";\n</script>\n<Outer /><Outer />',
    'src/Outer.pulse': '<script>\n  import Frame from "./Frame.pulse";\n  const [n, setN] = createSignal(0);\n</script>\n<Frame>text <b onClick={() => setN(n() + 1)}>{n}</b> more</Frame>',
    'src/Frame.pulse': '<script>\n  const [m, setM] = createSignal(0);\n</script>\n<slot /><em onClick={() => setM(m() + 1)}>{m}</em>',
  });
  all('b')[1]!.click(); all('em')[0]!.click();
  expect([errors, text('b'), text('em')]).toEqual([[], ['0', '1'], ['1', '0']]);
  done();
});

test('only the outermost element carries the handlers, and they need no search through ranges', async () => {
  const code: string = await new ComponentCompiler(createDefaultConfig()).compile(path.join(process.cwd(), 'src/A.pulse'), `<script>
    import B from './B.pulse';
    const f = () => {};
  </script>
  <B><p><u onClick={f}><i onClick={f} /></u></p><b>none here</b></B>`);
  // One for the component itself, and one for the <p>.
  expect([code.match(/\.__px = /g)?.length, /data-on-click="[^"]*\[/.test(code), code.includes('_$around')]).toEqual([2, false, false]);
});
