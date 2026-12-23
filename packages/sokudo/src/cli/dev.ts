import type { SokudoConfig } from '../bundler/types';
import { DevServer } from '../server/dev-server';
import { Spinner } from '../terminal';

export async function devCommand(config: SokudoConfig, exactPort: boolean): Promise<void> {
  const spinner = new Spinner();
  spinner.show('Starting the development server');
  try {
    await new DevServer(config).start({ exactPort });
  } finally {
    spinner.hide();
  }
}
