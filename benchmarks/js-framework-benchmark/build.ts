/**
 * Puts the Sokudo entry into a checkout of krausest/js-framework-benchmark, compiled from
 * src/App.pulse by the compiler and runtime of this repository.
 *
 *   bun build.ts <checkout> [--name sokudo] [--by-hand] [--source <packages/sokudo/src of another version>]
 *
 * --by-hand builds src/by-hand.js instead. --source works for v0.19 and later.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({ args: Bun.argv.slice(2), allowPositionals: true, options: { name: { type: 'string', default: 'sokudo' }, 'by-hand': { type: 'boolean' }, source: { type: 'string' } } });
if (!positionals[0]) throw new Error('Usage: bun build.ts <js-framework-benchmark checkout> [--name …] [--by-hand] [--source …]');
const source = path.resolve(values.source ?? path.join(import.meta.dir, '../../packages/sokudo/src'));
const name = values.name!, out = path.resolve(positionals[0], 'frameworks/keyed', name);

const { ComponentCompiler } = await import(path.join(source, 'server/component-compiler'));
const { TemplateTransformer } = await import(path.join(source, 'server/template-transformer'));
const { sokudoPlugin } = await import(path.join(source, 'server/sokudo-plugin'));
const { createDefaultConfig } = await import(path.join(source, 'bundler/types'));
const { VERSION } = await import(path.join(source, 'version'));

const result = await Bun.build({
  entrypoints: [path.join(import.meta.dir, 'src', values['by-hand'] ? 'by-hand.js' : 'main.js')],
  target: 'browser',
  format: 'iife',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [sokudoPlugin(new ComponentCompiler(createDefaultConfig({}), new TemplateTransformer({ extractStyles: true })))],
});
const js = await result.outputs[0].text();

const files = {
  'dist/main.js': js,
  'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8"/>
    <title>Sokudo-keyed</title>
    <link href="/css/currentStyle.css" rel="stylesheet"/>
</head>
<body>
<div id="main"></div>
<script src="dist/main.js"></script>
</body>
</html>
`,
  'package.json': JSON.stringify({
    name: `js-framework-benchmark-${name}`,
    version: '1.0.0',
    type: 'module',
    'js-framework-benchmark': { frameworkVersion: VERSION, frameworkHomeURL: 'https://github.com/iam-mrkeyboard/pulse-js', language: 'JavaScript' },
    scripts: { 'build-prod': 'exit 0' },
  }, null, 2),
  // The harness reads the version from here.
  'package-lock.json': JSON.stringify({ name: `js-framework-benchmark-${name}`, version: '1.0.0', lockfileVersion: 3, packages: {} }, null, 2),
};
for (const [file, content] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
  fs.writeFileSync(path.join(out, file), content);
}
console.log(`${out}: ${name} ${VERSION}, ${js.length} B, ${Bun.gzipSync(js, { level: 9 }).length} B gzip`);
