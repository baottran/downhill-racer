// Who stands where, in metres along the road and out from its centre (negative: left).
/** Marin dairy herds on the grass above the road: place, head count. */
export const HERDS: readonly (readonly [number, number])[] = [[1235, 6], [1480, 5], [1790, 7], [2035, 6], [2655, 6], [3215, 5]];
/** turn: which way they look, 0 up the road. still: stopped to look at something. */
export interface Party { s: number; d: number; count: number; look: number; still?: boolean; turn?: number }
/** On the pass. With a turn: watching the fight. Without: waving at whoever comes down. */
export const WATCHERS: readonly Party[] = [{ s: 2098, d: -6.6, count: 3, look: 0, turn: 2.6 }, { s: 2210, d: -6.8, count: 5, look: 1, turn: 2.7 }, { s: 2330, d: -6.7, count: 4, look: 3, turn: 2.7 }, { s: 5200, d: 6.9, count: 4, look: 2 }, { s: 5290, d: -7, count: 5, look: 0 }, { s: 5362, d: 7, count: 4, look: 4 }];
export const PARTIES: readonly Party[] = [{ s: 185, d: 7.3, count: 2, look: 0 }, { s: 396, d: -13.5, count: 2, look: 1, still: true, turn: 2.3 }, { s: 566, d: -7.4, count: 3, look: 2 }, { s: 960, d: 7.3, count: 2, look: 1 }];
/** Ferns are trodden down where people walk. */
export const trodden = (s: number, d: number): boolean => PARTIES.some((p) => Math.abs(d - p.d) < (p.still ? 2 : 0.95) && s > p.s - (p.still ? 5 : 34) && s < p.s + 12);
