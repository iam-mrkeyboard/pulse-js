/** Regression: `sokudo dev` pages use no inline scripts (work under script-src 'self'). */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DevServer, rewriteRuntimeImports } from '../src/server/dev-server';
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
    'src/pages/index.pulse': `<script>\n  const [n, setN] = createSignal(1);\n</script>\n<button onClick={() => setN(n() + 1)}>{n}</button>\n`,
    'src/lib/format.ts': `import { untrack } from 'sokudo/runtime';\nexport const format = (n: number): string => '#' + untrack(() => n);\n`,
    'src/lib/site.json': `{ "title": "json" }`,
  });
  const port = 40000 + Math.floor(Math.random() * 20000);
  const config = createDefaultConfig({ root, srcDir: './src', pages: { dir: './src/pages' }, devServer: { port, hmr: true, open: false } } as any);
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
  const ms = Number(printed.join('\n').match(/Ready in (\d+)ms/)?.[1]);
  // A test process takes far longer than 20 ms to get here, and seconds would print as a small number.
  expect(ms).toBeGreaterThan(20);
  expect(ms).toBeLessThanOrEqual(process.uptime() * 1000 + 1);
});

test('the page names the modules its entry imports, so they load together', async () => {
  const html = await (await fetch(base + '/')).text();
  const entry = await (await fetch(base + '/__sokudo/hydrate.js?page=src%2Fpages%2Findex.pulse')).text();
  const named = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  const imported = [...entry.matchAll(/from ["']([^"']+)["']/g)].map((m) => m[1]);
  expect(named).toEqual(imported);
});

test('files a component imports arrive as JavaScript the browser can load (#52)', async () => {
  const get = async (url: string) => {
    const r = await fetch(base + '/__modules/src/lib/' + url);
    return [r.status, r.headers.get('content-type'), (await r.text()).trim()];
  };
  const format = await get('format.ts');
  expect(format.slice(0, 2)).toEqual([200, 'application/javascript']);
  expect(format[2]).toContain('from "/runtime/core.js"');
  expect(format[2]).not.toContain(': number');
  expect(await get('format')).toEqual(format);
  expect(await get('site.json')).toEqual([200, 'application/javascript', 'export default { "title": "json" };']);
  expect((await get('missing'))[0]).toBe(404);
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
    expect(js).toContain("from '/runtime/core.js'");
    expect(js).toContain("from '/runtime/dom.js'");
    expect(js).not.toMatch(/from\s*['"]pulse(-framework)?\/runtime/);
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
    "import { Show } from 'sokudo/runtime/show';",
    "const h = import('sokudo/runtime/hydration');",
    "import x from 'sokudo/runtime/other';",
    "import { z } from 'pulse/runtime';",
    "const s = 'sokudo/runtime';",
  ].join('\n');
  expect(rewriteRuntimeImports(src)).toBe([
    "import { a } from '/runtime/core.js';",
    'import { b } from "/runtime/dom.js";',
    "import { List } from '/runtime/primitives/list.js';",
    "import { Show } from '/runtime/primitives/show.js';",
    "const h = import('/runtime/hydration.js');",
    "import x from 'sokudo/runtime/other';",
    "import { z } from '/runtime/core.js';",
    "const s = 'sokudo/runtime';",
  ].join('\n'));
});
