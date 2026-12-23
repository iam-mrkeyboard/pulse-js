/** sokudo.config.ts: every option works, and a mistake is named instead of ignored (#43). */
import { test, expect, spyOn } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDefaultConfig, type UserConfig } from '../src/bundler/types';

const warningsFor = (config: unknown) => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    return { config: createDefaultConfig(config as UserConfig), warnings: warn.mock.calls.map(([message]) => String(message)) };
  } finally {
    warn.mockRestore();
  }
};

test('sets one option of a section and keeps the other defaults', () => {
  const { config, warnings } = warningsFor({ build: { sourcemap: true }, devServer: { port: 4000 } });
  expect(warnings).toEqual([]);
  expect(config.build).toEqual({ minify: true, sourcemap: true, ssrErrors: 'error' });
  expect(config.devServer).toEqual({ port: 4000, host: 'localhost', allowedHosts: [], hmr: true });
});

test('false and undefined are not the same', () => {
  const { config, warnings } = warningsFor({ build: { minify: false, sourcemap: undefined }, optimization: { compress: false } });
  expect(warnings).toEqual([]);
  expect(config.build).toEqual({ minify: false, sourcemap: false, ssrErrors: 'error' });
  expect(config.optimization.compress).toBe(false);
});

test('names an option that does not exist, with the ones that do', () => {
  const { config, warnings } = warningsFor({ build: { treeshake: true }, plugins: [] });
  expect(warnings).toEqual([
    '⚠ Config: build.treeshake is not an option, so it does nothing. The options in build are minify, sourcemap, ssrErrors.',
    '⚠ Config: plugins is not an option, so it does nothing. The options are root, srcDir, outDir, publicDir, pages, build, optimization, devServer, debug.',
  ]);
  expect(config).toEqual(createDefaultConfig());
});

test('names an option of the wrong type, and uses the default', () => {
  const { config, warnings } = warningsFor({ devServer: { port: '4000', allowedHosts: 'demo.example.com' }, pages: './pages' });
  expect(warnings).toEqual([
    '⚠ Config: devServer.port must be of type number, not string. The default is used.',
    '⚠ Config: devServer.allowedHosts must be of type array, not string. The default is used.',
    '⚠ Config: pages must be of type object, not string. The default is used.',
  ]);
  expect(config).toEqual(createDefaultConfig());
});

test('inlineCSS takes true or its own options', () => {
  expect(warningsFor({ optimization: { inlineCSS: true } })).toMatchObject({ warnings: [], config: { optimization: { inlineCSS: true } } });
  expect(warningsFor({ optimization: { inlineCSS: { maxSize: 10 } } })).toMatchObject({ warnings: [], config: { optimization: { inlineCSS: { maxSize: 10 } } } });
});

/** Runs a command in an empty project with this sokudo.config.ts. */
const run = (config: string | null, ...args: string[]) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-config-'));
  try {
    if (config !== null) fs.writeFileSync(path.join(root, 'sokudo.config.ts'), config);
    const { exitCode, stdout, stderr } = Bun.spawnSync([process.execPath, path.resolve(import.meta.dir, '../src/cli/index.ts'), 'clean', ...args], { cwd: root });
    return { exitCode, output: `${stdout}${stderr}` };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
};

test('a config file that fails to load stops the command', () => {
  // It said "No sokudo.config.ts found" for a missing import, and went on with the defaults.
  const missing = run(`import './not-there';\nexport default {};`);
  expect(missing.exitCode).toBe(1);
  expect(missing.output).toContain('not-there');
  expect(missing.output).not.toContain('the defaults are used');
  expect(run('export const config = {};')).toMatchObject({ exitCode: 1, output: expect.stringContaining('sokudo.config.ts has no config') });
  expect(run(null, '-c', 'other.config.ts')).toMatchObject({ exitCode: 1, output: expect.stringContaining('The config file other.config.ts does not exist') });
});

test('without a config file the defaults are used', () => {
  expect(run(null)).toMatchObject({ exitCode: 0, output: expect.stringContaining('so the defaults are used') });
  expect(run('export default { devServer: { port: 4000 } };')).toMatchObject({ exitCode: 0 });
});
