/**
 * Summarizes js-framework-benchmark results as Markdown: medians over all rounds, the ratio to
 * vanillajs, the geometric mean, and the geometric mean of each round, which shows how far to trust it.
 *
 *   bun summary.ts <results folder> [<another round> …]
 */
import fs from 'node:fs';
import path from 'node:path';

type Values = Record<string, { values: number[] }>;
type Table = Record<string, Record<string, number[]>>;

const folders = Bun.argv.slice(2);
if (!folders.length) throw new Error('Usage: bun summary.ts <results folder> [<another round> …]');

const median = (list: number[]) => {
  const sorted = [...list].sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const geomean = (list: number[]) => Math.exp(list.reduce((sum, x) => sum + Math.log(x), 0) / list.length);

const total: Table = {}, script: Table = {}, other: Table = {};
const rounds: Table[] = [];
for (const folder of folders) {
  const round: Table = {};
  for (const file of fs.readdirSync(folder).filter((name) => name.endsWith('.json'))) {
    const { framework, benchmark, type, values } = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8')) as { framework: string; benchmark: string; type: string; values: Values };
    if (!benchmark) continue;
    const name = framework.replace(/-keyed$/, '');
    const add = (table: Table, key: string) => ((table[benchmark] ??= {})[name] ??= []).push(...values[key].values);
    if (type === 'cpu') { add(total, 'total'); add(script, 'script'); add(round, 'total'); }
    else add(other, 'DEFAULT');
  }
  if (Object.keys(round).length) rounds.push(round);
}

function print(title: string, table: Table, ratios: boolean) {
  const tests = Object.keys(table).sort();
  if (!tests.length) return;
  const names = [...new Set(tests.flatMap((test) => Object.keys(table[test])))].sort((a, b) => Number(b === 'vanillajs') - Number(a === 'vanillajs') || a.localeCompare(b));
  const missing = tests.flatMap((test) => names.filter((name) => !table[test][name]).map((name) => `${name} ${test}`));
  if (missing.length) throw new Error(`Missing results: ${missing.join(', ')}`);
  const row = (cells: string[]) => console.log(`| ${cells.join(' | ')} |`);
  const ratio = (test: string, name: string) => median(table[test][name]) / median(table[test].vanillajs);

  console.log(`\n### ${title}\n`);
  row(['Test', ...names, 'Runs']);
  row(['---', ...names.map(() => '---:'), '---:']);
  for (const test of tests) {
    row([test, ...names.map((name) => median(table[test][name]).toFixed(ratios ? 1 : 2) + (ratios ? ` (${ratio(test, name).toFixed(2)}×)` : '')), String(Math.min(...names.map((name) => table[test][name].length)))]);
  }
  if (!ratios) return;
  row(['**Geometric mean**', ...names.map((name) => `**${geomean(tests.map((test) => ratio(test, name))).toFixed(3)}×**`), '']);
  if (table === total && rounds.length > 1) {
    rounds.forEach((round, i) => row([`Round ${i + 1} alone`, ...names.map((name) => `${geomean(Object.keys(round).map((test) => median(round[test][name]) / median(round[test].vanillajs))).toFixed(3)}×`), '']));
  }
}

print('Total time, median ms', total, true);
print('Script time, median ms', script, true);
print('Memory (MB), size (KB) and first paint (ms)', other, false);
