import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { pageTable, summary } from '../bundler/summary';
import type { BuildManifest, SokudoConfig } from '../bundler/types';
import { title } from '../terminal';
import { UsageError } from './args';

export function analyzeCommand(config: SokudoConfig): void {
  const file = path.resolve(config.root, config.outDir, 'manifest.json');
  if (!fs.existsSync(file)) throw new UsageError('There is no build yet. Run sokudo build first.');
  const { pages, scripts, stats, buildTime, version }: BuildManifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { header, rows } = pageTable(pages, scripts);
  console.log(`${title('analyze')}\n${pc.dim(header)}\n${rows.join('\n')}\n\n${summary(stats)}`);
  console.log(pc.dim(`  Built ${new Date(buildTime).toLocaleString()} with Sokudo v${version}\n`));
}
