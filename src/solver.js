// Optimal solver: bidirectional breadth-first search.
// Works as a module (import { solve }) and as a Web Worker.
import { TURNS, TURN_BY_ID, inverseId } from './puzzle.js';

const MAX_DEPTH_ALL = 17;      // God's number with all six turns is 17
const MAX_DEPTH_SOME = 40;     // when some turns are disabled
const MAX_NODES = 3_000_000;   // safety net for impossible colorings

function apply(s, perm) {
  let o = '';
  for (let i = 0; i < 28; i++) o += s[perm[i]];
  return o;
}

// Every solved state that keeps the bottom center where it is
// (the bottom center never moves).
function goalStates(s) {
  const bottom = s[21];
  const others = [...new Set(s)].filter((c) => c !== bottom);
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  return orders.map((o) => o.map((k) => others[k].repeat(7)).join('') + bottom.repeat(7));
}

/**
 * @param {number[]} state  28 color indices
 * @param {{turns?: string[], onProgress?: (n:number)=>void}} options
 * @returns {string[] | null} list of turn ids, or null when unsolvable
 */
export function solve(state, { turns = TURNS.map((t) => t.id), onProgress } = {}) {
  const start = state.join('');
  const moves = turns.map((id) => TURN_BY_ID[id]);
  const fwd = new Map([[start, null]]);
  const bwd = new Map();
  for (const g of goalStates(start)) bwd.set(g, null);
  if (bwd.has(start)) return [];

  const trace = (map, s) => {
    const out = [];
    for (let e = map.get(s); e; e = map.get(s)) { out.push(e[1]); s = e[0]; }
    return out;
  };

  const maxDepth = turns.length === TURNS.length ? MAX_DEPTH_ALL : MAX_DEPTH_SOME;
  let frontF = [start], frontB = [...bwd.keys()], depth = 0, lastReport = 0;
  while (frontF.length && frontB.length && depth < maxDepth) {
    const forward = frontF.length <= frontB.length;
    const [mine, other, front] = forward ? [fwd, bwd, frontF] : [bwd, fwd, frontB];
    const next = [];
    for (const s of front) {
      for (const m of moves) {
        // Searching backwards we undo turns, i.e. apply the inverse turn.
        const t = apply(s, forward ? m.perm : TURN_BY_ID[inverseId(m.id)].perm);
        if (mine.has(t)) continue;
        mine.set(t, [s, m.id]);
        if (other.has(t)) {
          return [...trace(fwd, t).reverse(), ...trace(bwd, t)];
        }
        next.push(t);
      }
    }
    if (forward) frontF = next; else frontB = next;
    depth++;
    const nodes = fwd.size + bwd.size;
    if (onProgress && nodes - lastReport > 100_000) { lastReport = nodes; onProgress(nodes); }
    if (nodes > MAX_NODES) return null;
  }
  return null;
}

// Web Worker entry point.
if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = (e) => {
    const { state, turns } = e.data;
    const t0 = performance.now();
    const solution = solve(state, { turns, onProgress: (nodes) => self.postMessage({ type: 'progress', nodes }) });
    self.postMessage({ type: 'done', solution, ms: Math.round(performance.now() - t0) });
  };
}
