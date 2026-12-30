/** Regression: `sokudo dev` pages use no inline scripts (work under script-src 'self'). */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DevServer } from '../src/server/dev-server';
import { rewriteRuntimeImports } from '../src/server/packages';
import { ErrorOverlay } from '../src/server/error-overlay';
import { createDefaultConfig } from '../src/bundler/types';
import { writeFiles } from './helpers/fixture';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

const inlineScripts = (html: string) =>
  (html.match(/<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/g) || []).length;

let root = '';
let dev: DevServer;
let base = '';
const origLog = console.log;
const printed: string[] = [];

beforeAll(async () => {
  // The test preload installs happy-dom's Response/fetch globally; Bun.serve needs
  // the native ones. The dev server's SSR re-registers the DOM keeping them.
  if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-dev-csp-'));
  writeFiles(root, {
    'src/pages/index.pulse': `<script>\n  const [n, setN] = createSignal(1);\n</script>\n<button style="margin: 1px" title={n()} onClick={() => setN(n() + 1)}>{n}</button><i style={'top:' + n() + 'px'}></i>\n<style>button { color: red }</style>\n`,
  });
  writeFiles(root, { 'src/pages/other.pulse': '<b>other</b>\n<style>b { color: blue }</style>\n' });
  const port = 40000 + Math.floor(Math.random() * 20000);
  const config = createDefaultConfig({ root, srcDir: './src', pages: { dir: './src/pages' }, devServer: { port, hmr: true } });
  console.log = (...args) => { printed.push(args.join(' ')); };
  const { ensureSSRDom } = await import('../src/server/ssr');
  ensureSSRDom();
  dev = new DevServer(config);
  await dev.start();
  base = `http://localhost:${port}`;
});
afterAll(() => {
  dev?.stop();
  console.log = origLog;
  fs.rmSync(root, { recursive: true, force: true });
});

test('the startup time is the age of the process in milliseconds', () => {
  const [, time, unit] = Bun.stripANSI(printed.join('\n')).match(/Ready in ([\d.]+) (ms|s)\b/) ?? [];
  const ms = Number(time) * (unit === 's' ? 1000 : 1);
  // A test process takes far longer than 20 ms to get here, and seconds would print as a small number.
  expect(ms).toBeGreaterThan(20);
  expect(ms).toBeLessThanOrEqual(process.uptime() * 1000 + 10);
});

test('the page names the modules its entry imports, so they load together', async () => {
  const html = await (await fetch(base + '/')).text();
  const entry = await (await fetch(base + '/__sokudo/hydrate.js?page=src%2Fpages%2Findex.pulse')).text();
  const named = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  const imported = [...entry.matchAll(/from ["']([^"']+)["']/g)].map((m) => m[1]);
  expect(named).toEqual(imported);
});

test('styles are in a stylesheet, as in a build', async () => {
  const html = await (await fetch(base + '/')).text();
  expect(html).not.toContain('<style');
  expect(html).not.toMatch(/\sstyle="/);
  const sheet = await fetch(base + html.match(/<link rel="stylesheet" href="([^"]+)">/)![1]);
  expect(sheet.headers.get('content-type')).toContain('text/css');
  const css = await sheet.text(), scope = css.match(/button\.(s-\w+) \{/)![1];
  expect(html).toMatch(new RegExp(`<button class="ps-\\w+ ${scope}"`));
  expect(css).toContain(':not(#_#_#_){margin: 1px}');
  expect(css).toContain(':not(#_#_#_){top: 1px}');
  expect((await fetch(base + '/__sokudo/page.css?page=nope')).status).toBe(404);
});

test('pages that load at the same time each get their own styles', async () => {
  // As after a save, when every open tab reloads.
  const pages = await Promise.all(['/', '/other', '/', '/other'].map(async (url) => (await fetch(base + url)).text()));
  const sheets = await Promise.all(pages.map(async (html) => (await fetch(base + html.match(/<link rel="stylesheet" href="([^"]+)">/)![1])).text()));
  expect(sheets.map((css) => [css.includes('color: red'), css.includes('color: #00f')])).toEqual([[true, false], [false, true], [true, false], [false, true]]);
});

describe('dev server without inline scripts', () => {
  test('page: external scripts only, no import map', async () => {
    const html = await (await fetch(base + '/')).text();
    expect(inlineScripts(html)).toBe(0);
    expect(html).not.toContain('importmap');
    expect(html).toContain('<script type="module" src="/__sokudo/hydrate.js?page=src%2Fpages%2Findex.pulse"></script>');
    expect(html).toContain('<script type="module" src="/__sokudo_client.js"></script>');
  });

  test('hydration entry imports the page and the runtime by URL', async () => {
    const r = await fetch(base + '/__sokudo/hydrate.js?page=src%2Fpages%2Findex.pulse');
    expect(r.headers.get('content-type')).toContain('javascript');
    const js = await r.text();
    expect(js).toContain('import Page from "/__modules/src/pages/index.pulse"');
    expect(js).toContain("from '/runtime/hydration.js'");
    expect((await fetch(base + '/__sokudo/hydrate.js?page=..%2F..%2Fetc%2Fpasswd.pulse')).status).toBe(400);
    expect((await fetch(base + '/__sokudo/hydrate.js')).status).toBe(400);
  });

  test('served modules import the runtime by URL (no bare specifiers)', async () => {
    const js = await (await fetch(base + '/__modules/src/pages/index.pulse')).text();
    expect(js).toContain('from "/runtime/core.js"');
    expect(js).toContain('from "/runtime/dom.js"');
    expect(js).not.toMatch(/from\s*['"]sokudo\//);
  });

  test('only file names say pulse', async () => {
    const page = await (await fetch(base + '/')).text();
    const urls = [...page.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));
    const served = [page, ...await Promise.all([...urls, '/__modules/src/pages/index.pulse', '/runtime/core.js', '/runtime/dom.js', '/runtime/hydration.js', '/runtime/primitives/list.js', '/runtime/primitives/show.js']
      .map(async (url) => (await fetch(base + url)).text()))];
    served.push(ErrorOverlay.generateHTML({ type: 'compile', file: 'x.pulse', message: 'boom' } as any));
    expect(served.length).toBeGreaterThan(9);
    for (const text of served) expect(text.match(/.{0,40}(?<!\.)pulse.{0,20}/i)).toBeNull();
  });

  test('error overlay page has no inline script', async () => {
    const html = ErrorOverlay.generateHTML({ type: 'compile', file: 'x.pulse', message: 'boom' } as any);
    expect(inlineScripts(html)).toBe(0);
    expect(html).toContain('<script src="/__sokudo/overlay.js"></script>');
    expect(await (await fetch(base + '/__sokudo/overlay.js')).text()).toContain('/__sokudo_hmr');
  });
});

test('saving a file reloads the page with the new content (#13)', async () => {
  const file = path.join(root, 'src/pages/index.pulse'), before = fs.readFileSync(file, 'utf8');
  const socket = new WebSocket(base.replace('http', 'ws') + '/__sokudo_hmr');
  try {
    const reload = new Promise<void>((resolve, reject) => {
      socket.onmessage = (event) => { if (JSON.parse(String(event.data)).type === 'full-reload') resolve(); };
      setTimeout(() => reject(new Error('no reload message')), 5000);
    });
    await new Promise((resolve) => { socket.onopen = resolve; });
    fs.writeFileSync(file, before.replace('{n}</button>', '{n} edited</button>'));
    await reload;
    expect(await (await fetch(base + '/')).text()).toContain('edited</button>');
  } finally {
    socket.close();
    fs.writeFileSync(file, before);
  }
});

test('rewriteRuntimeImports maps every runtime entry', () => {
  const src = [
    "import { a } from 'sokudo/runtime';",
    'import { b } from "sokudo/runtime/dom";',
    "import { List } from 'sokudo/runtime/list';",
    "import { signal } from 'sokudo/runtime/core';",
    "export { all } from 'sokudo';",
    "import { Show } from 'sokudo/runtime/show';",
    "const h = import('sokudo/runtime/hydration');",
    "import x from 'sokudo/runtime/other';",
    "const s = 'sokudo/runtime', sample = `import { createSignal } from 'sokudo/runtime'`;",
  ].join('\n');
  expect(rewriteRuntimeImports(src)).toBe([
    'import { a } from "/runtime/core.js";',
    'import { b } from "/runtime/dom.js";',
    'import { List } from "/runtime/primitives/list.js";',
    'import { signal } from "/runtime/core.js";',
    'export { all } from "/runtime/index.js";',
    'import { Show } from "/runtime/primitives/show.js";',
    'const h = import("/runtime/hydration.js");',
    "import x from 'sokudo/runtime/other';",
    "const s = 'sokudo/runtime', sample = `import { createSignal } from 'sokudo/runtime'`;",
  ].join('\n'));
});
