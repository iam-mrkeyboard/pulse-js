import pc from 'picocolors';
import type { SokudoConfig } from '../bundler/types';
import { DevServer } from '../server/dev-server';

export async function devCommand(config: SokudoConfig, exactPort: boolean): Promise<void> {
  await new DevServer(config).start({ exactPort });
  console.log(pc.gray('  Source:   ') + pc.white(config.srcDir));
  console.log('\n' + pc.gray('Press Ctrl+C to stop\n'));
}
