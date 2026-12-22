/** A page names every file it needs at the start, so the browser does not find them one by one. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { buildFixture, type Fixture } from './helpers/fixture';

let fx: Fixture;
beforeAll(async () => {
  const page = (setup: string) => `<script>\n${setup}\nconst [n, setN] = createSignal(base);\n</script>\n<button onClick={() => setN(n() + 1)}>{n}</button>\n`;
  fx = await buildFixture({
    'src/base.js': 'export const base = 1;\n',
    'src/later.js': 'export const later = "loaded on click";\n',
    'src/pages/index.pulse': page("import { base } from '../base.js';\nconst load = () => import('../later.js');"),
    'src/pages/other.pulse': page("import { base } from '../base.js';"),
    'src/pages/plain.pulse': '<p>no JavaScript</p>\n',
  });
});
afterAll(() => fx?.cleanup());

const preloads = (page?: string) => [...fx.html(page).matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
const code = (url: string) => fs.readFileSync(path.join(fx.dist, url), 'utf8');

test('the preloads are the entry and everything it imports, each once', () => {
  for (const page of ['index', 'other']) {
    const urls = preloads(page);
    expect(fx.html(page)).toContain(`<script type="module" src="${urls[0]}">`);
    expect(urls.length).toBeGreaterThan(1);
    expect(new Set(urls).size).toBe(urls.length);
    const imported = urls.flatMap((url) => [...code(url).matchAll(/(?:from|import)\s*"\.\/([^"]+)"/g)].map((m) => '/assets/' + m[1]));
    expect(new Set(imported)).toEqual(new Set(urls.slice(1)));
  }
});

test('a file loaded with import() is not preloaded', () => {
  const later = fs.readdirSync(path.join(fx.dist, 'assets')).find((f) => f.endsWith('.js') && code('/assets/' + f).includes('loaded on click'));
  expect(later).toBeDefined();
  expect(preloads().some((url) => url.endsWith(later!))).toBe(false);
});

test('a page without JavaScript preloads nothing, and the manifest agrees', () => {
  expect(preloads('plain')).toEqual([]);
  for (const page of fx.result.manifest.pages.values()) {
    const inPage = [...page.html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m: any) => m[1]);
    expect(page.preloads).toEqual(inPage);
  }
});
