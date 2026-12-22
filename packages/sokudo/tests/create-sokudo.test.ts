/** `bun create sokudo` makes an app that builds, and never touches files that are there (#50). */
import { test, expect, beforeAll, afterAll } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SokudoBundler } from '../src/bundler/index';
import { createDefaultConfig } from '../src/bundler/types';
import { version } from '../../create-sokudo/package.json';
import { version as frameworkVersion } from '../package.json';

let cwd: string;
beforeAll(() => { cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'create-sokudo-')); });
afterAll(() => { fs.rmSync(cwd, { recursive: true, force: true }); });

const create = (args: string[], at = cwd) => {
  const { exitCode, stdout, stderr } = Bun.spawnSync([process.execPath, path.resolve(import.meta.dir, '../../create-sokudo/bin/create-sokudo.js'), ...args], { cwd: at, stdin: 'ignore' });
  return { exitCode, output: `${stdout}${stderr}` };
};
const read = (file: string) => fs.readFileSync(path.join(cwd, file), 'utf8');

test('the new app has what it needs, and builds', async () => {
  expect(create(['my-app'])).toMatchObject({ exitCode: 0, output: expect.stringContaining('cd my-app') });
  expect(JSON.parse(read('my-app/package.json'))).toMatchObject({ name: 'my-app', dependencies: { sokudo: `^${frameworkVersion}` } });
  expect(version).toBe(frameworkVersion);
  expect(read('my-app/.gitignore')).toContain('node_modules/');
  expect(fs.existsSync(path.join(cwd, 'my-app/_gitignore'))).toBe(false);
  JSON.parse(read('my-app/tsconfig.json'));

  const result = await new SokudoBundler(createDefaultConfig({ root: path.join(cwd, 'my-app') })).build();
  expect(result.errors).toEqual([]);
  expect(read('my-app/dist/index.html')).not.toContain('<script');
  expect(read('my-app/dist/counter/index.html')).toContain('<output>5</output>');
});

test('the current folder works, also with a git repository in it', () => {
  const folder = path.join(cwd, 'My New App!');
  fs.mkdirSync(path.join(folder, '.git'), { recursive: true });
  expect(create(['.'], folder).exitCode).toBe(0);
  expect(JSON.parse(read('My New App!/package.json')).name).toBe('my-new-app');
});

test('a folder with files in it stays as it is', () => {
  fs.mkdirSync(path.join(cwd, 'full'));
  fs.writeFileSync(path.join(cwd, 'full/notes.txt'), 'mine');
  expect(create(['full'])).toMatchObject({ exitCode: 1, output: expect.stringContaining('Nothing was changed') });
  expect(create(['.'], path.join(cwd, 'full')).exitCode).toBe(1);
  expect(fs.readdirSync(path.join(cwd, 'full'))).toEqual(['notes.txt']);
});

test('help, version and mistakes', () => {
  expect(create(['--help'])).toMatchObject({ exitCode: 0, output: expect.stringContaining('Usage: bun create sokudo') });
  expect(create(['--version'])).toEqual({ exitCode: 0, output: `${version}\n` });
  expect(create([])).toMatchObject({ exitCode: 1, output: expect.stringContaining('Usage') });
  expect(create(['--typescript'])).toMatchObject({ exitCode: 1, output: expect.stringContaining('Unknown option: --typescript') });
  expect(create(['one', 'two']).exitCode).toBe(1);
});
