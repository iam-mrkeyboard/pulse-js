/** What `sokudo build` and `sokudo analyze` print about a build. */
import type { BuildManifest, BundleStats } from './types';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function summary(stats: BundleStats): string {
  const { staticPages, interactivePages } = stats;
  return `  Size         ${formatBytes(stats.totalSize)}, before compression
    HTML       ${formatBytes(stats.htmlSize)}
    CSS        ${formatBytes(stats.cssSize)}
    JavaScript ${formatBytes(stats.jsSize)}
  Pages        ${staticPages + interactivePages}: ${staticPages} static, without JavaScript, and ${interactivePages} interactive`;
}

/** A line per page, the largest first. Pages can share scripts, so their sizes can add up to more than the total. */
export function pageTable({ pages, scripts }: BuildManifest): string {
  const sizes = new Map(scripts.map(({ path, size }) => [path, size]));
  const rows = pages
    .map(({ path, size, scripts }) => ({ path, size, js: scripts.reduce((sum, url) => sum + (sizes.get(url) ?? 0), 0) }))
    .sort((a, b) => b.js - a.js || b.size - a.size || a.path.localeCompare(b.path))
    .map(({ path, size, js }) => [path, formatBytes(size), js ? formatBytes(js) : 'none']);
  const table = [['Page', 'HTML', 'JavaScript'], ...rows];
  const [first, second] = [0, 1].map((i) => Math.max(...table.map((row) => row[i].length)));
  return table.map(([page, html, js]) => `  ${page.padEnd(first)}  ${html.padStart(second)}  ${js}`).join('\n');
}
