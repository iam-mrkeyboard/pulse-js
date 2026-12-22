/** Preload for `sokudo build`: adds up the time spent in acorn, and saves everything it was asked to parse. */
import fs from 'node:fs';
import path from 'node:path';
const acorn = await import(path.join(import.meta.dir, '../../../packages/sokudo/node_modules/acorn/dist/acorn.mjs'));
const { Parser } = acorn as any;

const calls: { kind: string; code: string; options: any }[] = [];
const spent: Record<string, { calls: number; ms: number; chars: number }> = {};
let depth = 0;
const wrap = (owner: any, name: string, kind: string, save: boolean) => {
  const original = owner[name];
  owner[name] = function (this: any, ...args: any[]) {
    if (save) calls.push({ kind, code: kind === 'expression' ? String(args[0]).slice(args[1]) : String(args[0]), options: args[args.length - 1] });
    const outer = depth++ === 0, start = performance.now();
    try { return original.apply(this, args); } finally {
      depth--;
      const entry = (spent[kind] ??= { calls: 0, ms: 0, chars: 0 });
      if (save) { entry.calls++; entry.chars += String(args[0]).length; }
      if (outer) entry.ms += performance.now() - start;
    }
  };
};
wrap(Parser, 'parse', 'module', true);
wrap(Parser, 'parseExpressionAt', 'expression', true);
wrap(Parser, 'tokenizer', 'tokens', true);
wrap(Parser.prototype, 'getToken', 'tokens', false);

const began = performance.now();
process.on('exit', () => {
  const total = performance.now() - began, parsing = Object.values(spent).reduce((sum, x) => sum + x.ms, 0);
  console.error(JSON.stringify({ total: Math.round(total), parsing: +parsing.toFixed(1), share: `${((parsing / total) * 100).toFixed(1)}%`, spent }));
  if (process.env.CORPUS) fs.writeFileSync(process.env.CORPUS, JSON.stringify(calls));
});
