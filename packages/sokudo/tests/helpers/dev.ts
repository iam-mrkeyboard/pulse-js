/** `sokudo dev` for a test, and what a browser does with its pages. */
import fs from 'node:fs';
import path from 'node:path';
import * as acorn from 'acorn';
import { walk } from 'estree-walker';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { DevServer } from '../../src/server/dev-server';
import { ensureSSRDom } from '../../src/server/ssr';
import type { SokudoConfig } from '../../src/bundler/types';

// The preload gives the tests a DOM whose fetch and Response are not the real ones. The server makes its own.
if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
ensureSSRDom();

export interface Dev {
  base: string;
  /** Lines the server printed, without colors. */
  printed: string[];
  get(url: string): Promise<string>;
  /** Save a script and all it imports, as a browser loads them. Returns the file to run, and what a browser would refuse. */
  save(url: string): Promise<{ file: string; failed: string[] }>;
  /** Put a page in the document and run its script. Returns what it reported. */
  open(url: string): Promise<{ html: string; problems: string[] }>;
  stop(): void;
}

export async function startDev(config: SokudoConfig): Promise<Dev> {
  const saved = { log: console.log, error: console.error }, printed: string[] = [];
  console.log = console.error = (...args) => { printed.push(Bun.stripANSI(args.join(' '))); };
  config.devServer.port = 40000 + Math.floor(Math.random() * 20000);
  const server = new DevServer(config), base = `http://localhost:${config.devServer.port}`;
  await server.start();

  const get = async (url: string) => (await fetch(base + url)).text();
  const save = async (entry: string) => {
    const folder = fs.mkdtempSync(path.join(path.resolve(config.root), 'browser-')), files = new Map<string, string>(), failed: string[] = [];
    const visit = async (url: string): Promise<string> => {
      const known = files.get(url);
      if (known) return known;
      const file = path.join(folder, `${files.size}.mjs`);
      files.set(url, file);
      const response = await fetch(new URL(url, base));
      if (!response.ok || !response.headers.get('content-type')?.includes('javascript')) failed.push(`${url} ${response.status}`);
      let code = await response.text();
      for (const { path: name } of new Bun.Transpiler({ loader: 'js' }).scanImports(code)) {
        if (!/^[./]/.test(name)) {
          failed.push(`${url} imports ${name}`);
          continue;
        }
        const next = await visit(new URL(name, new URL(url, base)).href.replace(base, ''));
        code = code.replaceAll(new RegExp(`(["'])${RegExp.escape(name)}\\1`, 'g'), JSON.stringify(next));
      }
      // A browser refuses a module with a type it does not know, or JavaScript that says it is JSON.
      walk(acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' }) as any, { enter(node: any) { if (node.attributes?.length || (node.type === 'ImportExpression' && node.options)) failed.push(`${url} has a type`); } });
      fs.writeFileSync(file, code);
      return file;
    };
    return { file: await visit(entry), failed };
  };
  const open = async (url: string) => {
    const html = await get(url), { error, warn } = console, problems: string[] = [];
    document.body.innerHTML = `<div id="app">${/<div id="app">([^]*)<\/div>\s*<script/.exec(html)![1]}</div>`;
    const { file, failed } = await save(/<script type="module" src="(\/__sokudo\/hydrate[^"]+)"/.exec(html)![1]!);
    problems.push(...failed);
    console.error = console.warn = (...args) => { problems.push(args.join(' ')); };
    try { await import(file); } finally { Object.assign(console, { error, warn }); }
    return { html, problems };
  };
  return { base, printed, get, save, open, stop: () => { server.stop(); Object.assign(console, saved); } };
}
