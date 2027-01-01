/** What the page about TypeScript (apps/docs/src/pages/docs/typescript.soku) shows is what happens. */
import { afterAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { writeFiles } from './helpers/fixture';
import { checkApp, removeApps, sokudo, typedApp } from './helpers/typed-app';

const repo = path.join(sokudo, '../..'), page = fs.readFileSync(path.join(repo, 'apps/docs/src/pages/docs/typescript.soku'), 'utf8');
const plain = (code: string) => code.replace(/&(lt|gt|amp|#123|#125);/g, (_, name) => ({ lt: '<', gt: '>', amp: '&', '#123': '{', '#125': '}' })[name as 'lt']!);
/** By the name above each. */
const samples = Object.fromEntries([...page.matchAll(/<span class="label">(.*?)<\/span>\s*<\/div>\s*<pre><code is:raw>([^]*?)<\/code><\/pre>/g)].map(([, name, code]) => [name!, plain(code!)]));
const components = Object.entries(samples).filter(([name]) => name.endsWith('.soku'));
afterAll(removeApps);

/** An app with the examples and the settings of the page, and the options of a new app. */
function app(change = (code: string) => code): string {
  const root = typedApp(), settings = JSON.parse(samples['tsconfig.json']!), template = JSON.parse(fs.readFileSync(path.join(repo, 'packages/create-sokudo/templates/basic/tsconfig.json'), 'utf8'));
  expect({ types: template.compilerOptions.types, contentMappers: template.contentMappers }).toEqual({ types: settings.compilerOptions.types, contentMappers: settings.contentMappers });
  writeFiles(root, { 'tsconfig.json': JSON.stringify(template), 'sokudo.config.ts': 'export default {};', ...Object.fromEntries(components.map(([name, code]) => [`src/${name}`, change(code)])) });
  fs.symlinkSync(path.join(sokudo, 'node_modules/@types'), path.join(root, 'node_modules/@types'));
  return root;
}

test('the mistake on the page gives the message under it, and is the only one', async () => {
  expect(components.map(([name]) => name)).toEqual(['pages/todos.soku', 'components/Avatar.soku', 'pages/team.soku']);
  const { out, code } = await checkApp(app());
  expect(code).toBe(1);
  expect(out.split('\n').filter((line) => line.includes('error'))).toEqual([samples['bun run check']!.replace(/\n\s+/, ' '), '  ✗ There are errors (time)']);
  expect((await checkApp(app((text) => text.replace('size="big"', 'size="large"')))).out).toContain('✓ No type errors in 3 components');
}, 30_000);

test('inside if={picked} it is not null, and a row has the type of its list', async () => {
  const { out } = await checkApp(app((text) => text.replace('size="big"', '').replace('<p if={picked}>', '<p>').replace('<p else>', '<p>').replace('{todo.text}', '{todo.txt}')));
  expect(out.match(/error TS\d+: .*/g)).toEqual([expect.stringContaining("Property 'txt' does not exist on type 'Todo'"), "error TS18047: 'picked' is possibly 'null'."]);
}, 30_000);

test('what has to be written differently stops the build, and the other way works', async () => {
  const compile = (script: string) => new ComponentCompiler(createDefaultConfig()).compile('src/A.soku', `<script lang="ts">interface Todo { id: number } const value: unknown = 1;\n${script}</script><b>{1}</b>`);
  const rows = [...page.matchAll(/<tr><td><code>(.*?)<\/code><\/td><td>(?:<code>(.*?)<\/code>)?/g)].map(([, wrong, right]) => [plain(wrong!), right && plain(right)]);
  expect(rows.length).toBe(3);
  for (const [wrong, right] of rows) {
    const code = (text: string) => (text.includes('value') ? `const todo = ${text};` : text.replace('…', ''));
    await expect(compile(code(wrong!))).rejects.toThrow('(src/A.soku:2:');
    if (right) expect(await compile(code(right))).toBeString();
  }
});

test('a new app has no type errors, and every script in it has types', async () => {
  const root = app(), template = path.join(repo, 'packages/create-sokudo/templates/basic');
  fs.rmSync(path.join(root, 'src'), { recursive: true });
  for (const name of ['src', 'sokudo.config.ts', 'tsconfig.json']) fs.cpSync(path.join(template, name), path.join(root, name), { recursive: true });
  writeFiles(root, {
    'node_modules/sokudo/dist/index.d.ts': 'export declare function createDefaultConfig(config: object): object;',
    'node_modules/sokudo/dist/index.js': `export { createDefaultConfig } from ${JSON.stringify(path.join(sokudo, 'src/bundler/types.ts'))};`,
  });
  const { out, err, code } = await checkApp(root);
  expect({ out: out.trim().split('\n').slice(1).join('\n').trim(), err, code }).toEqual({ out: '✓ No type errors in 2 components (time)', err: '', code: 0 });
  const { scripts, devDependencies } = JSON.parse(fs.readFileSync(path.join(template, 'package.json'), 'utf8'));
  expect([scripts.check, Object.keys(devDependencies)]).toEqual(['sokudo check', ['@types/bun', 'tsrs']]);
}, 30_000);
