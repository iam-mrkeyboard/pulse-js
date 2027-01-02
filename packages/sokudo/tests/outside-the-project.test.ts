/** `sokudo dev` in a monorepo: an app that imports `../../../shared/util` works as it does in a build (#305). */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { startDev, type Dev } from './helpers/dev';
import { writeFiles } from './helpers/fixture';

let dev: Dev, folder: string;
const until = async (ready: () => boolean | Promise<boolean>) => { for (let i = 0; i < 100 && !await ready(); i++) await Bun.sleep(20); };

beforeAll(async () => {
  // The name has characters that a URL reads in another way.
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo mono#-')));
  writeFiles(folder, {
    'shared/util.ts': `import { MARK } from './deep/mark';\nexport const LABEL: string = 'SHARED' + MARK;\nexport const count = { runs: (globalThis.__runs = (globalThis.__runs ?? 0) + 1) };`,
    'shared/deep/mark.ts': `export const MARK = '!';`,
    'shared/Badge.soku': `<script>\n  import { LABEL } from './util';\n  import words from './words.json';\n  let n = 0;\n</script>\n<button class="badge" onClick={() => n++}>{words.hello} {LABEL} {n}</button>\n<style>.badge { color: teal; }</style>`,
    'shared/words.json': '{ "hello": "Hi" }',
    'shared/theme.css': 'body { color: navy; }',
    'shared/secret.ts': `export const KEY = 'private';`,
    'app/src/pages/index.soku': `<script lang="ts">\n  import '../../../shared/theme.css';\n  import Badge from '../../../shared/Badge.soku';\n  import { LABEL } from '../../../shared/util.ts';\n  let n = 0;\n</script>\n<main><button id="b" onClick={() => n++}>{LABEL}:{n}</button><Badge /></main>`,
    'app/src/pages/plain.soku': `<script>\n  import { MARK } from '../../../shared/deep/mark';\n</script>\n<p>{MARK}</p>`,
  });
  dev = await startDev(createDefaultConfig({ root: path.join(folder, 'app') }));
});
afterAll(() => { dev.stop(); fs.rmSync(folder, { recursive: true }); });

test('the page works in the browser, and each shared file runs once', async () => {
  (globalThis as any).__runs = 0;
  const { problems } = await dev.open('/');
  expect(problems).toEqual([]);
  expect((globalThis as any).__runs).toBe(2); // On the server, and here.
  for (const [selector, text] of [['#b', 'SHARED!:1'], ['.badge', 'Hi SHARED! 1']] as const) {
    const button = document.querySelector<HTMLElement>(selector)!;
    button.click();
    await Bun.sleep(1);
    expect(button.textContent).toBe(text);
  }
});

test('only files that code imports are sent', async () => {
  const code = await dev.get('/__modules/src/pages/index.soku'), url = /\/__modules\/@outside\/[^"]+util\.ts/.exec(code)![0];
  expect(await dev.get(url)).toContain('SHARED');
  for (const other of [url.replace('util', 'secret'), '/__modules/@outside/secret.ts', '/__modules/..%2f..%2fshared/secret.ts', '/__modules/%2e%2e/shared/secret.ts', '/__modules/@outside/..%2f..%2f..%2fshared/secret.ts']) {
    expect(await dev.get(other)).not.toContain('private');
  }
});

test('saving a shared file reloads the page, and shared CSS updates the styles', async () => {
  const messages: string[] = [], socket = new WebSocket(`${dev.base.replace('http', 'ws')}/__sokudo_hmr`);
  socket.onmessage = ({ data }) => { messages.push(JSON.parse(data).type); };
  await dev.get('/');
  await until(() => socket.readyState === WebSocket.OPEN);
  const save = async (file: string, code: string, type: string) => {
    messages.length = 0;
    fs.writeFileSync(path.join(folder, 'shared', file), code);
    await until(() => messages.includes(type));
    expect(messages).toContain(type);
  };
  await save('theme.css', 'body { color: #ff0000; }', 'css-update');
  expect(await dev.get('/__sokudo/page.css?page=src%2Fpages%2Findex.soku')).toMatch(/color:\s*(?:red|#f00)/);
  await save('words.json', '{ "hello": "Bye" }', 'full-reload');
  expect(await dev.get('/')).toContain('Bye');
  // A page without a script for the browser as well.
  expect(await dev.get('/plain')).toContain('!');
  await save('deep/mark.ts', `export const MARK = '?';`, 'full-reload');
  expect(await dev.get('/plain')).toContain('?');
  // A file that no page uses.
  messages.length = 0;
  fs.writeFileSync(path.join(folder, 'shared/secret.ts'), `export const KEY = 'other';`);
  await Bun.sleep(250);
  expect(messages).toEqual([]);
  socket.close();
});
