/** The runtime files of the npm package (dist/runtime), imported without the compiler. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildRuntime, entries } from '../scripts/build-runtime';

let dir: string;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-runtime-'));
  const result = await buildRuntime(dir);
  if (!result.success) throw new AggregateError(result.logs, 'runtime build failed');
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

test('List, Show and bindings react to a signal of the core file', async () => {
  const { createSignal } = await import(path.join(dir, 'core.js'));
  const { bind } = await import(path.join(dir, 'dom.js'));
  const { List } = await import(path.join(dir, 'primitives/list.js'));
  const { Show } = await import(path.join(dir, 'primitives/show.js'));
  const [n, setN] = createSignal(1);
  const text = document.createTextNode(''), list = document.createElement('div'), show = document.createElement('div');
  const el = (content: string) => Object.assign(document.createElement('p'), { textContent: content });
  bind(() => { text.data = String(n()); });
  list.append(List({ each: () => Array.from({ length: n() }, (_, i) => i), children: (i: number) => el(String(i)) }));
  show.append(Show({ when: () => n() > 1, children: () => el('yes') }));
  expect([text.data, list.textContent, show.textContent]).toEqual(['1', '0', '']);
  setN(3);
  expect([text.data, list.textContent, show.textContent]).toEqual(['3', '012', 'yes']);
});

test('every exported file is there, for production and without Node globals', () => {
  for (const name of entries) expect(fs.existsSync(path.join(dir, `${name}.js`))).toBe(true);
  const files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith('.js'));
  const code = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  expect(code).not.toMatch(/\bprocess\.|Duplicate key|Server and client rows differ/);
});
