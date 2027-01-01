/**
 * Puts the Sokudo entry into a checkout of krausest/js-framework-benchmark, compiled from
 * src/App.soku by the compiler and runtime of this repository.
 *
 *   bun build.ts <checkout> [--name sokudo] [--app App.soku] [--source <packages/sokudo/src of another version>]
 *
 * --app WithSignals.pulse is the same app with signals, and by-hand.js has no component. --source works for
 * v0.19 and later. Before v0.21 it needs --app WithSignals.pulse.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({ args: Bun.argv.slice(2), allowPositionals: true, options: { name: { type: 'string', default: 'sokudo' }, app: { type: 'string', default: 'App.soku' }, source: { type: 'string' } } });
if (!positionals[0]) throw new Error('Usage: bun build.ts <js-framework-benchmark checkout> [--name …] [--app …] [--source …]');
const source = path.resolve(values.source ?? path.join(import.meta.dir, '../../packages/sokudo/src'));
const name = values.name!, out = path.resolve(positionals[0], 'frameworks/keyed', name);

const { ComponentCompiler } = await import(path.join(source, 'server/component-compiler'));
const { TemplateTransformer } = await import(path.join(source, 'server/template-transformer'));
const { sokudoPlugin } = await import(path.join(source, 'server/sokudo-plugin'));
const { createDefaultConfig } = await import(path.join(source, 'bundler/types'));
const { VERSION } = await import(path.join(source, 'version'));

const main = path.join(import.meta.dir, 'src/main.js');
const result = await Bun.build({
  entrypoints: [main],
  files: { [main]: values.app!.endsWith('.js') ? `import './${values.app}';` : `import App from './${values.app}';\ndocument.getElementById('main').appendChild(App({}));` },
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
