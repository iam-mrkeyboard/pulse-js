import { expect, test } from 'bun:test';
import path from 'node:path';

// In a process of its own: the other tests register their own DOM.
test('rendering on the server runs no scripts and loads no files that the markup names', async () => {
  const code = `
    let asked = 0;
    const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch() { asked++; return new Response(''); } });
    const url = 'http://127.0.0.1:' + server.port;
    await import(${JSON.stringify(path.join(import.meta.dir, '../src/server/ssr.ts'))});
    const add = (tag, attributes) => document.body.appendChild(Object.assign(document.createElement(tag), attributes));
    add('iframe', { src: url + '/frame' });
    add('link', { rel: 'stylesheet', href: url + '/a.css' });
    add('script', { src: url + '/a.js' });
    add('img', { src: url + '/a.png' });
    add('script', { textContent: 'globalThis.ran = true' });
    await new Promise((done) => setTimeout(done, 300));
    console.log(JSON.stringify({ asked, ran: globalThis.ran ?? false }));
    process.exit(0);`;
  const child = Bun.spawn(['bun', '-e', code], { stdout: 'pipe', stderr: 'ignore' });
  expect(JSON.parse((await new Response(child.stdout as any).text()).trim().split('\n').pop()!)).toEqual({ asked: 0, ran: false });
});
