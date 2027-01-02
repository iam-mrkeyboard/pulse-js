/** What the `sokudo` command prints, and how it answers mistakes (#74). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readArgs } from '../src/cli/args';
import { VERSION } from '../src/version';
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
    'src/pages/index.soku': '<h1>Home</h1>',
    'src/pages/count.soku': `<script>
import { createSignal } from 'sokudo/runtime';
const [n, setN] = createSignal(0);
</script>
<button onClick={() => setN(n() + 1)}>{n}</button>`,
  });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

test('a build ends, also when a file of the project never does (#254)', async () => {
  const app = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-endless-')));
  writeFiles(app, {
    'src/clock.js': 'export let time = 1; setInterval(() => { time++; }, 1000); new BroadcastChannel("a").onmessage = () => {};',
    'src/pages/index.soku': "<script>\n  import { time } from '../clock.js';\n  const shown = confirm('Sure?') ? 2 : time;\n</script>\n<p>{shown}</p>",
  });
  // With a terminal that nobody uses, as its input stays open.
  const child = Bun.spawn([process.execPath, cli, 'build'], { cwd: app, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' } });
  const code = await Promise.race([child.exited, Bun.sleep(8000).then(() => 'still runs')]);
  child.kill();
  expect([code, await new Response(child.stdout).text()]).toEqual([0, expect.stringContaining('Built in')]);
  expect(fs.readFileSync(path.join(app, 'dist/index.html'), 'utf8')).toMatch(/<p>(<!---->)?1<\/p>/);
  fs.rmSync(app, { recursive: true, force: true });
}, 30_000);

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
  expect(problem('biuld')).toBe('There is no command biuld. Did you mean build? The commands are dev, build, preview, analyze, check, convert, clean, help.');
  expect(problem('build --force')).toBe('--force is only for sokudo convert.');
  expect(problem('build src')).toBe('sokudo build does not take "src".');
});

test('options', () => {
  expect(readArgs([])).toEqual({ command: 'help', options: {} });
  expect(readArgs(['dev', '-p', '8080', '--host'])).toEqual({ command: 'dev', options: { port: 8080, host: '0.0.0.0' } });
  expect(readArgs(['dev', '--host', '--debug'])).toEqual({ command: 'dev', options: { host: '0.0.0.0', debug: true } });
  expect(readArgs(['dev', '--host', '192.168.1.5'])).toEqual({ command: 'dev', options: { host: '192.168.1.5' } });
  expect(readArgs(['convert', '--dry-run'])).toEqual({ command: 'convert', options: { dryRun: true } });
  expect(readArgs(['build', '-m'])).toEqual({ command: 'build', options: { minify: true } });
  expect(readArgs(['build', '--no-minify', '-c', 'a.ts'])).toEqual({ command: 'build', options: { minify: false, config: 'a.ts' } });
});

test('-c with the config of a project in another folder builds that project (#306)', async () => {
  const mono = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-mono-'))), page = (text: string) => `<p>${text}</p>`;
  const own = `import { createDefaultConfig } from '${path.join(import.meta.dir, '../src/bundler/types.ts')}';\nexport default createDefaultConfig({ outDir: './out' });`;
  writeFiles(mono, {
    'package.json': '{}',
    'app/sokudo.config.ts': own, 'app/src/pages/index.soku': page('app'),
    'plain/package.json': '{}', 'plain/configs/live.config.ts': "export default { outDir: './live' };", 'plain/src/pages/index.soku': page('plain'),
    'set/sokudo.config.ts': "export default { root: './app', outDir: './set' };",
  });
  const from = async (folder: string, ...args: string[]) => {
    const child = Bun.spawn([process.execPath, cli, ...args], { cwd: path.join(mono, folder), stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' } });
    return [await child.exited, await new Response(child.stderr).text()];
  };
  const shown = (file: string) => (fs.existsSync(path.join(mono, file)) ? /<p>(\w+)<\/p>/.exec(fs.readFileSync(path.join(mono, file), 'utf8'))?.[1] : 'no file');
  // From above, from inside, and from a folder next to it.
  for (const [folder, file] of [['.', 'app/sokudo.config.ts'], ['app/src', '../sokudo.config.ts'], ['plain', '../app/sokudo.config.ts']] as const) {
    expect(await from(folder, 'build', '-c', file)).toEqual([0, '']);
    expect(shown('app/out/index.html')).toBe('app');
    expect(await from(folder, 'clean', '-c', file)).toEqual([0, '']);
    expect(shown('app/out/index.html')).toBe('no file');
  }
  // A config in a folder of its own, from the project as before, and from elsewhere.
  for (const [folder, file] of [['plain', 'configs/live.config.ts'], ['.', 'plain/configs/live.config.ts']] as const) {
    expect(await from(folder, 'build', '-c', file)).toEqual([0, '']);
    expect(shown('plain/live/index.html')).toBe('plain');
    fs.rmSync(path.join(mono, 'plain/live'), { recursive: true });
  }
  // A root that the config sets is seen from where you are, as before.
  expect(await from('.', 'build', '-c', 'set/sokudo.config.ts')).toEqual([0, '']);
  expect(shown('app/set/index.html')).toBe('app');
  fs.rmSync(mono, { recursive: true });
}, 30_000);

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
    expect(built.out.match(/before compression/g)).toHaveLength(1);
    const assets = fs.readdirSync(path.join(root, 'dist/assets')).filter((name) => name.endsWith('.js'));
    const js = assets.reduce((sum, name) => sum + fs.statSync(path.join(root, 'dist/assets', name)).size, 0);
    const html = (page: string) => `${fs.statSync(path.join(root, 'dist', page, 'index.html')).size} B`;
    expect(built.out).toContain(`JavaScript ${(js / 1024).toFixed(1)} KB\n`);
    expect(built.out).toContain('2 pages: 1 static, without JavaScript, and 1 interactive');

    const { out, code } = await run('analyze');
    expect(code).toBe(0);
    const rows = out.split('\n').map((line) => line.trim().split(/ {2,}/));
    expect(rows).toContainEqual(['/count', html('count'), `${(js / 1024).toFixed(1)} KB`]);
    expect(rows).toContainEqual(['/', html(''), 'none']);
    expect(built.out + out).not.toMatch(/NaN|undefined|island|cache/i);
  });

  test('a build says each step once, in plain text when it is not in a terminal', async () => {
    const { out } = await run('build');
    expect(out.replace(/ +\d[\d.]* m?s$/gm, '')).toStartWith(`
  ⚡ Sokudo v${VERSION}  build

  ✓ Read 2 pages and 0 components
  ✓ Bundled the scripts of 1 page
  ✓ Rendered 2 pages
  ✓ Wrote ${JSON.parse(fs.readFileSync(path.join(root, 'dist/.sokudo-files.json'), 'utf8')).files.length} files to dist
`);
    expect(out).toMatch(/\n  ✓ Built in [\d.]+ m?s to dist\. Look at it with sokudo preview\n\n$/);
    expect(out).not.toMatch(/[\x1b\r⠋]/);
  });

  test('a build that fails names the step, the file and the reason', async () => {
    writeFiles(root, { 'broken/pages/index.soku': '<p>{nothing.here}</p>', 'broken.config.ts': `export default { srcDir: 'broken', pages: { dir: 'broken/pages' }, outDir: 'broken/dist' };` });
    const { out, err, code } = await run('build', '-c', 'broken.config.ts');
    for (const name of ['broken', 'broken.config.ts']) fs.rmSync(path.join(root, name), { recursive: true });
    expect(code).toBe(1);
    expect(out).toEndWith('  ✗ Rendering pages\n');
    expect(err).toStartWith('✗ The build failed with 1 error:\n\n  broken/pages/index.soku: ');
    expect(err).toContain('uses nothing, which the script does not declare');
  });

  test('a terminal gets a spinner, and what a page prints does not break it', async () => {
    writeFiles(root, {
      'slow/pages/index.soku': '<script>\nconst end = Date.now() + 300;\nconsole.log("from the page");\nwhile (Date.now() < end);\n</script>\n<h1>Slow</h1>',
      'slow/pages/next.soku': '<h1>Next</h1>',
      'slow.config.ts': `export default { srcDir: 'slow', pages: { dir: 'slow/pages' }, outDir: 'slow/dist' };`,
    });
    let shown = '';
    const text = new TextDecoder();
    const { CI, NO_COLOR, ...env } = process.env;
    const child = Bun.spawn([process.execPath, cli, 'build', '-c', 'slow.config.ts'], {
      cwd: root, env: { ...env, TERM: 'xterm-256color' },
      terminal: { cols: 80, rows: 24, data: (_, bytes) => { shown += text.decode(bytes, { stream: true }); } },
    });
    const code = await child.exited;
    child.terminal?.close();
    for (const name of ['slow', 'slow.config.ts']) fs.rmSync(path.join(root, name), { recursive: true });
    expect(code).toBe(0);
    expect(Bun.stripANSI(shown)).toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Rendering pages ▰*▱+ [01]\/2/);
    // What is left when every line that was erased is gone.
    const left = Bun.stripANSI(shown.replace(/[^\n]*\r\x1b\[2K/g, '')).replace(/\r/g, '');
    expect(left).not.toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏▰]/);
    expect(left.split('\n')).toContain('from the page');
    expect(left).toMatch(/✓ Rendered 2 pages +\d+ ms/);
  });

  test('dev says in one line what it rendered, what changed and what is wrong', async () => {
    const page = path.join(root, 'src/pages/index.soku'), before = fs.readFileSync(page, 'utf8');
    const child = start('dev', '--port', '0');
    let out = '', err = '';
    const read = async (from: ReadableStream<Uint8Array>, add: (text: string) => void) => { for await (const text of from.pipeThrough(new TextDecoderStream())) add(text); };
    const ends = Promise.all([read(child.stdout, (text) => { out += text; }), read(child.stderr, (text) => { err += text; })]);
    const until = async (find: () => unknown) => { for (const end = Date.now() + 5000; !find() && Date.now() < end;) await Bun.sleep(10); };
    try {
      await until(() => out.includes('Ctrl+C'));
      // Not the global fetch: in tests it is happy-dom's, which only opens pages of its own origin.
      const url = out.match(/http:\/\/\S+/)![0], open = async () => (await Bun.fetch(url)).text();
      await open();
      // Files that Sokudo writes itself.
      writeFiles(root, { '.sokudo/cache/entries/page.js': '1', 'dist/assets/page.js': '1' });
      await Bun.sleep(150);
      fs.writeFileSync(page, '<h1>{missing}</h1>');
      await until(() => out.includes('changed'));
      await Bun.sleep(150);
      await open();
      await until(() => err);
    } finally {
      child.kill();
      fs.writeFileSync(page, before);
      await ends;
    }
    const events = out.slice(out.indexOf('Ctrl+C to stop') + 14).trim().split('\n').map((line) => line.trim().replace(/^\d\d:\d\d:\d\d +/, '').replace(/ {2,}/g, ' '));
    expect(events).toEqual([expect.stringMatching(/^✓ \/ rendered in \d+ ms$/), '↻ src/pages/index.soku changed, the page reloads']);
    expect(err.trim().split('\n')).toEqual([expect.stringMatching(/✗ \/ +\{missing\} uses missing, which the script does not declare.*\(src\/pages\/index\.soku:1:6\)$/)]);
  });

  test('clean deletes the build, and never the project', async () => {
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
    writeFiles(root, { 'all.config.ts': `export default { outDir: '.' };` });
    const { err, code } = await run('clean', '-c', 'all.config.ts');
    expect([code, err]).toEqual([1, `outDir is ${root}, which holds the whole project, so it was not deleted.`]);
    // The same for a folder with the user's own files in it.
    writeFiles(root, { 'all.config.ts': `export default { outDir: './src' };` });
    expect((await run('clean', '-c', 'all.config.ts')).err).toBe(`outDir is ${root}/src, which holds srcDir, so it was not deleted.`);
    // Pages that did not move along with srcDir.
    writeFiles(root, { 'all.config.ts': `export default { outDir: './src', srcDir: './app' };` });
    expect((await run('clean', '-c', 'all.config.ts')).err).toContain(`outDir is ${root}/src, which holds the pages, so it was not deleted.`);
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
