import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import type { SokudoConfig } from '../bundler/types';
import { addresses, listen, refusal, refused } from '../server/hosts';
import { UsageError } from './args';
import { fileFor } from '../server/public-files';

/** Policy the build recorded for a page URL (optimization.inlineCSS), so preview behaves like the host. */
export function pageCsp(manifest: { pages?: { path: string; csp?: string }[] }, pathname: string): Record<string, string> {
  let route = pathname.replace(/\/index\.html$/, '').replace(/\/+$/, '') || '/';
  try { route = decodeURI(route); } catch { /* malformed URL: no page matches */ }
  const csp = manifest.pages?.find((p) => p.path === route)?.csp;
  return csp ? { 'Content-Security-Policy': csp } : {};
}

/** A file of the build, compressed if the browser takes it, with the headers a good host sends. */
export function previewResponse(outDir: string, manifest: Parameters<typeof pageCsp>[0], req: Request): Response {
  const { pathname } = new URL(req.url);
  const file = fileFor(outDir, pathname);
  if (!file) return new Response('404 Not Found', { status: 404 });

  const headers: Record<string, string> = {
    'Content-Type': getContentType(file),
    // Only a name with a hash in it always means the same content.
    'Cache-Control': isHashed(path.relative(outDir, file)) ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...pageCsp(manifest, pathname),
  };
  const accepted = req.headers.get('accept-encoding') ?? '';
  let sent = file;
  for (const [encoding, end] of [['gzip', '.gz'], ['br', '.br']]) {
    if (!fs.existsSync(file + end)) continue;
    headers.Vary = 'Accept-Encoding';
    if (!new RegExp(`\\b${encoding}\\b`).test(accepted)) continue;
    headers['Content-Encoding'] = encoding;
    sent = file + end;
  }
  return new Response(Bun.file(sent), { headers });
}

const isHashed = (file: string) => /^assets[\\/].*-[a-z0-9]{8}\.(js|css)(\.map)?$/.test(file);

export async function previewCommand(config: SokudoConfig, exactPort: boolean): Promise<void> {
  const outDir = path.resolve(config.root, config.outDir);

  const manifestFile = path.join(outDir, 'manifest.json');
  if (!fs.existsSync(manifestFile)) throw new UsageError('There is no build yet. Run sokudo build first.');
  const manifest: Parameters<typeof pageCsp>[0] = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));

  const { host } = config.devServer;
  const server = listen({
    hostname: host ?? 'localhost',
    fetch: (req) => {
      const reason = refusal(req, config.devServer);
      return reason ? refused(reason) : previewResponse(outDir, manifest, req);
    },
  }, config.devServer.port, exactPort);

  console.log(pc.bold(pc.magenta('\n📦 Sokudo Preview\n')));
  console.log(addresses(host, server.port!));
  console.log(pc.gray('  Serving:  ') + pc.white(outDir));
  console.log('\n' + pc.gray('Press Ctrl+C to stop\n'));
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
