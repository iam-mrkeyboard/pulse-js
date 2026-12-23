/** What the server writes on the page for hydration, besides the comments of ranges.ts. */

/** The key of a List row that is one element. */
export const P_KEY = 'data-p-key';
/** On the `host` of a Show: the server rendered its children, not the fallback. */
export const P_SHOW = 'data-p-show';

export function markKey(el: Element, key: string | number) {
  el.setAttribute(P_KEY, String(key));
}
