#!/usr/bin/env bun
/**
 * Makes a new Sokudo app from templates/basic, and installs its packages.
 * Usage: bun create sokudo my-app
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const usage = `Usage: bun create sokudo <folder>

  bun create sokudo my-app    Make an app in my-app/
  bun create sokudo .         Make an app in this folder, which must be empty

  --no-install     Do not install the packages
  -h, --help       Show this help
  -v, --version    Show the version`;

const { env, stdout: out } = process;
const animates = Boolean(out.isTTY) && !env.CI && env.TERM !== 'dumb', colors = env.NO_COLOR ? false : animates || Boolean(env.FORCE_COLOR);
const style = (open, close) => (text) => (colors ? `\x1b[${open}m${text}\x1b[${close}m` : text);
const bold = style(1, 22), dim = style(2, 22), red = style(31, 39), green = style(32, 39);
/** From violet to blue, or magenta where a terminal has few colors. */
function shine(text) {
  if (!colors || !/truecolor|24bit/i.test(env.COLORTERM ?? '')) return style(35, 39)(text);
  const letters = [...text], mix = (from, to, i) => Math.round(from + ((to - from) * i) / Math.max(1, letters.length - 1));
  return letters.map((letter, i) => `\x1b[38;2;${mix(167, 56, i)};${mix(139, 189, i)};${mix(250, 248, i)}m${letter}`).join('') + '\x1b[39m';
}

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
const installs = !args.includes('--no-install');
if (!installs) args.splice(args.indexOf('--no-install'), 1);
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
console.log(`\n  ⚡ ${bold(shine('Sokudo'))} ${dim(`v${version}`)}  a new app\n`);
console.log(`  ${green('✓')} Made ${name}${shown ? ` in ${shown}/` : ''}`);
const installed = installs && (await install());
console.log(`
  Next:
${shown ? `\n    cd ${/\s/.test(shown) ? `"${shown}"` : shown}` : ''}${installed ? '' : '\n    bun install'}
    bun run dev
`);

/** Install the packages, with a line that moves while they download. The app is fine without: its owner can install them later. */
async function install() {
  const since = performance.now(), stop = spin('Installing packages');
  const { exited, stdout, stderr } = Bun.spawn([process.execPath, 'install'], { cwd: dest, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  const [code, ...output] = await Promise.all([exited, new Response(stdout).text(), new Response(stderr).text()]);
  stop();
  if (code === 0) {
    console.log(`  ${green('✓')} Installed the packages ${dim(`in ${((performance.now() - since) / 1000).toFixed(1)} s`)}`);
    return true;
  }
  const reasons = output.join('\n').split('\n').filter((line) => /^error/i.test(line.trim())).slice(0, 3);
  console.log(`  ${red('✗')} The packages could not be installed${reasons.map((line) => `\n    ${dim(line.trim())}`).join('')}`);
  return false;
}

/** Shows a moving line in a terminal, and returns what removes it. */
function spin(text) {
  if (!animates) return () => {};
  let frame = 0;
  const timer = setInterval(() => process.stdout.write(`\r\x1b[2K  ${shine(`${'⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'[frame++ % 10]} ${text}`)}`), 80);
  return () => {
    clearInterval(timer);
    process.stdout.write('\r\x1b[2K');
  };
}
