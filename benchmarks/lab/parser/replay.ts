/** Replays the recorded parses in a fresh process: `bun parser/replay.ts <acorn|acorn-once|oxc|oxc-raw> [times]` */
import fs from 'node:fs';
import path from 'node:path';
const [kind, times = '1'] = Bun.argv.slice(2);
const calls: { kind: string; code: string }[] = JSON.parse(fs.readFileSync(path.join(import.meta.dir, '../out/parser-corpus.json'), 'utf8'));
const modules = calls.filter((c) => c.kind === 'module').map((c) => c.code), expressions = calls.filter((c) => c.kind === 'expression').map((c) => c.code);

let start = performance.now(), parse: (code: string) => any, expression: (code: string) => any;
if (kind.startsWith('acorn')) {
  const { Parser } = await import('../../../packages/sokudo/node_modules/acorn/dist/acorn.mjs') as any;
  const options = { ecmaVersion: 'latest', sourceType: 'module' };
  const seen = new Map<string, any>();
  parse = kind === 'acorn' ? (code) => Parser.parse(code, options) : (code) => { let ast = seen.get(code); if (!ast) seen.set(code, (ast = Parser.parse(code, options))); return ast; };
  expression = (code) => Parser.parseExpressionAt(code, 0, options);
} else {
  const oxc = await import('oxc-parser') as any;
  const options: any = { sourceType: 'module' };
  if (kind === 'oxc-raw') { if (!oxc.rawTransferSupported()) { console.log('raw transfer is not supported here'); process.exit(); } options.rawTransfer = true; }
  // `.program` is built when it is read, so read it.
  parse = (code) => { const result = oxc.parseSync('x.js', code, options), program = result.program; if (result.errors.length) throw new Error(result.errors[0].message); return program; };
  expression = (code) => parse(`(${code})`);
}
const load = performance.now() - start;
let failed = 0;
const attempt = (run: (code: string) => any, code: string) => { try { run(code); } catch { failed++; } };
start = performance.now();
const all: number[] = [];
for (let i = 0; i < +times; i++) {
  const from = performance.now();
  for (const code of modules) attempt(parse, code);
  for (const code of expressions) attempt(expression, code);
  all.push(performance.now() - from);
}
console.log(JSON.stringify({ kind, load: +load.toFixed(1), first: +all[0].toFixed(1), ...(all.length > 1 && { warm: +all.slice(-5).sort((a, b) => a - b)[2].toFixed(1) }), failed: failed / +times }));
