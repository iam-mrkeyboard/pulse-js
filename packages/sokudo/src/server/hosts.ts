/** Where the dev and preview servers listen, and which requests they answer. */
import os from 'node:os';
import type { SokudoConfig } from '../bundler/types';

type HostOptions = Pick<SokudoConfig['devServer'], 'host' | 'allowedHosts'>;

const EVERY_ADDRESS = ['0.0.0.0', '::'];
const IP = /^(\d+\.\d+\.\d+\.\d+|\[[\da-f:.]+\])$/i;

/**
 * Why a request is refused, or undefined. A page on another site can point a name of its
 * own at this computer, and a browser would then let it read the answers. So only names
 * that are known to be this server get one.
 */
export function refusal(req: Request, { host, allowedHosts = [] }: HostOptions): string | undefined {
  const name = (req.headers.get('host') ?? '').replace(/:\d+$/, '').toLowerCase();
  const isAllowed = (name: string) => allowedHosts.map((a) => a.toLowerCase()).some((a) => name === a || (a.startsWith('.') && `.${name}`.endsWith(a)));
  const known = name === 'localhost' || name.endsWith('.localhost') || IP.test(name) || name === host?.toLowerCase() || isAllowed(name);
  if (!known) return `The host "${name}" is not allowed. To allow it, add it to devServer.allowedHosts in sokudo.config.ts.`;
  // Browsers send the page's origin with a WebSocket request, and do not stop other sites from opening one.
  const origin = req.headers.get('origin');
  if (!req.headers.get('upgrade') || !origin) return;
  const from = URL.canParse(origin) ? new URL(origin) : undefined;
  if (from?.host !== req.headers.get('host')?.toLowerCase() && !isAllowed(from?.hostname ?? '')) return `A page of ${origin} cannot connect to this server.`;
}

export const refused = (reason: string) => new Response(reason, { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

/** The lines that say where to open the site. */
export function addresses(host = 'localhost', port: number): string {
  if (!EVERY_ADDRESS.includes(host)) return `  Local:    http://${host}:${port}\n  Network:  use --host to open it to your network`;
  const found = Object.values(os.networkInterfaces()).flat().filter((a) => a?.family === 'IPv4' && !a.internal);
  return [`  Local:    http://localhost:${port}`, ...found.map((a) => `  Network:  http://${a!.address}:${port}`)].join('\n');
}
