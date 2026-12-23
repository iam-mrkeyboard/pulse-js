import { buildRow, createEffect, createRow, createScope, disposeRow, onCleanup, updateRow, type Row } from '../core.js';
import { moveRange, rangeEnd } from '../ranges.js';
import { P_KEY, markKey } from '../ssr-markers.js';

export type ListProps = {
  /** The items: an array, or anything else that can be iterated. */
  each: () => Iterable<any> | null | undefined;
  /**
   * Identifies an item, so its row keeps its state when the item is replaced by a newer version.
   * Without it, a row follows the item itself, and one replaced in the same place updates its row.
   */
  key?: (item: any, index: number) => any;
  /**
   * The row's node, or the first one of a range, with the last in `row.end`. When the item
   * of a row changes, it is called again for a new node.
   */
  children: (item: any, index: number, server?: Node, row?: Row) => Node;
  /**
   * Hydration: bind a row the server rendered. `true` is for compiled components: `children`
   * gets the server's node, and sets `row.fn` to write a changed item to the row it has.
   */
  adopt?: true | ((node: Node, item: any, index: number) => void);
  /** Rows the server rendered, when they are not in `host` or between `start` and `end`. */
  initialNodes?: Node[];
  /** Keep the rows inside this element. */
  host?: Element;
  /** Instead of a host: two comments in the page, with the rows between them. */
  start?: Node;
  end?: Node;
  /** The row shows its index, so it is written again when that changes. */
  index?: boolean;
};

/** Only these survive as an attribute. An object would become "[object Object]" for every row. */
const isPlainKey = (key: any) => typeof key === 'string' || typeof key === 'number';

export function List(props: ListProps) {
  const { host, start, key: keyOf, children, adopt } = props;
  const compiled = adopt === true;
  /** Rows go before this node. In a host they simply go last. */
  const end: Node | null = props.end || (host ? null : document.createComment('List'));
  let result = (host || end!.parentNode) as Node;
  if (!result) {
    result = document.createDocumentFragment();
    (result as DocumentFragment).append(...(props.initialNodes || []), end!);
  }

  let rows: Row[] = [];
  let hydrating = true;

  // Rows stay when the effect below reruns, and stop when the List itself is disposed.
  createScope()(() => onCleanup(() => rows.forEach(disposeRow)));

  createEffect(() => {
    const parent = (host || end!.parentNode) as Element | null;
    if (!parent) return;

    let items: any[] = [];
    try {
      let each: any = props.each();
      if (typeof each === 'function') each = each(); // each={getItems}
      if (Array.isArray(each)) items = each;
      else if (each != null) {
        if (each[Symbol.iterator]) items = Array.from(each);
        else if (process.env.NODE_ENV !== 'production') console.warn('[Sokudo] <List each> needs an array or another iterable, and got:', each);
      }
    } catch (error) {
      console.error('Sokudo List each error:', error);
    }
    const keys = keyOf ? items.map((item, i) => keyOf(item, i)) : items;
    if (process.env.NODE_ENV !== 'production' && keyOf && new Set(keys).size < keys.length) {
      console.warn(`[Sokudo List] Duplicate key ${JSON.stringify(keys.find((k, i) => keys.indexOf(k) < i))}. Keys must be unique, or rows can lose their state.`);
    }

    const mount = (i: number, server?: Node): Row => {
      const item = items[i];
      const row = createRow(item, i, keys[i]);
      buildRow(row, () => {
        try {
          if (server && !compiled) (adopt as Function)?.(server, item, i);
          row.node = server && !compiled ? server : children(item, i, server, row);
        } catch (error) {
          row.fn = row.end = null;
          console.error(`Sokudo List ${server ? 'adopt' : 'render'} error:`, error);
          // Compiled code stops at the first missing node, so that row is built again below.
          row.node = server && !compiled ? server : document.createComment('list-error');
          if (server && compiled) row.index = -1;
        }
      });
      if (keyOf && isPlainKey(row.key) && (globalThis as any).__SOKUDO_SSR__ && row.node.nodeType === 1) markKey(row.node as Element, row.key);
      return row;
    };

    if (hydrating) {
      hydrating = false;
      let nodes: Node[] = props.initialNodes || [];
      if (!nodes.length && host) nodes = Array.from(host.children).filter((n) => n.tagName !== 'TEMPLATE');
      else if (start) for (let n = start.nextSibling; n && n !== end; n = rangeEnd(n).nextSibling) nodes.push(n);
      if (nodes.length) rows = hydrate(nodes, parent, items.length, keyOf && keys, mount);
    }

    const next: Row[] = new Array(items.length);
    /** Reuse a row for item `i`. */
    const keep = (row: Row, i: number) => {
      const item = items[i];
      if (row.item === item) {
        if (row.index !== i) {
          if (props.index) updateRow(row, item, i);
          else row.index = i;
        }
      } else if (compiled) updateRow(row, item, i);
      else {
        // Code that is not compiled does not say what depends on the item.
        const old = row;
        row = mount(i);
        parent.replaceChild(row.node, old.node);
        disposeRow(old);
      }
      row.key = keys[i];
      next[i] = row;
    };
    const drop = (row: Row) => {
      disposeRow(row);
      remove(row);
    };
    /** Add rows for items `from` to `to` before `ref`. */
    const fill = (from: number, to: number, ref: Node | null) => {
      if (from > to) return;
      const added = from < to ? document.createDocumentFragment() : null;
      for (let i = from; i <= to; i++) {
        next[i] = mount(i);
        if (added) put(next[i], added, null);
        else put(next[i], parent, ref);
      }
      if (added) parent.insertBefore(added, ref);
    };
    const clear = () => {
      rows.forEach(disposeRow);
      // Much faster than one by one, when the rows are all there is.
      const others = [start, end].filter(Boolean) as Node[];
      if (start ? !start.previousSibling && !end!.nextSibling : rows.length && parent.childNodes.length === rows.length + others.length) parent.replaceChildren(...others);
      else rows.forEach(remove);
    };

    // Most updates leave the start and the end of the list as they are, or exchange two rows.
    let first = 0, lastOld = rows.length - 1, last = items.length - 1;
    /** What follows the rows that are left. */
    let after = end;
    while (first <= lastOld && first <= last) {
      const head = rows[first], tail = rows[lastOld];
      if (head.key === keys[first]) keep(head, first++);
      else if (tail.key === keys[last]) {
        keep(tail, last);
        after = next[last--].node;
        lastOld--;
      } else if (head.key === keys[last] && tail.key === keys[first]) {
        keep(head, last);
        keep(tail, first);
        put(next[first], parent, next[last].node);
        // Neighbours are in order now.
        if (first + 1 < lastOld) put(next[last], parent, after);
        after = next[last--].node;
        first++;
        lastOld--;
      } else break;
    }

    if (first > lastOld) fill(first, last, after);
    else if (first > last) {
      if (items.length) for (; first <= lastOld; first++) drop(rows[first]);
      else clear();
    } else {
      /** Where each key goes first, and for each place, the next one with the same key. */
      const place = new Map<any, number>(), again = new Int32Array(last + 1);
      for (let i = last; i >= first; i--) {
        again[i] = place.get(keys[i]) ?? -1;
        place.set(keys[i], i);
      }
      /** For each new place, the old one plus 1, or 0 for a new row. */
      const from = new Int32Array(last - first + 1);
      const gone: Row[] = [];
      for (let i = first; i <= lastOld; i++) {
        const { key } = rows[i], to = place.get(key) ?? -1;
        if (to >= 0) {
          from[to - first] = i + 1;
          place.set(key, again[to]);
        } else gone.push(rows[i]);
      }
      // Without a key, a new item in the place of one that left is taken as its next version.
      if (!keyOf) for (let i = gone.length - 1; i >= 0; i--) {
        const at = gone[i].index;
        if (at <= last && !from[at - first]) {
          from[at - first] = at + 1;
          gone.splice(i, 1);
        }
      }
      let highest = 0, moved = false;
      for (const old of from) {
        if (old && old < highest) moved = true;
        else if (old) highest = old;
      }
      if (gone.length === rows.length) {
        clear();
        fill(first, last, after);
      } else {
        gone.forEach(drop);
        const still = moved ? longestIncreasing(from) : null;
        let s = still ? still.length - 1 : 0, ref: Node | null = after;
        for (let i = last; i >= first; i--) {
          const old = from[i - first];
          if (!old) fill(i, i, ref);
          else {
            keep(rows[old - 1], i);
            if (still) {
              if (still[s] === i - first) s--;
              else put(next[i], parent, ref);
            }
          }
          ref = next[i].node;
        }
      }
    }
    rows = next;
  });

  return result as DocumentFragment;
}

const put = ({ node, end }: Row, parent: Node, ref: Node | null) => {
  if (end) moveRange(node, end, parent, ref);
  else parent.insertBefore(node, ref);
};

const remove = ({ node, end }: Row) => {
  if (end) moveRange(node, end);
  else node.parentNode?.removeChild(node);
};

/**
 * Take over the server's rows: by key when both have one, otherwise by position. Returns
 * them in the server's order, for the update that follows. The rest are removed.
 */
function hydrate(nodes: Node[], parent: Node, count: number, keys: any[] | undefined, mount: (i: number, server: Node) => Row): Row[] {
  const byKey = new Map<string, Node>();
  const keyOn = (node: Node | undefined) => (node && node.nodeType === 1 ? (node as Element).getAttribute(P_KEY) : null);
  for (const node of nodes) {
    const key = keyOn(node);
    if (key !== null) byKey.set(key, node);
  }
  const taken = new Map<Node, Row>();
  for (let i = 0; i < count; i++) {
    // Never take a row with another key by position: a later item may need it.
    const node = (keys && isPlainKey(keys[i]) && byKey.get(String(keys[i]))) || (keys && keyOn(nodes[i]) !== null ? undefined : nodes[i]);
    if (!node || taken.has(node)) continue;
    const row = mount(i, node);
    if (row.index < 0) disposeRow(row);
    else taken.set(node, row);
  }
  const rows: Row[] = [];
  let differs = nodes.length !== count;
  for (const node of nodes) {
    const row = taken.get(node);
    if (row) {
      differs ||= row.index !== rows.length;
      rows.push(row);
    } else {
      differs = true;
      if (node.parentNode === parent) moveRange(node, rangeEnd(node));
    }
  }
  if (process.env.NODE_ENV !== 'production' && differs) {
    console.warn('[Sokudo List] Server and client rows differ during hydration. Reconciling the list.');
  }
  return rows;
}

/** Indexes of the longest increasing run of values, skipping zeros: the rows that can stay where they are. */
function longestIncreasing(values: Int32Array): number[] {
  const previous = new Int32Array(values.length), result: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (!values[i]) continue;
    let low = 0, high = result.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (values[result[mid]] < values[i]) low = mid + 1;
      else high = mid;
    }
    previous[i] = low ? result[low - 1] : -1;
    result[low] = i;
  }
  for (let i = result.length - 1, at = result[i]; i >= 0; i--, at = previous[at]) result[i] = at;
  return result;
}
