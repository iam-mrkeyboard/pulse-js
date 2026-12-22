import { createSignal, createMemo, createEffect } from './core2.js'; import { on } from './dom2.js';
const root = document.querySelector('.counter');
const [count, setCount] = createSignal(0), doubled = createMemo(() => count() * 2);
const p = root.children, last = (e) => e.lastChild.nodeType === 3 ? e.lastChild : e.lastChild.previousSibling;
const a = last(p[0]), b = last(p[1]);
createEffect(() => { a.data = count(); }); createEffect(() => { b.data = doubled(); });
on(p[2], 'click', () => setCount(count() - 1)); on(p[3], 'click', () => setCount(count() + 1));
