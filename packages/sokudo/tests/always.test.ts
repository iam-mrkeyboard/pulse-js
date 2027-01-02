/** `always(…)` runs now, and again when something that it read is different. Before v0.21 its name was `createEffect`. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { $, buildFixture, tick, type Fixture } from './helpers/fixture';

const MORE = '<button onClick={() => n++}>+</button>';
const EFFECT = "always(() => { const now = n; log.push(now); return () => log.push('-' + now); });";
/** [script, template, what <b> shows at first and after a click] */
const PAGES: Record<string, [script: string, template: string, first: string, then: string]> = {
  'without an import': [`let n = 1; const log = []; ${EFFECT}`, `<b>{log.join(' ')}</b>${MORE}`, '1', '1 -1 2'],
  'from sokudo/runtime': [`import { always } from 'sokudo/runtime'; let n = 1; const log = []; ${EFFECT}`, `<b>{log.join(' ')}</b>${MORE}`, '1', '1 -1 2'],
  'from sokudo': [`import { always } from 'sokudo'; let n = 1; const log = []; ${EFFECT}`, `<b>{log.join(' ')}</b>${MORE}`, '1', '1 -1 2'],
  'with another name': [`import { always as keep } from 'sokudo/runtime'; let n = 1; const log = []; ${EFFECT.replace('always', 'keep')}`, `<b>{log.join(' ')}</b>${MORE}`, '1', '1 -1 2'],
  'in a component with signals': ["const [n, setN] = createSignal(1), [log, setLog] = createSignal(''); always(() => { const now = n(); setLog((l) => l + now); });", '<b>{log}</b><button onClick={() => setN(2)}>+</button>', '1', '12'],
  'next to the old name': ["let n = 1, a = 0, b = 0; always(() => { a = n * 2; }); createEffect(() => { b = n * 3; });", `<b>{a} {b}</b>${MORE}`, '2 3', '4 6'],
  'a function of your own with that name': ["let n = 1; const always = (f) => f() + 1;", `<b>{always(() => n)}</b>${MORE}`, '2', '3'],
  'a function of your own from another file': ["import { always } from '../lib.js'; let n = 1;", `<b>{always(n)}</b>${MORE}`, 'mine 1', 'mine 2'],
  'a prop with that name': ["import Names from '../Names.soku'; let n = 1;", `<Names always={n} when={n + 1} />${MORE}`, '1 2', '2 3'],
};

describe('always', () => {
  const names = Object.keys(PAGES);
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture({
      'src/lib.js': 'export const always = (x) => `mine ${x}`;',
      'src/Names.soku': '<b>{always} {when}</b>',
      ...Object.fromEntries(names.map((name, i) => [`src/pages/p${i}.soku`, `<script>${PAGES[name]![0]}</script>\n<main>${PAGES[name]![1]}</main>`])),
      // Nothing else on this page needs a script.
      'src/pages/only.soku': "<script>always(() => { console.log('ran'); });</script>\n<main><b>x</b></main>",
      'src/pages/none.soku': "<script>console.log('ran');</script>\n<main><b>x</b></main>",
    });
  }, 30_000);
  afterAll(() => fx?.cleanup());

  names.forEach((name, i) => test(name, async () => {
    const [, , first, then] = PAGES[name]!;
    expect((await fx.hydrate(`p${i}`)).errors).toEqual([]);
    await tick();
    expect($('b')!.textContent).toBe(first);
    $('button')!.click();
    await tick();
    expect($('b')!.textContent).toBe(then);
  }));

  test('a page with nothing else gets its script', async () => {
    const scripts = (page: string) => fx.html(page).match(/<script[^>]* src=/g)?.length ?? 0;
    expect([scripts('only'), scripts('none')]).toEqual([1, 0]);
  });
});

const compile = (source: string) => new ComponentCompiler(createDefaultConfig({ root: '/app' })).compile('/app/src/A.soku', source).then(() => '', (error: Error) => error.message);

test('in a template it stops the build, and the old name does not', async () => {
  expect(await compile('<script>let n = 1;</script><p onClick={() => { n++; always(() => {}); }}>{n}</p>')).toContain('always(…) belongs in the script. There it runs now, and again when something that it read is different');
  expect(await compile("<script>import { always as keep } from 'sokudo/runtime'; let n = 1;</script><p onClick={() => { n++; keep(() => {}); }}>{n}</p>")).toContain('always(…) belongs in the script');
  expect(await compile('<script>let n = 1;</script><p onClick={() => { n++; createEffect(() => {}); }}>{n}</p>')).toBe('');
});

test('a message about a function that does not exist names the ones that do', async () => {
  expect(await compile('<script>onMount(() => {});</script><p></p>')).toContain('onMount does not exist. Sokudo has when, always, onCleanup, untrack, and runs the script once');
});
