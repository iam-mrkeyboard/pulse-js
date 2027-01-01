/**
 * Checks the packages the way a user meets them: packs sokudo and create-sokudo, makes an app with the
 * packed create-sokudo in a folder outside this repository, installs the packed sokudo in it, typechecks,
 * builds, and clicks the counter in Chrome. Build first (`bun run build:sokudo`), then:
 *
 *   bun benchmarks/micro/check-package.ts
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer';

const root = path.join(import.meta.dir, '../..'), work = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-package-')), app = path.join(work, 'my-app');

/** The repository's own node_modules/.bin must not help. */
const PATH = (process.env.PATH ?? '').split(path.delimiter).filter((dir) => !dir.includes('node_modules')).join(path.delimiter);
function run(cwd: string, ...command: string[]) {
  const { exitCode, stdout, stderr } = Bun.spawnSync(command, { cwd, env: { ...process.env, PATH } });
  if (exitCode) throw new Error(`${command.join(' ')} failed:\n${stdout}${stderr}`);
  return stdout.toString();
}
const check = (ok: unknown, what: string) => {
  if (!ok) throw new Error(what);
  console.log(`  ✓ ${what}`);
};

try {
  const packed: Record<string, string> = {};
  for (const name of ['sokudo', 'create-sokudo']) {
    const folder = path.join(root, 'packages', name), { version } = await Bun.file(path.join(folder, 'package.json')).json();
    run(folder, 'bun', 'pm', 'pack', '--destination', work);
    packed[name] = path.join(work, `${name}-${version}.tgz`);
    const files = run(work, 'tar', 'tzf', packed[name]).trim().split('\n');
    check(!files.some((file) => /\/(tests?|node_modules)\/|\.(map|log)$|\.env/.test(file)), `${name}: ${files.length} files, ${(fs.statSync(packed[name]).size / 1e6).toFixed(2)} MB packed, no tests or source maps`);
    for (const file of ['LICENSE', 'README.md']) check(files.includes(`package/${file}`), `${name}: has ${file}`);
  }
  // npm changes a package.json it does not like, with only a warning. It once removed our commands that way.
  for (const name of ['sokudo', 'create-sokudo']) {
    const { stderr } = Bun.spawnSync(['npm', 'publish', '--dry-run', '--tag', 'beta'], { cwd: path.join(root, 'packages', name) });
    check(!/auto-corrected|errors corrected/.test(stderr.toString()) && /dry-run/.test(stderr.toString()), `${name}: npm publishes it as it is`);
  }
  // Nobody else should be able to read the path of this computer in the package.
  run(work, 'tar', 'xzf', packed.sokudo);
  check(!run(work, 'grep', '-rlF', '--', 'sokudo', 'package/dist').split('\n').some((file) => file && fs.readFileSync(path.join(work, file), 'utf8').includes(os.homedir())), 'sokudo: no private paths');

  fs.mkdirSync(path.join(work, 'create'));
  run(work, 'tar', 'xzf', packed['create-sokudo'], '-C', 'create');
  run(work, 'bun', 'create/package/bin/create-sokudo.js', 'my-app', '--no-install');
  // The version that is not on npm yet.
  const file = path.join(app, 'package.json'), json = await Bun.file(file).json();
  json.dependencies.sokudo = `file:${packed.sokudo}`;
  await Bun.write(file, JSON.stringify(json));
  run(app, 'bun', 'install');
  run(app, 'node_modules/.bin/tsc', '-p', '.');
  check(true, 'the new app installs and typechecks');
  run(app, 'bun', 'run', 'build');
  await Bun.write(path.join(app, 'api.ts'), `import { build, createDefaultConfig } from 'sokudo';\nconst { errors } = await build(createDefaultConfig({ outDir: './api' }));\nprocess.exit(errors.length);\n`);
  run(app, 'bun', 'api.ts');
  check(fs.existsSync(path.join(app, 'api/index.html')), 'it builds with the command, and with build() from sokudo');

  // `sokudo check`, with the tsrs of this repository. TypeScript starts the program that package.json names.
  fs.symlinkSync(fs.realpathSync(path.join(root, 'packages/sokudo/node_modules/tsrs')), path.join(app, 'node_modules/tsrs'));
  const settings = path.join(app, 'tsconfig.json'), typed = path.join(app, 'src/components/Typed.soku');
  await Bun.write(settings, JSON.stringify({ ...await Bun.file(settings).json(), contentMappers: [{ package: 'sokudo' }] }));
  await Bun.write(typed, '<script lang="ts">\n  interface Props { name: string }\n</script>\n<b>{name.trim()}</b>\n');
  const right = run(app, 'node_modules/.bin/sokudo', 'check');
  await Bun.write(typed, '<script lang="ts">\n  interface Props { name: string }\n</script>\n<b>{name.trm()}</b>\n');
  const wrong = Bun.spawnSync(['node_modules/.bin/sokudo', 'check'], { cwd: app, env: { ...process.env, PATH } });
  check(right.includes('No type errors in 1 component') && wrong.exitCode === 1 && wrong.stdout.includes('src/components/Typed.soku(4,10): error'), 'sokudo check finds a type error in a template');
  fs.rmSync(typed);

  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable', headless: true });
  try {
    for (const command of ['preview', 'dev']) {
      const probe = Bun.serve({ port: 0, fetch: () => new Response() }), port = String(probe.port);
      await probe.stop(true);
      const server = Bun.spawn(['node_modules/.bin/sokudo', command, '--port', port], { cwd: app, stdout: 'ignore', stderr: 'ignore', env: { ...process.env, PATH } });
      try {
        for (let i = 0; i < 100 && !(await fetch(`http://localhost:${port}/`).then((r) => r.ok, () => false)); i++) await Bun.sleep(100);
        const page = await browser.newPage(), problems: string[] = [];
        page.on('console', (message) => { if (['error', 'warn'].includes(message.type()) && !message.location().url?.endsWith('/favicon.ico')) problems.push(message.text()); });
        page.on('pageerror', (error) => problems.push(String(error)));
        await page.goto(`http://localhost:${port}/counter`, { waitUntil: 'networkidle2' });
        const count = () => page.$eval('output', (output) => output.textContent);
        const before = await count();
        for (const button of await page.$$('button')) await button.click();
        await page.click('button:last-of-type');
        check(before === '5' && (await count()) === '6' && !problems.length, `sokudo ${command}: the counter works${problems.length ? `, but ${problems.join('; ')}` : ''}`);
        await page.close();
      } finally {
        server.kill();
      }
    }
  } finally {
    await browser.close();
  }
  console.log('No problems');
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
