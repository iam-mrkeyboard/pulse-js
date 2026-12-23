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

/** Start a server. If the port is taken, take the next free one, unless it has to be this port. */
export function listen(options: Omit<Bun.Serve.Options<any>, 'port'>, port: number, exactPort: boolean): Bun.Server<any> {
  for (let next = port; ; next++) {
    try {
      const server = Bun.serve({ ...options, port: next } as Bun.Serve.Options<any>);
      if (next !== port) console.log(`\n  Port ${port} is in use, so this is port ${next}.`);
      return server;
    } catch (error: any) {
      if (error.code !== 'EADDRINUSE') throw error;
      if (exactPort || next >= Math.min(port + 20, 65535)) throw Object.assign(new Error(`Port ${port} is in use. Choose another one with --port, or stop the program that uses it.`), { code: error.code });
    }
  }
}

/** The lines that say where to open the site. */
export function addresses(host = 'localhost', port: number): string {
  if (!EVERY_ADDRESS.includes(host)) return `  Local:    http://${host}:${port}\n  Network:  use --host to open it to your network`;
  const found = Object.values(os.networkInterfaces()).flat().filter((a) => a?.family === 'IPv4' && !a.internal);
  return [`  Local:    http://localhost:${port}`, ...found.map((a) => `  Network:  http://${a!.address}:${port}`)].join('\n');
}
