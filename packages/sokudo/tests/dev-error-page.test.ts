/** `sokudo dev` says why a page cannot be built, and where (#46). */
import { afterAll, beforeAll, expect, test } from 'bun:test';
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
    'src/pages/browser.pulse': '<script>\n  const width = window.matchMedia("(x)").nothing.here;\n</script>\n<p>{width}</p>',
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
  return { status: response.status, title: text('h1'), place: text('.location')?.replace('📄 ', ''), line: text('.code-line.error'), hydrates: html.includes('/__sokudo/hydrate.js') };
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

test('a page that may need a real browser is still sent', async () => {
  expect(await shown('/browser')).toMatchObject({ status: 200, hydrates: true });
});

test('after the file is saved without the mistake, the page works', async () => {
  fs.writeFileSync(path.join(root, 'src/pages/name.pulse'), '<p>fixed</p>');
  expect(await dev.get('/name')).toContain('<p>fixed</p>');
});
