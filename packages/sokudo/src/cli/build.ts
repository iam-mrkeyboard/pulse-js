import path from 'node:path';
import pc from 'picocolors';
import { build } from '../bundler/index';
import { pageTable, summary } from '../bundler/summary';
import type { SokudoConfig } from '../bundler/types';
import { Steps, formatTime, title } from '../terminal';

export async function buildCommand(config: SokudoConfig): Promise<void> {
  console.log(title('build'));
  const steps = new Steps();
  const { success, manifest, errors, warnings, notes, duration } = await build(config, steps);
  steps.stop();

  if (success) {
    const pages = [...manifest.pages.values()].map((page) => ({ ...page, scripts: page.preloads }));
    const { header, rows, more } = pageTable(pages, manifest.scripts, 10);
    console.log(`\n${pc.dim(header)}\n${rows.join('\n')}`);
    if (more) console.log(pc.dim(`  … and ${more} more: sokudo analyze`));
    console.log(`\n${summary(manifest.stats)}`);
  }
  if (notes.length) console.log(`\n${notes.map((note) => pc.dim(`  ${note}`)).join('\n')}`);
  if (warnings.length) console.warn('');
  for (const { file, message, suggestion } of warnings) {
    console.warn(pc.yellow(`  ⚠ ${file}: ${message}`));
    if (suggestion) console.warn(pc.gray(`    ${suggestion}`));
  }
  if (success) {
    const folder = path.relative(config.root, path.resolve(config.root, config.outDir)) || '.';
    // A .js file can start something that never ends, such as setInterval(). Only then does this timer fire.
    setTimeout(() => process.exit(0), 1000).unref();
    return console.log(`\n  ${pc.green('✓')} ${pc.bold(`Built in ${formatTime(duration)}`)} ${pc.dim(`to ${folder}. Look at it with sokudo preview`)}\n`);
  }

  console.error(pc.red(`\n  ✗ The build failed with ${errors.length === 1 ? '1 error' : `${errors.length} errors`}:\n`));
  for (const { file, message, stack } of errors) {
    console.error(pc.red(`  ${file}: ${message}`));
    if (stack && config.debug) console.error(pc.gray(`  ${stack}`));
  }
  console.error('');
  process.exit(1);
}
