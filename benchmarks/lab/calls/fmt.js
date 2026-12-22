// A deliberately slow pure function (a few microseconds per call), standing in for markdown, dates or currency formatting.
window.calls = 0;
window.fmt = (s) => { window.calls++; let h = 7; for (let k = 0; k < 40; k++) for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i) + k) | 0; return s.slice(0, 6) + (h >>> 0).toString(36); };
