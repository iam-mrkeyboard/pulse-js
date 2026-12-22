const A = ['Oak', 'Linen', 'Copper', 'Slate', 'Amber', 'Cedar', 'Wool', 'Marble'], N = ['chair', 'lamp', 'table', 'rug', 'shelf', 'mirror', 'bowl', 'clock', 'stool'];
export const makeItems = () => Array.from({ length: 300 }, (_, i) => ({ id: i + 1, name: A[i % 8] + ' ' + N[(i * 5) % 9] + ' ' + (i + 1), price: 10 + ((i * 37) % 190), note: 'Made by hand in small batches and shipped in recycled packaging. Lot ' + (i * 7919 % 1000) + '.', added: false }));
export const match = (items, q) => (q ? items.filter((x) => x.name.toLowerCase().includes(q.toLowerCase())) : items);
export const toggle = (items, id) => items.map((x) => (x.id === id ? { ...x, added: !x.added } : x));
export const total = (items) => items.filter((x) => x.added).length;
