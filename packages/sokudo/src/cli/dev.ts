// ============================================================================
// FILE: src/cli/commands/dev.ts - FULLY FIXED
// ============================================================================

import pc from 'picocolors';
import type { SokudoConfig } from '../bundler/types';
import { DevServer } from '../server/dev-server';

export async function devCommand(config: SokudoConfig): Promise<void> {


  const server = new DevServer(config);
  await server.start();

  console.log(pc.gray('  Source:   ') + pc.white(config.srcDir));

  console.log('\n' + pc.gray('Press Ctrl+C to stop\n'));
}
