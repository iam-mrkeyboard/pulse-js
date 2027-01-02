import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import type { SokudoConfig } from '../bundler/types';
import { addresses, listen, refusal, refused } from '../server/hosts';
import { title } from '../terminal';
import { UsageError } from './args';
import { fileFor } from '../server/public-files';
import { copiedFiles } from '../bundler/out-dir';

/** Policy the build recorded for a page URL (optimization.inlineCSS), so preview behaves like the host. */
export function pageCsp(manifest: { pages?: { path: string; csp?: string }[] }, pathname: string): Record<string, string> {
  let route = pathname.replace(/\/index\.html$/, '').replace(/\/+$/, '') || '/';
  try { route = decodeURI(route); } catch { /* malformed URL: no page matches */ }
  const csp = manifest.pages?.find((p) => p.path === route)?.csp;
  return csp ? { 'Content-Security-Policy': csp } : {};
}

/** A file of the build, compressed if the browser takes it, with the headers a good host sends. `copied` are the files from public/. */
export function previewResponse(outDir: string, manifest: Parameters<typeof pageCsp>[0], req: Request, copied: string[] = []): Response {
  const { pathname } = new URL(req.url);
  const file = fileFor(outDir, pathname);
  if (!file) return new Response('404 Not Found', { status: 404 });

  const name = path.relative(outDir, file).split(path.sep).join('/');
  const headers: Record<string, string> = {
    'Content-Type': getContentType(file),
    // Only a name with a hash in it always means the same content.
    'Cache-Control': isHashed(name) && !copied.includes(name) ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...pageCsp(manifest, pathname),
  };
  const accepted = req.headers.get('accept-encoding') ?? '';
  let sent = file, best = 0;
  for (const [encoding, end] of [['br', '.br'], ['gzip', '.gz']]) {
    if (!fs.existsSync(file + end)) continue;
    headers.Vary = 'Accept-Encoding';
    const wish = wishFor(encoding, accepted);
    if (wish <= best) continue;
    best = wish;
    headers['Content-Encoding'] = encoding;
    sent = file + end;
  }
  return new Response(Bun.file(sent), { headers });
}

/** How much a browser wants an encoding, from 0 (not at all) to 1: `gzip;q=0.5, *;q=0`. */
function wishFor(encoding: string, accepted: string): number {
  const wishes = new Map(accepted.toLowerCase().split(',').map((item) => {
    const [name, ...rest] = item.split(';').map((part) => part.trim()), q = rest.find((part) => /^q\s*=/.test(part));
    return [name, q ? Number(q.slice(q.indexOf('=') + 1)) || 0 : 1];
  }));
  return wishes.get(encoding) ?? wishes.get('*') ?? 0;
}

const isHashed = (name: string) => /^assets\/.*-[a-z0-9]{8}\.\w+(\.map)?$/.test(name);

export async function previewCommand(config: SokudoConfig, exactPort: boolean): Promise<void> {
  const outDir = path.resolve(config.root, config.outDir);

  const manifestFile = path.join(outDir, 'manifest.json');
  if (!fs.existsSync(manifestFile)) throw new UsageError('There is no build yet. Run sokudo build first.');
  const manifest: Parameters<typeof pageCsp>[0] = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));

  const { host } = config.devServer, copied = copiedFiles(outDir);
  const server = await listen({
    fetch: (req) => {
      const reason = refusal(req, config.devServer);
      return reason ? refused(reason) : previewResponse(outDir, manifest, req, copied);
    },
  }, host ?? 'localhost', config.devServer.port, exactPort);

  console.log(`${title('preview')}\n${addresses(host, server.port!)}\n\n  ${pc.dim(`Serves ${path.relative(config.root, outDir) || '.'}. Press Ctrl+C to stop`)}\n`);
}

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'application/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.eot': 'application/vnd.ms-fontobject',
  };

  return types[ext] || Bun.file(filePath).type;
}
