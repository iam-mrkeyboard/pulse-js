export { on } from '../src/dom2.js';
export const tpl = (h) => { const t = document.createElement('template'); t.innerHTML = h; return t.content.firstChild; };
export const ROW = tpl('<div class="row"><span class="c1"> </span><span class="c2"> </span></div>');
export const MORE = tpl('<div class="more"><em> </em></div>'), TAG = tpl('<u> </u>'), BADGE = tpl('<b class="badge"><i> </i><button> </button></b>');
