// Serves the built docs site as is ("link"), or with each page's stylesheet inlined and allowed by its SHA-256 hash.
import http from 'node:http'; import { readFileSync, readdirSync, statSync } from 'node:fs'; import { gzipSync } from 'node:zlib'; import { createHash } from 'node:crypto';
export const DIST = new URL('../../../apps/docs/dist/', import.meta.url).pathname;
export const pages = (d = '', out = []) => { for (const f of readdirSync(DIST + d)) { const p = d + f; if (statSync(DIST + p).isDirectory()) pages(p + '/', out); else if (f === 'index.html') out.push('/' + d); } return out.sort(); };
export const hash = (s) => "'sha256-" + createHash('sha256').update(s).digest('base64') + "'";
// About 30 KB gzip of unused but unique rules, the size of a large CSS framework.
const big = Array.from({ length: 2600 }, (_, i) => { const h = createHash('md5').update('r' + i).digest('hex'); return `.u-${h.slice(0, 6)}{margin:${i % 97}px;color:#${h.slice(6, 12)}}`; }).join('');
const LINK = /<link rel="stylesheet" href="([^"]+)">/;
const csp = (extra = '') => `default-src 'self'${extra && `; style-src 'self' ${extra}`}`;
export async function serve(variant, { tamper = false } = {}) {
  const cache = {};
  const make = (url) => {
    const isBig = url.startsWith('/big/'), u = isBig ? url.slice(4) : url;
    if (!u.endsWith('/')) return { type: u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css' : u.endsWith('.svg') ? 'image/svg+xml' : 'text/plain', body: readFileSync(DIST + u) + (isBig ? big : ''), cc: 'public,max-age=31536000,immutable' };
    let html = readFileSync(DIST + u + 'index.html', 'utf8'), policy = csp(); const href = html.match(LINK)?.[1];
    if (variant === 'link') { if (isBig) html = html.replace(LINK, `<link rel="stylesheet" href="/big${href}">`); }
    else if (href) {
      const css = readFileSync(DIST + href, 'utf8') + (isBig ? big : ''); if (/<\/style/i.test(css)) throw Error('unsafe css ' + u);
      const p = csp(hash(css)), style = `<style>${css}${tamper ? 'body{color:red}' : ''}</style>`;
      if (variant === 'inline') policy = p;                                        // page-specific header
      const meta = variant === 'inline' ? '' : `<meta http-equiv="Content-Security-Policy" content="${p}">`; // policy travels in the page
      if (variant === 'meta') policy = '';                                          // 'meta+header' keeps today's strict header too
      html = html.replace(LINK, () => meta + style);
    }
    return { type: 'text/html; charset=utf-8', body: html, cc: 'no-cache', policy };
  };
  const s = http.createServer((q, r) => { try { const f = cache[q.url] ??= ((x) => ({ ...x, gz: gzipSync(x.body, { level: 9 }) }))(make(q.url)); r.writeHead(200, { 'content-type': f.type, 'content-encoding': 'gzip', 'cache-control': f.cc, ...(f.policy && { 'content-security-policy': f.policy }) }); r.end(f.gz); } catch (e) { r.writeHead(404); r.end(); } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); s.unref();
  return { origin: 'http://127.0.0.1:' + s.address().port, close: () => s.close(), html: (u) => (cache[u] ??= ((x) => ({ ...x, gz: gzipSync(x.body, { level: 9 }) }))(make(u))) };
}
