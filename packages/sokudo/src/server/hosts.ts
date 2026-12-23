/** Where the dev and preview servers listen, and which requests they answer. */
import { lookup } from 'node:dns/promises';
import os from 'node:os';
import pc from 'picocolors';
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

/**
 * If another program has this port. `localhost` can be two addresses, 127.0.0.1 and ::1. Bun 1.4 starts on
 * one of them when the other is taken, and a browser would then open one or the other.
 */
async function isTaken(hostname: string, port: number): Promise<boolean> {
  const found = await lookup(hostname, { all: true }).catch(() => []);
  return found.some(({ address }) => {
    try {
      Bun.serve({ hostname: address, port, fetch: () => new Response() }).stop(true);
    } catch (error: any) {
      return error.code === 'EADDRINUSE';
    }
  });
}

/** Start a server. If the port is taken, take the next free one, unless it has to be this port. */
export async function listen(options: Bun.Serve.Options<any>, hostname: string, port: number, exactPort: boolean): Promise<Bun.Server<any>> {
  const last = exactPort || port === 0 ? port : Math.min(port + 20, 65535);
  for (let next = port; next <= last; next++) {
    if (next && (await isTaken(hostname, next))) continue;
    const server = Bun.serve({ ...options, hostname, port: next } as Bun.Serve.Options<any>);
    if (next !== port) console.log(pc.yellow(`\n  Port ${port} is in use, so this is port ${next}.`));
    return server;
  }
  throw Object.assign(new Error(`Port ${port} is in use. Choose another one with --port, or stop the program that uses it.`), { code: 'EADDRINUSE' });
}

/** The lines that say where to open the site. */
export function addresses(host = 'localhost', port: number): string {
  const line = (name: string, value: string) => `  ${pc.cyan('➜')} ${name.padEnd(8)} ${value}`;
  const url = (name: string) => pc.bold(`http://${name}:${port}`);
  if (!EVERY_ADDRESS.includes(host)) return `${line('Local', url(host))}\n${line('Network', pc.dim('use --host to open it to your network'))}`;
  const found = Object.values(os.networkInterfaces()).flat().filter((a) => a?.family === 'IPv4' && !a.internal);
  return [line('Local', url('localhost')), ...found.map((a) => line('Network', url(a!.address)))].join('\n');
}
