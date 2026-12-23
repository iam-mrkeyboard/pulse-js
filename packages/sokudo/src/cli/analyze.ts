import fs from 'node:fs';
import path from 'node:path';
import { pageTable, summary } from '../bundler/summary';
import type { BuildManifest, SokudoConfig } from '../bundler/types';
import { UsageError } from './args';

export function analyzeCommand(config: SokudoConfig): void {
  const file = path.resolve(config.root, config.outDir, 'manifest.json');
  if (!fs.existsSync(file)) throw new UsageError('There is no build yet. Run sokudo build first.');
  const manifest: BuildManifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log(`\nBuilt ${new Date(manifest.buildTime).toLocaleString()} with Sokudo v${manifest.version}\n`);
  console.log(`${pageTable(manifest)}\n\n${summary(manifest.stats)}\n`);
}
