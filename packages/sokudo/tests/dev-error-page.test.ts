/** `sokudo dev` says why a page cannot be built, and where (#46). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { startDev, type Dev } from './helpers/dev';
import { writeFiles } from './helpers/fixture';

let root = '', dev: Dev;
beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-errors-')));
  writeFiles(root, {
    'src/pages/name.pulse': '<script>\n  const [a, setA] = createSignal(1);\n</script>\n<main>\n  <p>{fmt(a())}</p>\n</main>',
    'src/pages/part.pulse': "<script>\n  import Bad from '../components/Bad.pulse';\n</script>\n<Bad />",
    'src/components/Bad.pulse': '<div>\n  <p>open\n</div>\n</section>',
    'src/pages/import.pulse': "<script>\n  import { x } from '../nothing.js';\n</script>\n<p>{x}</p>",
    'src/pages/browser.pulse': '<script>\n  const [width] = createSignal(window.server.width);\n</script>\n<p>{width}</p>\n<style>p { color: teal; }</style>',
    'src/pages/static.pulse': '<script>\n  const user = null;\n</script>\n<p>{user.name}</p>',
    'src/pages/mixed.pulse': "<script>\n  import Count from '../components/Count.pulse';\n  const user = null;\n</script>\n<p>{user.name}<Count /></p>",
    'src/components/Count.pulse': '<script>\n  const [n, setN] = createSignal(0);\n</script>\n<b onClick={() => setN(n() + 1)}>{n}</b>',
    'src/pages/tag.pulse': '<p>{"<b>"}</p>\n<i>{nope}</i>',
  });
  dev = await startDev(createDefaultConfig({ root }));
});
afterAll(() => { dev?.stop(); fs.rmSync(root, { recursive: true, force: true }); });

/** What the error page shows. */
const shown = async (url: string) => {
  const response = await fetch(dev.base + url), html = await response.text(), page = document.createElement('div');
  page.innerHTML = html.slice(html.indexOf('<body>'));
  const text = (selector: string) => page.querySelector(selector)?.textContent.trim().replace(/\s+/g, ' ');
  return { status: response.status, title: text('h1'), place: text('.location')?.replace('📄 ', ''), line: text('.code-line.error'), suggestion: text('.suggestion-text'), hydrates: html.includes('/__sokudo/hydrate.js') };
};

test('the reason, the file and the line, for a page and for a component in it', async () => {
  expect(await shown('/name')).toMatchObject({ status: 500, title: expect.stringContaining('{fmt(a())} uses fmt, which the script does not declare'), place: 'src/pages/name.pulse:5', line: '5 <p>{fmt(a())}</p>', hydrates: false });
  expect(await shown('/part')).toMatchObject({ status: 500, title: expect.stringContaining('</section> closes nothing'), place: 'src/components/Bad.pulse:4', line: '4 </section>', hydrates: false });
  // Code in the page is text, not markup.
  expect(await shown('/tag')).toMatchObject({ place: 'src/pages/tag.pulse:2', line: '2 <i>{nope}</i>' });
});

test('an import that is not there', async () => {
  const { status, title, place, line } = await shown('/import');
  expect([status, title?.includes('../nothing.js'), place, line]).toEqual([500, true, 'src/pages/import.pulse:2', "2 import { x } from '../nothing.js';"]);
});

describe('a page that throws while it renders (#159)', () => {
  const reason = "server rendering failed: undefined is not an object (evaluating 'window.server.width')";
  const hint = "If the page can only run in a browser, set build.ssrErrors to 'warn'.";
  /** The lines in the terminal about a page. */
  const said = ({ printed }: Dev, url: string) => printed.flatMap((text) => text.split('\n')).filter((line) => line.includes(` ${url} `)).map((line) => line.replace(/^\s*[\d:]+\s+/, '').replace(/\s+/g, ' '));

  test('stops a build, so the page shows why, and what to do', async () => {
    expect(await shown('/browser')).toMatchObject({ status: 500, title: reason, place: 'src/pages/browser.pulse', suggestion: hint, hydrates: false });
    expect(said(dev, '/browser')).toEqual([`✗ /browser ${reason}. ${hint}`]);
    // Without a script, that would not help. The script can be a component's.
    const title = "server rendering failed: null is not an object (evaluating 'user.name')";
    expect(await shown('/static')).toMatchObject({ status: 500, title, suggestion: undefined, hydrates: false });
    expect(await shown('/mixed')).toMatchObject({ status: 500, title, suggestion: hint });
  });

  test("with ssrErrors: 'warn' it is sent empty, and its script fills it, as in a build", async () => {
    const config = createDefaultConfig({ root, build: { ssrErrors: 'warn' } }), warned = await startDev(config);
    try {
      const html = await warned.get('/browser');
      expect(html).toContain('<div id="app"></div>');
      expect(html).not.toContain('style=');
      expect(await warned.get(/href="(\/__sokudo\/page\.css[^"]*)"/.exec(html)![1]!)).toContain('teal');
      expect(said(warned, '/browser')).toEqual([`⚠ /browser ${reason}. The page is empty until its script runs.`]);
      const { file, failed } = await warned.save(/src="(\/__sokudo\/hydrate[^"]+)"/.exec(html)![1]!);
      document.body.innerHTML = '<div id="app"></div>';
      // What only the browser has.
      Object.assign(window, { server: { width: 8 } });
      try { await import(file); } finally { delete (window as any).server; }
      expect([failed, document.querySelector('#app')!.textContent.trim()]).toEqual([[], '8']);
      // Nothing would ever fill a page without a script.
      expect(await Promise.all(['/static', '/mixed'].map(async (url) => (await fetch(warned.base + url)).status))).toEqual([500, 200]);
    } finally { warned.stop(); }
  });
});

test('after the file is saved without the mistake, the page works', async () => {
  fs.writeFileSync(path.join(root, 'src/pages/name.pulse'), '<p>fixed</p>');
  expect(await dev.get('/name')).toContain('<p>fixed</p>');
});
