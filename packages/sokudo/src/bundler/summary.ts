/** What `sokudo build` and `sokudo analyze` say about a build. */
import type { BundleStats, ScriptManifest } from './types';

type PageSize = { path: string; size: number; scripts: string[] };

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function summary({ staticPages, interactivePages, totalSize, htmlSize, cssSize, jsSize }: BundleStats): string {
  const total = staticPages + interactivePages;
  return `  ${total} page${total === 1 ? '' : 's'}: ${staticPages} static, without JavaScript, and ${interactivePages} interactive
  ${formatBytes(totalSize)} before compression: HTML ${formatBytes(htmlSize)}, CSS ${formatBytes(cssSize)}, JavaScript ${formatBytes(jsSize)}`;
}

/**
 * The header and a line per page, the largest scripts first. Pages can share scripts, so their sizes can add up
 * to more than the total. With a limit, only the first pages, and how many are left.
 */
export function pageTable(pages: PageSize[], scripts: ScriptManifest[], limit = Infinity): { header: string; rows: string[]; more: number } {
  const sizes = new Map(scripts.map(({ path, size }) => [path, size]));
  const rows = pages
    .map(({ path, size, scripts }) => ({ path, size, js: scripts.reduce((sum, url) => sum + (sizes.get(url) ?? 0), 0) }))
    .sort((a, b) => b.js - a.js || b.size - a.size || a.path.localeCompare(b.path));
  // One more line would take the place of "1 more page".
  const shown = rows.length > limit + 1 ? rows.slice(0, limit) : rows;
  const table = [['Page', 'HTML', 'JavaScript'], ...shown.map(({ path, size, js }) => [path, formatBytes(size), js ? formatBytes(js) : 'none'])];
  const width = [0, 1, 2].map((i) => Math.max(...table.map((row) => row[i].length)));
  const [header, ...lines] = table.map(([page, html, js]) => `  ${page.padEnd(width[0])}  ${html.padStart(width[1])}  ${js.padStart(width[2])}`);
  return { header, rows: lines, more: rows.length - shown.length };
}
