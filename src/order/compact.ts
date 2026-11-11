// A custom order, saved small: only the videos that are out of their default place, each with the
// video it sits above. An order the user never touched is empty; 40 moved videos are 40 pairs,
// however long the list. Pure.

import { isDivider } from './order';

/** [the moved id, the id right below it in the custom order (null: last)] in custom-order sequence */
export type OrderMoves = Array<[string, string | null]>;

/** Indexes (into `seq`) of a longest increasing run of `seq`'s values. */
function longestIncreasing(seq: number[]): Set<number> {
  const tails: number[] = [];
  const prev = new Array<number>(seq.length).fill(-1);
  for (let i = 0; i < seq.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[tails[mid]!]! < seq[i]!) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1]!;
    tails[lo] = i;
  }
  const keep = new Set<number>();
  for (let i = tails.length > 0 ? tails[tails.length - 1]! : -1; i !== -1; i = prev[i]!) keep.add(i);
  return keep;
}

/** The moves that turn `defaults` into `order` (dividers are left out: they sync on their own). */
export function encodeOrder(order: string[], defaults: string[]): OrderMoves {
  const items = order.filter((id) => !isDivider(id));
  const rank = new Map(defaults.map((id, i) => [id, i]));
  const known = items.filter((id) => rank.has(id));
  const keep = longestIncreasing(known.map((id) => rank.get(id)!));
  const stays = new Set(known.filter((_, i) => keep.has(i)));
  const moves: OrderMoves = [];
  items.forEach((id, i) => {
    if (!stays.has(id) && rank.has(id)) moves.push([id, items[i + 1] ?? null]);
  });
  return moves;
}

/** `defaults` with the moves applied; moves for videos that aren't here are skipped. */
export function decodeOrder(moves: OrderMoves, defaults: string[]): string[] {
  const present = new Set(defaults);
  const movers = moves.filter(([id]) => present.has(id));
  const moving = new Set(movers.map(([id]) => id));
  const out = defaults.filter((id) => !moving.has(id));
  // last first: each one's neighbor below is already in place
  for (let i = movers.length - 1; i >= 0; i--) {
    const [id, below] = movers[i]!;
    const at = below === null ? -1 : out.indexOf(below);
    if (below === null) out.push(id);
    else if (at === -1) out.splice(Math.min(defaults.indexOf(id), out.length), 0, id);
    else out.splice(at, 0, id);
  }
  return out;
}
