import C from './cursig.compiled.js'; import { createSignal, batch } from 'sokudo/runtime'; import { start } from './bench.js';
document.body.append(C()); start({ ...window.app, batch, sig: createSignal, });
