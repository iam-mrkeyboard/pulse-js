/** What the `sokudo` command prints, and how it answers mistakes (#74). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readArgs } from '../src/cli/args';
import { writeFiles } from './helpers/fixture';

const cli = path.join(import.meta.dir, '../src/cli/index.ts');
let root = '';
const start = (...args: string[]) => Bun.spawn([process.execPath, cli, ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' } });
const run = async (...args: string[]) => {
  const child = start(...args);
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { out, err: err.trim(), code };
};

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-cli-')));
  writeFiles(root, {
    'sokudo.config.ts': 'export default {};',
    'src/pages/index.pulse': '<h1>Home</h1>',
    'src/pages/count.pulse': `<script>
import { createSignal } from 'sokudo/runtime';
const [n, setN] = createSignal(0);
</script>
<button onClick={() => setN(n() + 1)}>{n}</button>`,
  });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

test('a mistake on the command line gets one line that says what to do', () => {
  const problem = (line: string) => {
    try { readArgs(line.split(' ')); } catch (error: any) { return error.message; }
    return 'none';
  };
  expect(problem('build --outDir foo')).toBe('There is no option --outDir. Set outDir in sokudo.config.ts.');
  expect(problem('build --minfy')).toBe('There is no option --minfy. Did you mean --minify?');
  expect(problem('dev --prot 80')).toBe('There is no option --prot. Did you mean --port?');
  expect(problem('build -x')).toBe('There is no option -x. See sokudo help.');
  expect(problem('build --something-else')).toBe('There is no option --something-else. See sokudo help.');
  expect(problem('dev --port')).toBe('--port needs a value.');
  expect(problem('dev -p --debug')).toBe('-p needs a value.');
  expect(problem('build --minify=no')).toBe('--minify takes no value.');
  for (const port of ['abc', '3000x', '-1', '70000', '1.5']) expect(problem(`dev --port=${port}`)).toBe(`"${port}" is not a port. A port is a number from 0 to 65535.`);
  expect(problem('biuld')).toBe('There is no command biuld. Did you mean build? The commands are dev, build, preview, analyze, clean, help.');
  expect(problem('build src')).toBe('sokudo build does not take "src".');
});

test('options', () => {
  expect(readArgs([])).toEqual({ command: 'help', options: {} });
  expect(readArgs(['dev', '-p', '8080', '--host'])).toEqual({ command: 'dev', options: { port: 8080, host: '0.0.0.0' } });
  expect(readArgs(['dev', '--host', '--debug'])).toEqual({ command: 'dev', options: { host: '0.0.0.0', debug: true } });
  expect(readArgs(['dev', '--host', '192.168.1.5'])).toEqual({ command: 'dev', options: { host: '192.168.1.5' } });
  expect(readArgs(['build', '-m'])).toEqual({ command: 'build', options: { minify: true } });
  expect(readArgs(['build', '--no-minify', '-c', 'a.ts'])).toEqual({ command: 'build', options: { minify: false, config: 'a.ts' } });
});

describe('sokudo', () => {
  test('a mistake: exit code 1, one line, no stack trace', async () => {
    expect(await run('build', '--outDir', 'foo')).toEqual({ out: '', err: 'There is no option --outDir. Set outDir in sokudo.config.ts.', code: 1 });
    expect(await run('analyze')).toEqual({ out: '', err: 'There is no build yet. Run sokudo build first.', code: 1 });
    expect(await run('preview')).toEqual({ out: '', err: 'There is no build yet. Run sokudo build first.', code: 1 });
    expect(await run('build', '-c', 'none.ts')).toEqual({ out: '', err: 'The config file none.ts does not exist', code: 1 });
  });

  test('help names every option, and makes no claims', async () => {
    const { out, code } = await run('help');
    expect(code).toBe(0);
    for (const option of ['--config', '--port', '--host', '--minify', '--no-minify', '--debug', '--help', '--version']) expect(out).toContain(option);
    expect(out).not.toMatch(/fastest/i);
  });

  test('build and analyze print sizes that are true', async () => {
    const built = await run('build');
    expect(built).toMatchObject({ err: '', code: 0 });
    expect(built.out.match(/Size {2,}/g)).toHaveLength(1);
    const assets = fs.readdirSync(path.join(root, 'dist/assets')).filter((name) => name.endsWith('.js'));
    const js = assets.reduce((sum, name) => sum + fs.statSync(path.join(root, 'dist/assets', name)).size, 0);
    const html = (page: string) => `${fs.statSync(path.join(root, 'dist', page, 'index.html')).size} B`;
    expect(built.out).toContain(`JavaScript ${(js / 1024).toFixed(1)} KB\n`);
    expect(built.out).toContain('2: 1 static, without JavaScript, and 1 interactive');

    const { out, code } = await run('analyze');
    expect(code).toBe(0);
    const rows = out.split('\n').map((line) => line.trim().split(/ {2,}/));
    expect(rows).toContainEqual(['/count', html('count'), `${(js / 1024).toFixed(1)} KB`]);
    expect(rows).toContainEqual(['/', html(''), 'none']);
    expect(built.out + out).not.toMatch(/NaN|undefined|island|cache/i);
  });

  test('clean deletes the build, and never the project', async () => {
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
    writeFiles(root, { 'all.config.ts': `export default { outDir: '.' };` });
    const { err, code } = await run('clean', '-c', 'all.config.ts');
    expect([code, err]).toEqual([1, `outDir is ${root}, which holds the whole project, so it was not deleted.`]);
    expect((await run('clean')).code).toBe(0);
    expect(fs.readdirSync(root).sort()).toEqual(['all.config.ts', 'sokudo.config.ts', 'src']);
  });

  test('a port in use: the next free one, or one line if the user asked for that port', async () => {
    const taken = Bun.serve({ port: 0, hostname: 'localhost', fetch: () => new Response('taken') });
    try {
      const port = taken.port!;
      expect(await run('dev', '--port', String(port))).toEqual({ out: '', err: `Port ${port} is in use. Choose another one with --port, or stop the program that uses it.`, code: 1 });

      writeFiles(root, { 'port.config.ts': `export default { devServer: { port: ${port} } };` });
      const child = start('dev', '-c', 'port.config.ts');
      let out = '';
      for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) if ((out += chunk).includes('Ready')) break;
      child.kill();
      expect(out).toMatch(new RegExp(`Port ${port} is in use, so this is port (\\d+)\\.`));
      const next = out.match(/this is port (\d+)/)![1];
      expect(Number(next)).toBeGreaterThan(port);
      expect(out).toContain(`http://localhost:${next}`);
    } finally {
      taken.stop(true);
    }
  });
});
