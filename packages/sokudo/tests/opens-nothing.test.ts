/** A page opens, asks and sends nothing while it renders, so the build ends and no server hears of it (#254). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { buildFixture, type Fixture } from './helpers/fixture';

/** What a script does, and what the page shows for it. */
const PAGES: Record<string, [script: string, shown: string]> = {
  socket: ["const s = new WebSocket(at('ws')); s.onopen = () => { n++; }; if (s.readyState === WebSocket.OPEN) s.send('a'); n = s.readyState + ' ' + s.url.slice(0, 5);", '0 ws://'],
  events: ["const s = new EventSource(at('http')); s.addEventListener('message', () => { n++; }); n = s.readyState === s.CONNECTING; onCleanup(() => s.close());", 'true'],
  request: ["const x = new XMLHttpRequest(); x.open('GET', at('http')); x.setRequestHeader('a', 'b'); x.onload = () => { n++; }; x.send(); n = x.readyState === XMLHttpRequest.DONE;", 'false'],
  channel: ["const c = new BroadcastChannel('cart'); c.onmessage = () => { n++; }; c.postMessage(1); n = c.name;", 'cart'],
  worker: ["const w = new Worker(URL.createObjectURL(new Blob([`fetch('${at('http')}')`]))); w.postMessage(1); w.terminate(); n = typeof w.onmessage;", 'undefined'],
  shared: ["const w = new SharedWorker('a.js'); w.port.start(); w.port.postMessage(1); n = typeof w.port;", 'object'],
  beacon: ["n = navigator.sendBeacon(at('http'), 'x');", 'true'],
  ask: ["alert('hello'); n = [confirm('Sure?'), prompt('Name?')].join();", 'false,'],
  mine: ["class Cart extends WebSocket { add() { return 'added'; } } n = new Cart(at('ws')).add();", 'added'],
};
const NAMES = ['WebSocket', 'EventSource', 'XMLHttpRequest', 'BroadcastChannel', 'Worker', 'SharedWorker', 'setTimeout', 'fetch'];

describe('a page that opens something', () => {
  const g = globalThis as any;
  let heard = 0;
  const server = Bun.listen({ hostname: 'localhost', port: 0, socket: { open(socket) { heard++; socket.end(); }, data() {} } });
  const before = NAMES.map((name) => g[name]);
  let fx: Fixture;
  beforeAll(async () => {
    g.at = (protocol: string) => `${protocol}://localhost:${server.port}/`;
    fx = await buildFixture(Object.fromEntries(Object.entries(PAGES).map(([name, [script]]) => [`src/pages/${name}.soku`, `<script>\n  const at = globalThis.at;\n  let n = 0;\n  ${script}\n</script>\n<p>{String(n)}</p>`])));
  }, 30_000);
  afterAll(() => { delete g.at; fx?.cleanup(); server.stop(true); });

  test.each(Object.entries(PAGES).map(([name, [, shown]]) => [name, shown]))('%s', (name, shown) => {
    expect(fx.html(name).replace(/<!--.*?-->/g, '')).toContain(`<p>${shown}</p>`);
  });
  test('and no server hears of it', async () => {
    await Bun.sleep(50);
    expect(heard).toBe(0);
  });
  test('the build gets its own back', () => {
    expect(NAMES.map((name) => g[name])).toEqual(before);
    expect(NAMES.filter((name) => name in g)).toEqual(NAMES.filter((_, i) => before[i] !== undefined));
  });
});
