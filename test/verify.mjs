// Run with: node test/verify.mjs
import assert from 'node:assert/strict';
import * as P from '../src/puzzle.js';
import { solve } from '../src/solver.js';

// 1. The 3D geometry used for drawing and animating agrees with the move tables.
assert.deepEqual(P.verifyGeometry(), []);

// 2. Every move has order 3 and is a permutation.
for (const m of Object.values(P.MOVES)) {
  assert.equal(new Set(m.perm).size, 28);
  assert.deepEqual(P.power(m.perm, 3), [...Array(28).keys()]);
}

// 3. The solver returns working solutions.
const play = (s, ids) => ids.reduce((st, id) => P.permute(st, P.TURN_BY_ID[id].perm), s);
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let k = 0; k < 20; k++) {
  const scramble = Array.from({ length: 40 }, () => P.TURNS[Math.floor(rnd() * 6)].id);
  const s = play(P.solvedState(), scramble);
  const sol = solve(s);
  assert.ok(sol, 'solution found');
  assert.ok(P.isSolved(play(s, sol)), 'solution solves');
}
// The scramble from the original version.
const names = { red: 0, yellow: 1, green: 2, blue: 3 };
const original = ['red','yellow','blue','blue','red','green','green','yellow','green','blue','blue','yellow','blue','yellow',
  'green','green','yellow','yellow','blue','red','green','blue','red','red','yellow','green','red','red'].map((c) => names[c]);
const sol = solve(original);
assert.ok(P.isSolved(play(original, sol)));
console.log('original scramble:', sol.join(' '));

// 4. Without top turns (as in the first solver) it still works.
const s2 = play(P.solvedState(), ['R', 'Y', "R'", 'Y', 'R']);
const sol2 = solve(s2, { turns: ['R', "R'", 'Y', "Y'"] });
assert.ok(P.isSolved(play(s2, sol2)) && sol2.every((m) => !m.startsWith('U')));

// 5. An impossible coloring (two stickers swapped) is reported as unsolvable.
const bad = P.solvedState(); [bad[2], bad[9]] = [bad[9], bad[2]];
const t0 = Date.now();
assert.equal(solve(bad), null);
console.log('impossible state rejected in', Date.now() - t0, 'ms');
console.log('all checks passed');
