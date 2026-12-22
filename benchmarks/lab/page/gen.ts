// Writes the same page for each framework, renders it on the server, and emits out/page-<v>.{html,js}
import { bundle } from '../bundle.ts';
const D=import.meta.dir, O=D+'/../out', P='A well made object earns its place in a room slowly. It is used, moved, repaired and used again, and the marks it collects become part of how it looks. This guide covers what to check before you buy, how to care for natural materials, and when a repair is worth the cost. ';
const article='<header><h1>Goods for the home</h1><p>A short guide, and the full list of what is in stock.</p></header><article>'+Array.from({length:8},(_,i)=>`<h2>Part ${i+1}</h2><p>${P.repeat(2).trim()}</p>`).join('')+'</article>';
const card=(o:any)=>`<li class="card"><h3>${o.name}</h3><p class="note">${o.note}</p><p class="price">${o.price}</p><button class="add"${o.click}>${o.label}</button>${o.show}</li>`;
await Bun.write(D+'/app/src/pages/index.pulse',`<script>
  import { makeItems, match, toggle, total } from '../lib/items.js';
  const [items, setItems] = createSignal(makeItems());
  const [query, setQuery] = createSignal('');
  const visible = createMemo(() => match(items(), query()));
  const count = createMemo(() => total(items()));
</script>
<main>${article}<section><input class="q" placeholder="Filter" onInput={(e) => setQuery(e.target.value)} /><p class="count">{count()}</p><ul class="grid"><List each={visible()} as="item" key={item.id}>${card({name:'{item.name}',note:'{item.note}',price:'{item.price}',click:' onClick={() => setItems(toggle(items(), item.id))}',label:"{item.added ? 'Remove' : 'Add'}",show:'<Show when={item.added}><p class="in">In your cart</p></Show>'})}</List></ul></section></main>
`);
await Bun.write(D+'/gen/App.jsx',`import { createSignal, createMemo, For, Show } from 'solid-js'; import { makeItems, match, toggle, total } from '../app/src/lib/items.js';
export default function App() { const [items, setItems] = createSignal(makeItems()), [query, setQuery] = createSignal(''); const visible = createMemo(() => match(items(), query())), count = createMemo(() => total(items()));
return <main>${article}<section><input class="q" placeholder="Filter" onInput={(e) => setQuery(e.target.value)} /><p class="count">{count()}</p><ul class="grid"><For each={visible()}>{(item) => ${card({name:'{item.name}',note:'{item.note}',price:'{item.price}',click:' onClick={() => setItems(toggle(items(), item.id))}',label:"{item.added ? 'Remove' : 'Add'}",show:'<Show when={item.added}><p class="in">In your cart</p></Show>'})}}</For></ul></section></main>; }`);
await Bun.write(D+'/gen/App.svelte',`<script>
  import { makeItems, match, toggle, total } from '../app/src/lib/items.js';
  let items = $state.raw(makeItems()), query = $state(''); let visible = $derived(match(items, query)), count = $derived(total(items));
</script>
<main>${article}<section><input class="q" placeholder="Filter" oninput={(e) => (query = e.target.value)} /><p class="count">{count}</p><ul class="grid">{#each visible as item (item.id)}${card({name:'{item.name}',note:'{item.note}',price:'{item.price}',click:' onclick={() => (items = toggle(items, item.id))}',label:"{item.added ? 'Remove' : 'Add'}",show:'{#if item.added}<p class="in">In your cart</p>{/if}'})}{/each}</ul></section></main>`);
const w=(f:string,s:string)=>Bun.write(D+'/gen/'+f,s);
await w('solid-client.jsx',`import { hydrate } from 'solid-js/web'; import App from './App.jsx'; hydrate(() => <App />, document.getElementById('app')); performance.mark('ready');`);
await w('solid-server.jsx',`import { renderToString, generateHydrationScript } from 'solid-js/web'; import App from './App.jsx'; export const html = renderToString(() => <App />), head = generateHydrationScript();`);
await w('svelte-client.js',`import { hydrate, flushSync } from 'svelte'; import App from './App.svelte'; hydrate(App, { target: document.getElementById('app') }); flushSync(); performance.mark('ready');`);
await w('svelte-server.js',`import { render } from 'svelte/server'; import App from './App.svelte'; const r = render(App); export const html = r.body, head = r.head;`);
const { makeItems }=await import('./app/src/lib/items.js');
const css='body{font:16px/1.5 system-ui,sans-serif;margin:0 16px}.grid{list-style:none;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:12px}.card{border:1px solid #ccc;border-radius:8px;padding:12px}h3{margin:0;font-size:1rem}.note{color:#555;font-size:.875rem}button{padding:8px 12px}.q{padding:10px;width:100%;box-sizing:border-box}pulse-list,pulse-show{display:contents}';
await Bun.write(O+'/page.css',css);
const shell=(v:string,html:string,head='')=>Bun.write(`${O}/page-${v}.html`,`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Goods</title><link rel="stylesheet" href="/page.css"><link rel="modulepreload" href="/page-${v}.js">${head}</head><body><div id="app">${html}</div><script type="module" src="/page-${v}.js"></script></body></html>`);
// today: the real CLI
await Bun.write(D+'/app/package.json','{"name":"lab-page","private":true,"type":"module"}\n');
await Bun.$`mkdir -p ${D}/app/node_modules && ln -sfn ${D}/../../../packages/sokudo ${D}/app/node_modules/sokudo`.quiet();
const b=await Bun.$`cd ${D}/app && bun ${D}/../../../packages/sokudo/src/cli/index.ts build`.quiet().nothrow(); if(b.exitCode) throw Error(b.stdout.toString()+b.stderr);
const h=await Bun.file(D+'/app/dist/index.html').text(), src=[...h.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m=>m[1]);
await shell('cur',h.slice(h.indexOf('<div id="app">')+14,h.lastIndexOf('</div><script')));
if(src.length!==1) console.log('scripts',src);
await Bun.write(O+'/page-cur.js',await Bun.file(D+'/app/dist'+src[0]).text()+"\nperformance.mark('ready');");
for(const [v,x] of [['solid','jsx'],['svelte','js']]){ await Bun.write(`${O}/page-${v}.js`,await bundle(`${D}/gen/${v}-client.${x}`,{format:'esm',hydratable:true})); await Bun.write(`${O}/ssr-${v}.mjs`,await bundle(`${D}/gen/${v}-server.${x}`,{ssr:true,target:'bun',format:'esm',hydratable:true})); const m=await import(`${O}/ssr-${v}.mjs`); await shell(v,m.html,m.head); }
await Bun.write(O+'/page-proto.js',await bundle(D+'/proto.js',{format:'esm'}));
await shell('proto',`<main>${article}<section><input class="q" placeholder="Filter"><p class="count">0</p><ul class="grid">${makeItems().map((i:any)=>card({...i,click:'',label:'Add',show:''})).join('')}</ul></section></main>`);
for(const v of ['cur','proto','solid','svelte']){const g=async(f:string)=>Bun.gzipSync(new Uint8Array(await Bun.file(`${O}/page-${v}.${f}`).arrayBuffer())).length;console.log(v.padEnd(7),'html gzip',await g('html'),' js gzip',await g('js'))}
// Two page-level ideas, applied to today's output and to the prototype.
const cv='.card{content-visibility:auto;contain-intrinsic-size:auto 220px}';
for(const v of ['cur','proto']){ const h=await Bun.file(`${O}/page-${v}.html`).text(), link='<link rel="stylesheet" href="/page.css">';
  await Bun.write(`${O}/page-${v}-inline.html`,h.replace(link,`<style>${css}</style>`)); await Bun.write(`${O}/page-${v}-cv.html`,h.replace(link,link+`<style>${cv}</style>`)); }
