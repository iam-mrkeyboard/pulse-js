/** Where the build may write: never over the project's own files (#168). */
import { afterEach, beforeEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from '../src/bundler/index';
import { holds } from '../src/bundler/out-dir';
import { createDefaultConfig, type SokudoConfig } from '../src/bundler/types';
import { writeFiles } from './helpers/fixture';

let root = '';
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-out-')));
  writeFiles(root, { 'src/pages/index.pulse': '<h1>Home</h1>', 'src/index.html': 'mine', 'index.html': 'mine', 'manifest.json': 'mine' });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const files = () => (fs.readdirSync(root, { recursive: true }) as string[]).filter((name) => fs.statSync(path.join(root, name)).isFile())
  .sort().map((name) => [name, fs.readFileSync(path.join(root, name), 'utf8')]);
const run = (config: Partial<SokudoConfig>) => build(createDefaultConfig({ root, ...config }));

test('a build into the project or its sources fails before it writes anything', async () => {
  const before = files();
  for (const [outDir, what] of [
    ['./src', 'srcDir'], ['src/', 'srcDir'], [path.join(root, 'src'), 'srcDir'], ['./src/pages', 'the pages'],
    ['.', 'the whole project'], ['..', 'the whole project'],
  ]) {
    const { success, errors } = await run({ outDir });
    expect([outDir, success, errors.map(({ file, message }) => `${file}: ${message}`)]).toEqual([outDir, false, [
      `Config: outDir is ${path.resolve(root, outDir)}, which holds ${what}, so nothing was built. Use a folder of its own, such as ./dist.`,
    ]]);
  }
  expect(files()).toEqual(before);
});

test('a folder of its own works, wherever it is', async () => {
  for (const outDir of ['./dist', './src/dist', './public/site', '..dist', './srcs']) {
    const { success, warnings } = await run({ outDir });
    expect([outDir, success, warnings]).toEqual([outDir, true, []]);
    expect(fs.existsSync(path.join(root, outDir, 'index.html'))).toBe(true);
  }
  expect(fs.readFileSync(path.join(root, 'src/index.html'), 'utf8')).toBe('mine');
});

test('outDir and publicDir in one folder builds, with one warning', async () => {
  writeFiles(root, { 'public/logo.txt': 'logo' });
  for (let i = 0; i < 2; i++) {
    const { success, warnings } = await run({ outDir: './public' });
    expect(success).toBe(true);
    expect(warnings).toEqual([{ file: 'Config', message: 'outDir and publicDir are both ./public, so the build can overwrite your files there. Set publicDir to another folder, such as ./static.' }]);
  }
  expect(fs.readFileSync(path.join(root, 'public/logo.txt'), 'utf8')).toBe('logo');
  expect(fs.readFileSync(path.join(root, 'public/index.html'), 'utf8')).toContain('<h1>Home</h1>');
});

test('files of yours that an older version listed as its own are not deleted', async () => {
  // v0.20.1 copied publicDir onto itself, and wrote down every file in it.
  writeFiles(root, { 'public/logo.txt': 'logo', 'public/old/index.html': 'old page', 'public/.sokudo-files.json': JSON.stringify({ files: ['index.html', 'logo.txt', 'old/index.html'], public: ['logo.txt'] }) });
  expect((await run({ outDir: './public' })).success).toBe(true);
  expect(fs.readFileSync(path.join(root, 'public/logo.txt'), 'utf8')).toBe('logo');
  expect(fs.existsSync(path.join(root, 'public/old'))).toBe(false);
});

test('holds', () => {
  expect(holds('/a', '/a')).toBe(true);
  expect(holds('/a', '/a/b/c')).toBe(true);
  expect(holds('/a', '/a/..b')).toBe(true);
  expect(holds('/a', '/ab')).toBe(false);
  expect(holds('/a/b', '/a')).toBe(false);
});
