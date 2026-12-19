// Optimal solver. Works as a module (import { solve }) and as a Web Worker.
//
// Stickers left blank (UNSET) are "don't care": the solver looks for the
// shortest sequence after which every colored sticker is on a face of its own
// color. This makes it possible to solve only part of the puzzle, for example
// only the edges.
//
// Two strategies, both optimal:
//  - Few blanks: fill the blanks in every way that keeps 7 stickers of each
//    color and run one bidirectional breadth-first search from all of those
//    fillings at once.
//  - Many blanks: plain breadth-first search where blanks stay blank. With
//    many blanks lots of positions look alike, so the search space is small.
import { TURNS, TURN_BY_ID, inverseId, UNSET } from './puzzle.js';

const MAX_DEPTH_ALL = 17;      // God's number with all six turns is 17
const MAX_DEPTH_SOME = 40;     // when some turns are disabled
const MAX_NODES = 3_000_000;   // safety net for impossible colorings
const MAX_FILLINGS = 2_000;    // above this, use the search with blanks
const BLANK = '.';
const LIMIT = Symbol('limit');

function apply(s, perm) {
  let o = '';
  for (let i = 0; i < 28; i++) o += s[perm[i]];
  return o;
}

const encode = (state) => state.map((c) => (c === UNSET ? BLANK : String(c))).join('');

// Every solved state that keeps the bottom center where it is
// (the bottom center never moves).
function goalStates(s) {
  const bottom = s[21];
  const others = ['0', '1', '2', '3'].filter((c) => c !== bottom);
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  return orders.map((o) => o.map((k) => others[k].repeat(7)).join('') + bottom.repeat(7));
}

// Solved ignoring blanks: each face's colored stickers share one color and
// no two faces use the same color.
export function isGoal(s) {
  let used = '';
  for (let f = 0; f < 28; f += 7) {
    let c = BLANK;
    for (let i = f; i < f + 7; i++) {
      const x = s[i];
      if (x === BLANK) continue;
      if (c === BLANK) c = x;
      else if (x !== c) return false;
    }
    if (c !== BLANK) {
      if (used.includes(c)) return false;
      used += c;
    }
  }
  return true;
}

// Number of ways to fill the blanks with 7 stickers of each color.
function countFillings(s) {
  const need = [0, 1, 2, 3].map((c) => 7 - [...s].filter((x) => x === String(c)).length);
  if (need.some((n) => n < 0)) return 0;
  let n = need.reduce((a, b) => a + b, 0), ways = 1;
  for (const k of need) { for (let i = 1; i <= k; i++) { ways = (ways * n) / i; n--; } }
  return Math.round(ways);
}

function fillings(s) {
  const need = [0, 1, 2, 3].map((c) => 7 - [...s].filter((x) => x === String(c)).length);
  const blanks = [...s].map((x, i) => (x === BLANK ? i : -1)).filter((i) => i >= 0);
  const out = [];
  const arr = [...s];
  (function rec(k) {
    if (k === blanks.length) { out.push(arr.join('')); return; }
    for (let c = 0; c < 4; c++) {
      if (!need[c]) continue;
      need[c]--; arr[blanks[k]] = String(c);
      rec(k + 1);
      need[c]++;
    }
    arr[blanks[k]] = BLANK;
  })(0);
  return out;
}

const trace = (map, s) => {
  const out = [];
  for (let e = map.get(s); e; e = map.get(s)) { out.push(e[1]); s = e[0]; }
  return out;
};

function bidirectional(starts, moves, maxDepth, onProgress) {
  const fwd = new Map(starts.map((s) => [s, null]));
  const bwd = new Map();
  for (const s of starts) for (const g of goalStates(s)) bwd.set(g, null);
  for (const s of starts) if (bwd.has(s)) return [];

  let frontF = [...fwd.keys()], frontB = [...bwd.keys()], depth = 0, lastReport = 0;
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
        if (other.has(t)) return [...trace(fwd, t).reverse(), ...trace(bwd, t)];
        next.push(t);
      }
    }
    if (forward) frontF = next; else frontB = next;
    depth++;
    const nodes = fwd.size + bwd.size;
    if (onProgress && nodes - lastReport > 100_000) { lastReport = nodes; onProgress(nodes); }
    if (nodes > MAX_NODES) return LIMIT;
  }
  return null;
}

function forwardWithBlanks(start, moves, maxDepth, onProgress) {
  if (isGoal(start)) return [];
  const seen = new Map([[start, null]]);
  let front = [start], depth = 0, lastReport = 0;
  while (front.length && depth < maxDepth) {
    const next = [];
    for (const s of front) {
      for (const m of moves) {
        const t = apply(s, m.perm);
        if (seen.has(t)) continue;
        seen.set(t, [s, m.id]);
        if (isGoal(t)) return trace(seen, t).reverse();
        next.push(t);
      }
    }
    front = next;
    depth++;
    if (onProgress && seen.size - lastReport > 100_000) { lastReport = seen.size; onProgress(seen.size); }
    if (seen.size > MAX_NODES) return LIMIT;
  }
  return null;
}

/**
 * @param {number[]} state  28 color indices, UNSET (-1) for blank stickers
 * @param {{turns?: string[], onProgress?: (n:number)=>void}} options
 * @returns {{status: 'solved' | 'impossible' | 'limit', moves: string[] | null}}
 *   'impossible': no sequence of turns solves the colored stickers
 *   'limit': the search grew too large before an answer was found
 */
export function solve(state, { turns = TURNS.map((t) => t.id), onProgress, maxFillings = MAX_FILLINGS } = {}) {
  const start = encode(state);
  const moves = turns.map((id) => TURN_BY_ID[id]);
  const maxDepth = turns.length === TURNS.length ? MAX_DEPTH_ALL : MAX_DEPTH_SOME;
  const n = countFillings(start);
  let result = null;
  if (n > 0) {
    result = n <= maxFillings
      ? bidirectional(fillings(start), moves, maxDepth, onProgress)
      : forwardWithBlanks(start, moves, maxDepth, onProgress);
  }
  if (result === LIMIT) return { status: 'limit', moves: null };
  if (!result) return { status: 'impossible', moves: null };
  return { status: 'solved', moves: result };
}

// Web Worker entry point.
if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = (e) => {
    const { state, turns } = e.data;
    const t0 = performance.now();
    const result = solve(state, { turns, onProgress: (nodes) => self.postMessage({ type: 'progress', nodes }) });
    self.postMessage({ type: 'done', ...result, ms: Math.round(performance.now() - t0) });
  };
}
