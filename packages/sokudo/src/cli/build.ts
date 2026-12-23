import pc from 'picocolors';
import { build } from '../bundler/index';
import type { SokudoConfig } from '../bundler/types';

export async function buildCommand(config: SokudoConfig): Promise<void> {
  const { success, errors, warnings, duration } = await build(config);

  for (const { file, message, suggestion } of warnings) {
    console.warn(pc.yellow(`⚠ ${file}: ${message}`));
    if (suggestion) console.warn(pc.gray(`  ${suggestion}`));
  }
  if (success) return console.log(pc.green(`✓ Built in ${duration} ms`));

  console.error(pc.red(`✗ The build failed with ${errors.length === 1 ? '1 error' : `${errors.length} errors`}:`));
  for (const { file, message, stack } of errors) {
    console.error(pc.red(`  ${file}: ${message}`));
    if (stack && config.debug) console.error(pc.gray(`  ${stack}`));
  }
  process.exit(1);
}
