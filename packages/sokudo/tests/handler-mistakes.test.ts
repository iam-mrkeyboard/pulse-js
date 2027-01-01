/** Handlers in quotes are HTML text (#119), and an event that browsers do not have is named (#160). */
import { expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { startDev } from './helpers/dev';
import { buildFixture, writeFiles } from './helpers/fixture';

test('character references in quotes are decoded, and in braces they are code', async () => {
  const fx = await buildFixture({ 'src/pages/index.pulse': `<script>
    const [text, setText] = createSignal('');
    const add = (more) => setText(text() + more);
  </script>
  <main><b title="{text() + &quot;!&quot;}">{text}</b>
    <i onclick="add(&quot;a&quot;)" />
    <i onClick="1 &lt; 2 &amp;&amp; add('b')" />
    <i onClick="{() => add(&#39;c&#39;)}" />
    <i onClick={() => add('&quot;')} />
  </main>` });
  const { errors } = await fx.hydrate();
  for (const el of document.querySelectorAll('i')) el.click();
  expect([errors, document.querySelector('b')!.textContent, document.querySelector('b')!.title]).toEqual([[], 'abc&quot;', 'abc&quot;!']);
  fx.cleanup();
});

/** The warnings for a component with these attributes on a button. */
async function warnings(markup: string): Promise<string[]> {
  const said: string[] = [], spy = spyOn(console, 'warn').mockImplementation((text) => { said.push(text); });
  await new ComponentCompiler(createDefaultConfig()).compile(path.join(process.cwd(), 'src/A.pulse'), `<script>\n  const f = () => {};\n</script>\n${markup}`);
  spy.mockRestore();
  return said;
}

test('an event that would never come is a warning, with the right name', async () => {
  expect(await warnings('<div>\n  <button onDoubleClick={f}>x</button>\n</div>')).toEqual(['⚠ onDoubleClick on <button> never runs, because browsers have no such event. Did you mean onDblclick? (src/A.pulse:5:3)']);
  const meant = async (name: string) => /Did you mean (\w+)/.exec((await warnings(`<input ${name}={f} />`))[0] ?? '')?.[1];
  const names: Record<string, string> = {
    onChnage: 'onChange', onClik: 'onClick', onSubmitt: 'onSubmit', onInptu: 'onInput', onKeyDwon: 'onKeydown', onMouseEntr: 'onMouseenter', onScrol: 'onScroll',
    'on:click': 'onClick', 'on:click|once': 'onClick', onClickCapture: 'onClick', onBlurCapture: 'onBlur',
  };
  expect(Object.fromEntries(await Promise.all(Object.keys(names).map(async (name) => [name, await meant(name)])))).toEqual({ ...names, onSubmitt: undefined });
});

test('other names are left alone: they can be events of the page itself', async () => {
  const right = ['onClick', 'onclick', 'onDblclick', 'onGotPointerCapture', 'onKeyDown', 'onFocusIn', 'onCut', 'onSaved', 'onClosed', 'onOpen', 'onSelected', 'onLoaded', 'onPlan', 'onMove', 'onUpdate', 'onItem-added'];
  expect(await warnings(`<b ${right.map((name) => `${name}={f}`).join(' ')} />`)).toEqual([]);
  // An element of a library can have any event.
  expect(await warnings('<my-field onChnage={f} />')).toEqual([]);
});

test('an error in a handler names the handler, and the others still run', async () => {
  // One listener serves the whole document: that of the first copy of the runtime that asked, also one that
  // rendered the page for a build. So each page has an event of its own, and the first is never built.
  const page = (event: string) => `<script>
    const [n, setN] = createSignal(0);
  </script>
  <main ${event}={() => setN(n() + 1)}><p><button ${event}={() => { throw new Error('boom'); }}>{n}</button></p></main>`;
  /** What an event logs, and what the page shows then. */
  const send = (event: string) => {
    const said: string[] = [], spy = spyOn(console, 'error').mockImplementation((...args) => { said.push(args.join(' ')); }), button = document.querySelector('button')!;
    button.dispatchEvent(new Event(event, { bubbles: true }));
    spy.mockRestore();
    return [said, button.textContent];
  };
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-handlers-')));
  writeFiles(root, { 'src/pages/index.pulse': page('onAuxclick') });
  const dev = await startDev(createDefaultConfig({ root }));
  try {
    expect((await dev.open('/')).problems).toEqual([]);
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    expect(send('auxclick')).toEqual([['[Sokudo] Error in an onAuxclick handler on <button>: Error: boom'], '1']);
    // The <p> has no handler, which is no mistake. One that is gone is.
    const said = [warn.mock.calls.length];
    document.querySelector('p')!.setAttribute('data-on-auxclick', 'gone:0');
    send('auxclick');
    expect([...said, ...warn.mock.calls.map(([text]) => text)]).toEqual([0, '[Sokudo] No handler gone:0 for']);
    warn.mockRestore();
  } finally { dev.stop(); fs.rmSync(root, { recursive: true, force: true }); }
  // A production build leaves the names out, and does not say that it was an effect.
  const fx = await buildFixture({ 'src/pages/index.pulse': page('onDragend') });
  expect((await fx.hydrate()).errors).toEqual([]);
  expect(send('dragend')).toEqual([['[Sokudo] Error in your code: Error: boom'], '1']);
  fx.cleanup();
});
