// Pyraminx Edge model: state, moves and geometry.
//
// The state is an array of 28 sticker values, 7 per face:
//   0..6   face 0  front
//   7..13  face 1  right
//   14..20 face 2  left / back
//   21..27 face 3  bottom
//
// Inside one face, the local sticker index means:
//   0 center, 1 bottom-right corner, 2 bottom edge, 3 bottom-left corner,
//   4 left edge, 5 top corner, 6 right edge
// (for the bottom face, "top/bottom-right/bottom-left" refer to the corners
// listed in FACE_CORNERS below).

// ---------------------------------------------------------------------------
// Move permutations. These are the original transitions from the first
// version of the simulator and are the source of truth for the puzzle.
// Applying a move:  next[i] = previous[perm[i]]
// ---------------------------------------------------------------------------
export const right_up = [0, 22, 2, 3, 4, 26, 27, // 5, 6, 1 move to face 3
                  7, 12, 13, 8, 9, 10, 11,
                  14, 15, 16,  5, 6, 1, 20, // 17, 18, 19 move to face 4
                  21, 19 , 23, 24, 25, 17, 18]; // 22, 26, 27, move to face 1
export const top_turn_right = [7, 1, 2, 3, 11, 12, 13,
                 14, 8, 9, 10, 18, 19, 20,
                 0, 15, 16, 17, 4, 5, 6,
                 21, 22, 23, 24, 25, 26, 27];
export const turn_right = [7, 8, 9, 10, 11, 12, 13,
                    14, 15, 16, 17, 18, 19, 20,
                    0, 1, 2, 3, 4, 5, 6,
                    21, 24, 25, 26, 27, 22, 23];

export const STICKERS = 28;

export function permute(state, perm) {
  const out = new Array(STICKERS);
  for (let i = 0; i < STICKERS; i++) out[i] = state[perm[i]];
  return out;
}

// perm applied `times` times (every move has order 3, so twice = inverse).
export function power(perm, times) {
  let p = [...Array(STICKERS).keys()];
  for (let k = 0; k < times; k++) p = permute(p, perm);
  return p;
}

// ---------------------------------------------------------------------------
// Geometry. Vertices of the tetrahedron.
// ---------------------------------------------------------------------------
export const V = { TOP: 0, FR: 1, FL: 2, BACK: 3 };

// Corners of each face as [top, bottom-right, bottom-left] (local 5, 1, 3).
export const FACE_CORNERS = [
  [V.TOP, V.FR, V.FL],   // face 0 front
  [V.TOP, V.BACK, V.FR], // face 1 right
  [V.TOP, V.FL, V.BACK], // face 2 left / back
  [V.FR, V.BACK, V.FL],  // face 3 bottom
];

// Depth of every cut, as a fraction of the height of a face.
export const CUT = 1 / 6;

// Each move: its permutation, the vertex permutation of the rigid rotation it
// performs (vertex a goes to vertexMap[a]) and which pieces turn.
// `moving(bary)` gets the barycentric coordinates (per vertex) of a point
// inside the puzzle and says whether it belongs to the turning part.
export const MOVES = {
  R: {
    name: 'Right up', perm: right_up,
    vertexMap: { [V.FR]: V.TOP, [V.TOP]: V.BACK, [V.BACK]: V.FR, [V.FL]: V.FL },
    moving: (b) => b[V.FL] < CUT, // slab touching the right face
  },
  U: {
    name: 'Top turn right', perm: top_turn_right,
    vertexMap: { [V.FR]: V.FL, [V.FL]: V.BACK, [V.BACK]: V.FR, [V.TOP]: V.TOP },
    moving: (b) => b[V.TOP] > CUT, // everything above the bottom slab
  },
  Y: {
    name: 'Turn right', perm: turn_right,
    vertexMap: { [V.FR]: V.FL, [V.FL]: V.BACK, [V.BACK]: V.FR, [V.TOP]: V.TOP },
    moving: () => true, // whole puzzle
  },
};

// All six turns the user can make: X and X' (= X twice).
export const TURNS = [];
for (const key of Object.keys(MOVES)) {
  TURNS.push({ id: key, base: key, times: 1, perm: MOVES[key].perm });
  TURNS.push({ id: key + "'", base: key, times: 2, perm: power(MOVES[key].perm, 2) });
}
export const TURN_BY_ID = Object.fromEntries(TURNS.map((t) => [t.id, t]));
export const inverseId = (id) => (id.endsWith("'") ? id.slice(0, -1) : id + "'");

// Barycentric (per face: [top, bottom-right, bottom-left]) half-planes that
// carve the 7 stickers out of a face. Each is [corner, '<' | '>'] meaning the
// coordinate of that corner is below / above CUT.
// t = top, r = bottom-right, l = bottom-left.
const T = 0, BR = 1, BL = 2;
const REGIONS = [
  [[T, '>'], [BR, '>'], [BL, '>']], // 0 center
  [[T, '<'], [BL, '<']],            // 1 bottom-right corner
  [[T, '<'], [BR, '>'], [BL, '>']], // 2 bottom edge
  [[T, '<'], [BR, '<']],            // 3 bottom-left corner
  [[BR, '<'], [T, '>'], [BL, '>']], // 4 left edge
  [[BR, '<'], [BL, '<']],           // 5 top corner
  [[BL, '<'], [T, '>'], [BR, '>']], // 6 right edge
];

// Clip a convex polygon given in barycentric coordinates.
function clip(poly, axis, sign) {
  const inside = (p) => (sign === '<' ? p[axis] <= CUT + 1e-12 : p[axis] >= CUT - 1e-12);
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      const t = (CUT - a[axis]) / (b[axis] - a[axis]);
      out.push(a.map((v, k) => v + (b[k] - v) * t));
    }
  }
  return out;
}

// Sticker polygons of one face in face barycentric coordinates.
export const STICKER_BARY = REGIONS.map((halfPlanes) => {
  let poly = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const [axis, sign] of halfPlanes) poly = clip(poly, axis, sign);
  return poly;
});

// Polygon of every sticker given positions for the 4 vertices (2D or 3D).
// `facePositions(face)` returns positions of [top, bottom-right, bottom-left].
export function stickerPolygons(facePositions) {
  const polys = [];
  for (let f = 0; f < 4; f++) {
    const [a, b, c] = facePositions(f);
    for (const bary of STICKER_BARY) {
      polys.push(bary.map(([u, v, w]) => a.map((_, k) => u * a[k] + v * b[k] + w * c[k])));
    }
  }
  return polys;
}

// Barycentric coordinates (per tetrahedron vertex) of a sticker's centroid.
export function stickerTetBary(index) {
  const face = Math.floor(index / 7);
  const poly = STICKER_BARY[index % 7];
  const centroid = [0, 1, 2].map((k) => poly.reduce((s, p) => s + p[k], 0) / poly.length);
  const b = [0, 0, 0, 0];
  FACE_CORNERS[face].forEach((vertex, k) => { b[vertex] = centroid[k]; });
  return b;
}

// Sticker index sitting at a given place, used to check a move's geometry.
export function stickerAt(bary) {
  let best = -1, bestD = Infinity;
  for (let i = 0; i < STICKERS; i++) {
    const c = stickerTetBary(i);
    const d = c.reduce((s, v, k) => s + (v - bary[k]) ** 2, 0);
    if (d < bestD) { bestD = d; best = i; }
  }
  return bestD < 1e-9 ? best : -1;
}

// Checks that each move's rigid rotation sends every sticker exactly where
// its permutation says. Returns a list of problems (empty when consistent).
export function verifyGeometry() {
  const problems = [];
  for (const [key, move] of Object.entries(MOVES)) {
    for (let j = 0; j < STICKERS; j++) {
      const src = move.perm[j]; // sticker at src moves to j
      const b = stickerTetBary(src);
      let expected = src;
      if (move.moving(b)) {
        const nb = [0, 0, 0, 0];
        for (let v = 0; v < 4; v++) nb[move.vertexMap[v]] = b[v];
        expected = stickerAt(nb);
      }
      if (expected !== j) problems.push(`${key}: sticker ${src} should go to ${j}, geometry sends it to ${expected}`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// State helpers.
// ---------------------------------------------------------------------------
export const UNSET = -1;
export const solvedState = () => [0, 1, 2, 3].flatMap((c) => Array(7).fill(c));

// Solved, ignoring blank stickers: each face's colored stickers share one
// color and no two faces use the same color.
export function isSolved(state) {
  const used = new Set();
  for (let f = 0; f < 4; f++) {
    let c = UNSET;
    for (let i = f * 7; i < f * 7 + 7; i++) {
      const x = state[i];
      if (x === UNSET) continue;
      if (c === UNSET) c = x;
      else if (x !== c) return false;
    }
    if (c !== UNSET) {
      if (used.has(c)) return false;
      used.add(c);
    }
  }
  return true;
}

export function colorCounts(state) {
  const counts = [0, 0, 0, 0];
  for (const c of state) if (c >= 0) counts[c]++;
  return counts;
}

// Problems that make a state impossible to solve before even searching.
// Blank stickers are allowed: the solver ignores them.
export function validate(state) {
  const issues = [];
  if (state.every((c) => c === UNSET)) return ['No stickers are colored yet.'];
  const counts = colorCounts(state);
  counts.forEach((n, c) => {
    if (n > 7) issues.push(`Color ${c + 1} is used on ${n} stickers (at most 7).`);
  });
  const centers = [state[0], state[7], state[14], state[21]].filter((c) => c !== UNSET);
  if (new Set(centers).size !== centers.length) issues.push('Two face centers have the same color.');
  return issues;
}

// Sticker positions inside a face by kind (local index 0..6).
export const KINDS = { centers: [0], corners: [1, 3, 5], edges: [2, 4, 6] };
