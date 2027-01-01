/** An app that can run `sokudo check`, in a folder of its own. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import manifest from '../../package.json';
import { writeFiles } from './fixture';

export const sokudo = path.join(import.meta.dir, '../..');
export const tsrs = path.dirname(Bun.resolveSync('tsrs/package.json', import.meta.dir));
const folders: string[] = [];
export const removeApps = () => folders.splice(0).forEach((folder) => fs.rmSync(folder, { recursive: true, force: true }));

/** A project that has this package and tsrs installed. `mapper` is the program that reads components. */
export function typedApp(compilerOptions: object = {}, mapper = path.join(sokudo, 'src/check/mapper.ts')): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-check-')));
  folders.push(root);
  const { contentMapper } = manifest.typescript;
  writeFiles(root, {
    'node_modules/sokudo/package.json': JSON.stringify({ ...manifest, typescript: { contentMapper: { ...contentMapper, exec: [process.execPath, mapper] } } }),
    ...Object.fromEntries(['files', 'soku', 'pulse'].map((name) => [`node_modules/sokudo/${name}.d.ts`, fs.readFileSync(path.join(sokudo, `${name}.d.ts`), 'utf8')])),
    'node_modules/sokudo/dist/runtime/primitives/list.d.ts': 'export declare function List(props: object): Element;',
    'node_modules/sokudo/dist/runtime/primitives/show.d.ts': 'export declare function Show(props: object): Element;',
    'tsconfig.json': JSON.stringify({
      compilerOptions: { target: 'esnext', module: 'esnext', moduleResolution: 'bundler', noEmit: true, types: ['sokudo/files'], ...compilerOptions },
      include: ['src'],
      contentMappers: [{ package: 'sokudo' }],
    }),
  });
  fs.symlinkSync(tsrs, path.join(root, 'node_modules/tsrs'));
  return root;
}

/** What `sokudo check` prints there. */
export async function checkApp(root: string, env = {}) {
  const child = Bun.spawn([process.execPath, path.join(sokudo, 'src/cli/index.ts'), 'check'], { cwd: root, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1', ...env } });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { out: out.replace(/\(\d+(\.\d+)? m?s\)/, '(time)'), err: err.trim(), code };
}
