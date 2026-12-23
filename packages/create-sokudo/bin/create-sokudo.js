#!/usr/bin/env bun
/**
 * Makes a new Sokudo app from templates/basic.
 * Usage: bun create sokudo my-app
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const usage = `Usage: bun create sokudo <folder>

  bun create sokudo my-app    Make an app in my-app/
  bun create sokudo .         Make an app in this folder, which must be empty

  -h, --help       Show this help
  -v, --version    Show the version`;

function fail(message) {
  console.error(message);
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help')) {
  console.log(usage);
  process.exit();
}
if (args.includes('-v') || args.includes('--version')) {
  console.log(version);
  process.exit();
}
const unknown = args.find((arg) => arg.startsWith('-'));
if (unknown) fail(`Unknown option: ${unknown}\n\n${usage}`);
if (args.length > 1) fail(`One folder at a time, please. A name with spaces needs quotes.\n\n${usage}`);

const folder = args[0] ?? (process.stdin.isTTY ? prompt('Folder for the new app:', 'my-app') : null);
if (!folder) fail(usage);

const dest = path.resolve(folder);
const isNew = !fs.existsSync(dest);
// A new repository can already be there.
if (!isNew && (!fs.statSync(dest).isDirectory() || fs.readdirSync(dest).some((name) => name !== '.git'))) {
  fail(`${dest} already exists and is not empty. Nothing was changed.`);
}
// npm allows these characters in a name.
const name = path.basename(dest).toLowerCase().replace(/[^a-z0-9_.-]+/g, '-').replace(/^[._-]+|-+$/g, '') || 'sokudo-app';

try {
  fs.cpSync(path.join(root, 'templates/basic'), dest, { recursive: true });
  // npm leaves a file named .gitignore out of packages.
  fs.renameSync(path.join(dest, '_gitignore'), path.join(dest, '.gitignore'));
  const file = path.join(dest, 'package.json');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"sokudo-app"', JSON.stringify(name)));
} catch (error) {
  // No half-made app. A folder that was there before stays.
  if (isNew) fs.rmSync(dest, { recursive: true, force: true });
  fail(`Could not make the app: ${error.message}`);
}

const shown = path.relative(process.cwd(), dest);
console.log(`
  Made ${name}${shown ? ` in ${shown}/` : ''}

  Next:
${shown ? `\n    cd ${/\s/.test(shown) ? `"${shown}"` : shown}` : ''}
    bun install
    bun run dev
`);
