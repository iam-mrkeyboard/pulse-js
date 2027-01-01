/** Components that are functions, with the names of two that Sokudo has. */
export const List = ({ rows }: { rows: number }) => Object.assign(document.createElement('p'), { title: String(rows) });
export const Show = ({ rows }: { rows: number }) => List({ rows });
