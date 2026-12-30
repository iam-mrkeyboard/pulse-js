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

test('the pages are in srcDir, unless pages.dir says where', () => {
  const pages = (config: unknown) => { const { config: { pages: { dir } }, warnings } = warningsFor(config); return [dir, warnings.length]; };
  expect(pages({})).toEqual(['./src/pages', 0]);
  expect(pages({ srcDir: 'app' })).toEqual(['app/pages', 0]);
  expect(pages({ srcDir: './app/' })).toEqual(['./app/pages', 0]);
  expect(pages({ srcDir: 'app', pages: { dir: 'site' } })).toEqual(['site', 0]);
  expect(pages({ srcDir: 'app', pages: {} })).toEqual(['app/pages', 0]);
  expect(pages({ srcDir: 'app', pages: { dir: 7 } })).toEqual(['app/pages', 1]);
  // The command reads what the function returned in the config file.
  expect(pages(createDefaultConfig({ srcDir: 'app' }))).toEqual(['app/pages', 0]);
});

// srcDir did not move the pages until v0.20.3, so an app that works can have them in src/pages.
test('pages that are still in src/pages are used, with a warning', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-config-'));
  try {
    fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
    const first = warningsFor({ root, srcDir: 'app' });
    expect(first.config.pages.dir).toBe('./src/pages');
    expect(first.warnings).toEqual(["⚠ Config: srcDir is 'app', but there are pages in ./src/pages, so those are used. Move them to app/pages, or set pages.dir to './src/pages'."]);
    // The command reads the config a second time, and says it once.
    expect(warningsFor(first.config)).toEqual({ config: first.config, warnings: [] });
    for (const user of [{}, { srcDir: 'src/' }, { srcDir: 'app', pages: { dir: 'app/pages' } }]) expect(warningsFor({ root, ...user }).warnings).toEqual([]);
  } finally {
    fs.rmSync(root, { recursive: true });
  }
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

test('names a value that an option cannot have, and uses the default', () => {
  const { config, warnings } = warningsFor({ optimization: { compress: 'zstd' }, build: { ssrErrors: 'ignore' } });
  expect(warnings).toEqual([
    "⚠ Config: optimization.compress must be 'gzip', 'brotli', 'both' or false, not 'zstd'. The default is used.",
    "⚠ Config: build.ssrErrors must be 'error' or 'warn', not 'ignore'. The default is used.",
  ]);
  expect(config).toEqual(createDefaultConfig());
  for (const compress of ['gzip', 'brotli', 'both', false]) expect(warningsFor({ optimization: { compress } })).toMatchObject({ warnings: [], config: { optimization: { compress } } });
  for (const ssrErrors of ['error', 'warn']) expect(warningsFor({ build: { ssrErrors } })).toMatchObject({ warnings: [], config: { build: { ssrErrors } } });
  expect(warningsFor({ optimization: { compress: true } }).warnings).toEqual(["⚠ Config: optimization.compress must be 'gzip', 'brotli', 'both' or false, not true. The default is used."]);
});

test('checks the options of inlineCSS', () => {
  const inline = (inlineCSS: unknown) => {
    const { config, warnings } = warningsFor({ optimization: { inlineCSS } });
    return [config.optimization.inlineCSS, warnings.map((w) => w.replace('⚠ Config: optimization.', ''))];
  };
  expect(inline({ bogus: 1, maxSize: 5 })).toEqual([{ maxSize: 5 }, ['inlineCSS.bogus is not an option, so it does nothing. The options in optimization.inlineCSS are maxSize, csp.']]);
  expect(inline({ maxSize: '10kb' })).toEqual([{}, ['inlineCSS.maxSize must be of type number, not string. The default is used.']]);
  expect(inline({ csp: true })).toEqual([{}, ['inlineCSS.csp must be a policy or false, not true. The default is used.']]);
  // Kept: another policy than the one written could be too strict for the site.
  expect(inline({ csp: 'nonce' })).toEqual([{ csp: 'nonce' }, ["inlineCSS.csp is 'nonce', which is not a Content-Security-Policy, so browsers ignore it. An example: \"default-src 'self'\"."]]);
  for (const csp of [false, "default-src 'self'", "script-src 'self'; style-src 'self'", 'upgrade-insecure-requests', 'frame-ancestors https://a.example', undefined]) expect(inline({ csp })).toEqual([csp === undefined ? {} : { csp }, []]);
  expect(inline([])).toEqual([false, ['inlineCSS must be true, false or an object with maxSize and csp, not array. The default is used.']]);
  expect(inline(null)).toEqual([false, ['inlineCSS must be true, false or an object with maxSize and csp, not null. The default is used.']]);
});

test('a csp that is not a policy is named once by a command', () => {
  const types = JSON.stringify(path.resolve(import.meta.dir, '../src/bundler/types.ts?copy'));
  const { output } = run(`import { createDefaultConfig } from ${types};\nexport default createDefaultConfig({ optimization: { inlineCSS: { csp: 'none' } } });`);
  expect(output.match(/is not a Content-Security-Policy/g)).toHaveLength(1);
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
