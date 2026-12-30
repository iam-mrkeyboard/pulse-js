/** What the commands print. A terminal gets a spinner. A file, a pipe or CI gets plain lines. */
import path from 'node:path';
import pc from 'picocolors';
import { VERSION } from './version';

/** Hears what a build is doing. */
export interface Progress {
  start(text: string): void;
  /** How many parts of the step are done. */
  update(done: number, total: number): void;
  done(text: string): void;
}

const FRAMES = [...'⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'];
const METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;
const VIOLET = [167, 139, 250], BLUE = [56, 189, 248];

const animates = () => Boolean(process.stdout.isTTY) && !process.env.CI && process.env.TERM !== 'dumb';

/** Letters that go from violet to blue, or the nearest a terminal can do. */
function shine(text: string): string {
  if (!pc.isColorSupported) return text;
  if (!/truecolor|24bit/i.test(process.env.COLORTERM ?? '')) return pc.magenta(text);
  const letters = [...text];
  const color = (i: number) => VIOLET.map((from, k) => Math.round(from + ((BLUE[k] - from) * i) / Math.max(1, letters.length - 1))).join(';');
  return letters.map((letter, i) => `\x1b[38;2;${color(i)}m${letter}`).join('') + '\x1b[39m';
}

export const title = (command: string) => `\n  ⚡ ${pc.bold(shine('Sokudo'))} ${pc.dim(`v${VERSION}`)}  ${command}\n`;

export const formatTime = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);

/** One line at the bottom that moves while something runs. What takes less than a frame does not show it. */
export class Spinner {
  private text = '';
  private frame = 0;
  private drawn = 0;
  private timer?: Timer;
  private readonly print = METHODS.map((name) => console[name]);

  show(text: string): void {
    this.text = text;
    if (this.timer || !animates()) return;
    this.timer = setInterval(() => this.draw(), 80);
    this.timer.unref();
    // What a component prints goes above the line, not into it.
    for (const name of METHODS) {
      const print = console[name];
      this.print[METHODS.indexOf(name)] = print;
      console[name] = (...args: unknown[]) => {
        this.erase();
        print.apply(console, args);
      };
    }
  }

  /** Another text for the same work. Draws it now if the last frame is old, because code that keeps the program busy stops the timer. */
  change(text: string): void {
    this.text = text;
    if (this.timer && performance.now() - this.drawn > 80) this.draw();
  }

  hide(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = undefined;
    this.erase();
    METHODS.forEach((name, i) => { console[name] = this.print[i]; });
  }

  private draw(): void {
    this.drawn = performance.now();
    const line = `${FRAMES[this.frame++ % FRAMES.length]} ${this.text}`.slice(0, (process.stdout.columns || 80) - 3);
    process.stdout.write(`\r\x1b[2K  ${shine(line)}`);
  }

  private erase(): void {
    if (this.drawn) process.stdout.write('\r\x1b[2K');
    this.drawn = 0;
  }
}

/** The steps of a build: a spinner for the one that runs, and a line with its time for each that is done. */
export class Steps implements Progress {
  private readonly spinner = new Spinner();
  private running = '';
  private since = 0;

  start(text: string): void {
    this.running = text;
    this.since = performance.now();
    this.spinner.show(text);
  }

  update(done: number, total: number): void {
    const width = 20, full = Math.round((done / total) * width);
    this.spinner.change(`${this.running} ${'▰'.repeat(full)}${'▱'.repeat(width - full)} ${done}/${total}`);
  }

  done(text: string): void {
    this.spinner.hide();
    this.running = '';
    console.log(`  ${pc.green('✓')} ${text.padEnd(36)} ${pc.dim(formatTime(performance.now() - this.since).padStart(7))}`);
  }

  /** The step that runs, if any, did not get to its end. */
  stop(): void {
    this.spinner.hide();
    if (this.running) console.log(`  ${pc.red('✗')} ${this.running}`);
    this.running = '';
  }
}

/** Something that happened in the dev server. */
export function logEvent(what: string, text: string, kind: 'done' | 'change' | 'warning' | 'error' = 'done'): void {
  const sign = { done: pc.green('✓'), change: pc.cyan('↻'), warning: pc.yellow('⚠'), error: pc.red('✗') }[kind];
  const line = `  ${pc.dim(new Date().toLocaleTimeString('en-GB'))}  ${sign} ${what.padEnd(28)} ${kind === 'error' ? pc.red(text) : kind === 'warning' ? pc.yellow(text) : pc.dim(text)}`;
  (kind === 'error' || kind === 'warning' ? console.error : console.log)(line);
}

const OWN_CODE = path.dirname(import.meta.dir);

/** An error, and the functions it comes from. A page runs as one generated file, whose lines say nothing. */
export function logError(what: string, error: Error): void {
  logEvent(what, error.message.replace(/^Sokudo Error: /, ''), 'error');
  const calls = (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line) && !line.includes(OWN_CODE)).slice(0, 4);
  if (calls.length) console.error(calls.map((line) => pc.dim(`      ${line.trim().replace(/ \(\S*[\\/]\.sokudo[\\/].*\)$/, '')}`)).join('\n'));
}
