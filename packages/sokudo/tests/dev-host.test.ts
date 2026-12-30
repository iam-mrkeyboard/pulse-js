/** What `sokudo dev` and `sokudo preview` answer, and to whom. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { createDefaultConfig } from '../src/bundler/types';
import { DevServer } from '../src/server/dev-server';
import { addresses, refusal } from '../src/server/hosts';
import { ensureSSRDom } from '../src/server/ssr';
import { writeFiles } from './helpers/fixture';

let root = '', base = '', dev: DevServer;
const port = 20000 + Math.floor(Math.random() * 15000);
const get = async (url: string, headers: Record<string, string> = {}) => {
  const r = await fetch(base + url, { headers });
  return [r.status, r.headers.get('content-type')?.split(';')[0], (await r.text()).trim()] as const;
};
const status = async (url: string) => (await get(url))[0];

beforeAll(async () => {
  // Servers need Bun's own Response and fetch, not those of the test DOM.
  if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
  ensureSSRDom();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-dev-host-'));
  writeFiles(root, {
    'src/pages/index.pulse': `<script>
import { format } from '../lib/format';
import '../lib/set.up';
import site from '../lib/site.json';
import pkg from '../../package.json';
</script>
<p>{format(1)} {site.title} {pkg.name}</p>`,
    'src/lib/format.ts': `import { untrack } from 'sokudo/runtime';\nexport const format = (n: number): string => '#' + untrack(() => n);\n`,
    'src/lib/set.up.ts': 'export {};',
    'src/lib/site.json': '{ "title": "json" }',
    'src/lib/private.json': '{ "key": "SECRET" }',
    'src/a b.js': 'export const a = 1;',
    'src/.hidden/x.ts': 'export const x = "SECRET";',
    'src/notes.txt': 'SECRET',
    'package.json': '{ "name": "root" }',
    'other.json': '{ "key": "SECRET" }',
    'tool.config.ts': 'export default "SECRET";',
    '.env': 'KEY=SECRET',
    '.env.ts': 'export default "SECRET";',
    'public/ok.txt': 'ok',
  });
  dev = new DevServer(createDefaultConfig({ root, devServer: { port, allowedHosts: ['demo.example.com', '.tunnel.dev'] } }));
  await dev.start();
  base = `http://localhost:${port}`;
});
afterAll(() => {
  dev?.stop();
  fs.rmSync(root, { recursive: true, force: true });
});

test('files a page imports arrive as JavaScript the browser can load (#52)', async () => {
  // A browser asks for the page's module first.
  expect(await status('/__modules/package.json')).toBe(404);
  expect(await get('/__modules/src/pages/index.pulse')).toEqual([200, 'application/javascript', expect.stringContaining('"/__modules/src/lib/format.ts"')]);

  const format = await get('/__modules/src/lib/format.ts');
  expect(format).toEqual([200, 'application/javascript', expect.stringContaining('from "/runtime/core.js"')]);
  expect(format[2]).not.toContain(': number');
  expect(await get('/__modules/src/lib/format')).toEqual(format);
  expect(await status('/__modules/src/lib/set.up')).toBe(200);
  expect(await get('/__modules/src/lib/site.json')).toEqual([200, 'application/javascript', expect.stringContaining('{title:"json"}')]);
  expect(await get('/__modules/package.json')).toEqual([200, 'application/javascript', expect.stringContaining('{name:"root"}')]);
  expect((await get('/__modules/src/a%20b.js'))[2]).toContain('const a = 1');
});

test('nothing else in the project is sent', async () => {
  const urls = ['.env', '.env.ts', 'other.json', 'tool.config.ts', 'src/notes.txt', 'src/lib/private.json', 'src/lib/private', 'src/.hidden/x.ts', 'src/%2ehidden/x.ts',
    'src/..%2f.env.ts', 'src/..%2ftool.config.ts', 'src/..%5ctool.config.ts', 'src/%2e%2e/tool.config.ts', `..%2f${path.basename(root)}%2f.env`, '%', 'src'].map((file) => `/__modules/${file}`);
  urls.push('/.env', '/public/../.env', '/..%2f.env', '/components/../.env', `/__component?path=${encodeURIComponent(path.join(root, '.env'))}`, '/__component?path=/etc/hostname');
  for (const url of urls) {
    const [code, , text] = await get(url);
    expect([url, code, text.includes('SECRET')]).toEqual([url, 404, false]);
  }
  expect(await get('/ok.txt')).toEqual([200, 'text/plain', 'ok']);
});

describe('who gets an answer', () => {
  const ask = (host: string | undefined, headers: Record<string, string> = {}, options = {}) =>
    refusal({ headers: new Map(Object.entries({ ...(host && { host }), ...headers })) } as any, { host: 'localhost', ...options });

  test('names of this computer and addresses do, unknown names do not', async () => {
    for (const host of ['localhost:3000', 'LOCALHOST', 'app.localhost:3000', '127.0.0.1:3000', '192.168.1.20:3000', '[::1]:3000']) expect([host, ask(host)]).toEqual([host, undefined]);
    for (const host of ['evil.example', 'localhost.evil.example:3000', '127.0.0.1.evil.example', 'evillocalhost', undefined, '']) expect([host, !!ask(host)]).toEqual([host, true]);
    expect((await get('/', { Host: 'evil.example' })).slice(0, 2)).toEqual([403, 'text/plain']);
  });

  test('allowedHosts and host add names', async () => {
    const options = { host: 'my-pc.local', allowedHosts: ['Demo.example.com', '.tunnel.dev'] };
    for (const host of ['my-pc.local:3000', 'demo.example.com', 'tunnel.dev', 'a.b.tunnel.dev']) expect([host, ask(host, {}, options)]).toEqual([host, undefined]);
    for (const host of ['x.demo.example.com', 'eviltunnel.dev']) expect([host, !!ask(host, {}, options)]).toEqual([host, true]);
    expect((await get('/', { Host: 'demo.example.com' }))[0]).toBe(200);
  });

  test('a page of another site cannot open the reload connection', () => {
    const connect = (origin: string, options = {}) => !ask('localhost:3000', { upgrade: 'websocket', origin }, options);
    expect(connect('http://localhost:3000')).toBe(true);
    expect(connect('https://a.tunnel.dev', { allowedHosts: ['.tunnel.dev'] })).toBe(true);
    for (const origin of ['http://evil.example', 'http://localhost:4000', 'http://evil.example/://localhost:3000', 'null']) expect([origin, connect(origin)]).toEqual([origin, false]);
  });
});

test('the server listens on this computer only, unless told otherwise', async () => {
  const other = Object.values(os.networkInterfaces()).flat().find((a) => a?.family === 'IPv4' && !a.internal)?.address;
  if (other) expect(await fetch(`http://${other}:${port}/ok.txt`).then((r) => r.status, () => 'refused')).toBe('refused');
  expect(createDefaultConfig().devServer.host).toBe('localhost');
  expect(addresses('localhost', 3000)).toContain('use --host');
  expect(addresses('0.0.0.0', 3000)).toContain('http://localhost:3000');
  if (other) expect(addresses('0.0.0.0', 3000)).toContain(`http://${other}:3000`);
});
