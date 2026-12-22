// Delegated events as a feature module: handlers live on the node, bubbling and stopPropagation work.
const seen = {};
const handle = (e) => { for (let n = e.target; n && !e.cancelBubble; n = n.parentNode) { const f = n['$' + e.type]; if (f) f.call(n, e); } };
export const on = (node, type, fn) => { node['$' + type] = fn; if (!seen[type]) { seen[type] = 1; document.addEventListener(type, handle); } };
