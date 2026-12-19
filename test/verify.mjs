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
  const { status, moves: sol } = solve(s);
  assert.equal(status, 'solved');
  assert.ok(P.isSolved(play(s, sol)), 'solution solves');
}
// The scramble from the original version.
const names = { red: 0, yellow: 1, green: 2, blue: 3 };
const original = ['red','yellow','blue','blue','red','green','green','yellow','green','blue','blue','yellow','blue','yellow',
  'green','green','yellow','yellow','blue','red','green','blue','red','red','yellow','green','red','red'].map((c) => names[c]);
const sol = solve(original).moves;
assert.ok(P.isSolved(play(original, sol)));
console.log('original scramble:', sol.join(' '));

// 4. Without top turns (as in the first solver) it still works.
const s2 = play(P.solvedState(), ['R', 'Y', "R'", 'Y', 'R']);
const sol2 = solve(s2, { turns: ['R', "R'", 'Y', "Y'"] }).moves;
assert.ok(P.isSolved(play(s2, sol2)) && sol2.every((m) => !m.startsWith('U')));

// 5. An impossible coloring (two stickers swapped) is reported as unsolvable.
const bad = P.solvedState(); [bad[2], bad[9]] = [bad[9], bad[2]];
const t0 = Date.now();
assert.equal(solve(bad).status, 'impossible');
console.log('impossible state rejected in', Date.now() - t0, 'ms');

// 6. Blank stickers are ignored: solving only part of the puzzle.
const keepOnly = (locals) => P.solvedState().map((c, i) => (locals.includes(i % 7) ? c : P.UNSET));
for (const [name, locals] of [['edges', [2, 4, 6]], ['corners', [1, 3, 5]], ['edges+centers', [0, 2, 4, 6]]]) {
  for (let k = 0; k < 5; k++) {
    const scramble = Array.from({ length: 40 }, () => P.TURNS[Math.floor(rnd() * 6)].id);
    const s = play(keepOnly(locals), scramble);
    const { status, moves } = solve(s);
    assert.equal(status, 'solved', name);
    assert.ok(P.isSolved(play(s, moves)), name);
    // the blank stickers really are "don't care": the full puzzle may not be solved
  }
}
// Few blanks (filled in every possible way) give the same length as the full puzzle.
{
  const scramble = Array.from({ length: 40 }, () => P.TURNS[Math.floor(rnd() * 6)].id);
  const full = play(P.solvedState(), scramble);
  const holes = [...full]; holes[3] = holes[12] = holes[25] = P.UNSET;
  const a = solve(full).moves, b = solve(holes).moves;
  assert.ok(P.isSolved(play(holes, b)) && b.length <= a.length);
}
// Partial states are validated without requiring every sticker.
assert.deepEqual(P.validate(keepOnly([2, 4, 6])), []);
assert.equal(P.validate(Array(28).fill(P.UNSET)).length, 1);
console.log('all checks passed');
