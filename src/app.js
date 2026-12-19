import {
  MOVES, TURNS, TURN_BY_ID, FACE_CORNERS, CUT, V, STICKER_BARY, STICKERS, UNSET,
  permute, solvedState, isSolved, colorCounts, validate, stickerTetBary, verifyGeometry, inverseId, KINDS,
} from './puzzle.js';

// ---------------------------------------------------------------------------
// Persistent settings
// ---------------------------------------------------------------------------
const DEFAULT_PALETTE = ['#e53935', '#fdd835', '#43a047', '#1e88e5'];
const UNSET_COLOR = '#3a3f4d';
const STORAGE_KEY = 'pyraminx-edge:v2';

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.state) && saved.state.length === STICKERS && Array.isArray(saved.palette)) return saved;
  } catch { /* ignore */ }
  return null;
}
const saved = load();
let palette = saved?.palette ?? [...DEFAULT_PALETTE];
let state = saved?.state ?? solvedState();
let history = [];
const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify({ palette, state }));

const geometryProblems = verifyGeometry();
if (geometryProblems.length) console.error('Geometry does not match the move tables', geometryProblems);

// ---------------------------------------------------------------------------
// Small vector helpers
// ---------------------------------------------------------------------------
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const scale = (a, s) => a.map((v) => v * s);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => scale(a, 1 / Math.hypot(...a));
const lerpBary = (pts, bary) => pts[0].map((_, k) => bary.reduce((s, w, i) => s + w * pts[i][k], 0));

function rotateAround(p, axis, angle) { // Rodrigues, axis through origin
  const c = Math.cos(angle), s = Math.sin(angle);
  return add(add(scale(p, c), scale(cross(axis, p), s)), scale(axis, dot(axis, p) * (1 - c)));
}

// ---------------------------------------------------------------------------
// Sticker shapes: inset a little so the black plastic shows between them.
// Done once on an equilateral reference triangle; valid for every face.
// ---------------------------------------------------------------------------
const REF = [[0.5, Math.sqrt(3) / 2], [1, 0], [0, 0]]; // top, bottom-right, bottom-left
function insetPolygon(pts, d) {
  const n = pts.length;
  const area = pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * p[1], 0);
  const sign = area > 0 ? 1 : -1;
  const lines = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const e = norm(sub(q, p));
    const inward = [-e[1] * sign, e[0] * sign];
    return { p: add(p, scale(inward, d)), e };
  });
  return lines.map((L2, i) => {
    const L1 = lines[(i - 1 + n) % n];
    const det = L1.e[0] * -L2.e[1] - L1.e[1] * -L2.e[0];
    const r = sub(L2.p, L1.p);
    const t = (r[0] * -L2.e[1] - r[1] * -L2.e[0]) / det;
    return add(L1.p, scale(L1.e, t));
  });
}
const toBary = ([x, y]) => { const t = y / REF[0][1]; const r = x - 0.5 * t; return [t, r, 1 - t - r]; };
const STICKER_INSET = STICKER_BARY.map((poly) => insetPolygon(poly.map((b) => lerpBary(REF, b)), 0.022).map(toBary));

// ---------------------------------------------------------------------------
// 3D model
// ---------------------------------------------------------------------------
const a = 1; // distance from center to a vertex
const r0 = a * Math.sqrt(8) / 3, yb = -a / 3;
const VERT = [];
VERT[V.TOP] = [0, a, 0];
VERT[V.FR] = [r0 * Math.sin(Math.PI / 3), yb, r0 * Math.cos(Math.PI / 3)];
VERT[V.FL] = [-r0 * Math.sin(Math.PI / 3), yb, r0 * Math.cos(Math.PI / 3)];
VERT[V.BACK] = [0, yb, -r0];

const faceVerts = (f) => FACE_CORNERS[f].map((v) => VERT[v]);
const FACE_NORMAL = [0, 1, 2, 3].map((f) => {
  const [p, q, s] = faceVerts(f);
  let n = norm(cross(sub(q, p), sub(s, p)));
  if (dot(n, add(add(p, q), s)) < 0) n = scale(n, -1);
  return n;
});
const STICKER3D = Array.from({ length: STICKERS }, (_, i) => STICKER_INSET[i % 7].map((b) => lerpBary(faceVerts(Math.floor(i / 7)), b)));
const STICKER_BARY_TET = Array.from({ length: STICKERS }, (_, i) => stickerTetBary(i));

// Turn geometry: fixed vertex = rotation axis, cut plane and direction.
const TURN_GEOM = {};
for (const [key, move] of Object.entries(MOVES)) {
  const fixed = Number(Object.keys(move.vertexMap).find((v) => move.vertexMap[v] === Number(v)));
  const axis = norm(VERT[fixed]);
  // pick the rotation direction that moves vertices as the move says
  const probe = Number(Object.keys(move.vertexMap).find((v) => Number(v) !== fixed));
  const target = VERT[move.vertexMap[probe]];
  const plus = rotateAround(VERT[probe], axis, (2 * Math.PI) / 3);
  const angle = Math.hypot(...sub(plus, target)) < 1e-6 ? (2 * Math.PI) / 3 : (-2 * Math.PI) / 3;
  const moving = STICKER_BARY_TET.map((b) => move.moving(b));
  let cut = null;
  if (key !== 'Y') {
    // cut plane: barycentric coordinate of `fixed` equals CUT
    const others = [V.TOP, V.FR, V.FL, V.BACK].filter((v) => v !== fixed);
    const tri = others.map((v) => add(scale(VERT[fixed], CUT), scale(VERT[v], 1 - CUT)));
    // normal pointing toward the moving side
    const movingTowardFixed = move.moving([V.TOP, V.FR, V.FL, V.BACK].map((v) => (v === fixed ? 1 : 0)));
    const n = movingTowardFixed ? axis : scale(axis, -1);
    cut = { tri, n };
  }
  TURN_GEOM[key] = { axis, angle, moving, cut };
}

// ---------------------------------------------------------------------------
// Rendering helpers
// ---------------------------------------------------------------------------
const SVG_NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}) => {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const colorOf = (c) => (c === UNSET ? UNSET_COLOR : palette[c]);

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const out = ch.map((v) => (k <= 1 ? v * k : v + (255 - v) * (k - 1)));
  return `rgb(${out.map((v) => Math.round(Math.max(0, Math.min(255, v)))).join(',')})`;
}

// View
const DEFAULT_VIEW = { yaw: -0.8, pitch: 0.4 };
let view = { ...DEFAULT_VIEW };
function toView(p) {
  const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw);
  let x = p[0] * cy + p[2] * sy, z = -p[0] * sy + p[2] * cy, y = p[1];
  const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
  const y2 = y * cp - z * sp, z2 = y * sp + z * cp;
  return [x, y2, z2];
}
const LIGHT = norm([-0.25, 0.7, 0.75]);

const stage = document.getElementById('stage');
const net = document.getElementById('net');

// Animation state
let anim = null; // { turn, start, duration, resolve }
let highlight = null; // base move key while hovering a button

function drawStage() {
  stage.replaceChildren();
  const g = el('g', { 'stroke-linejoin': 'round' });
  stage.append(g);

  const turnKey = anim?.turn.base;
  const geom = turnKey ? TURN_GEOM[turnKey] : null;
  let theta = 0;
  if (anim) {
    const t = Math.min(1, (performance.now() - anim.start) / anim.duration);
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // easeInOutCubic
    theta = geom.angle * (anim.turn.times === 2 ? -1 : 1) * e;
  }
  const tf = (p, moving) => (moving && theta ? rotateAround(p, geom.axis, theta) : p);

  // Build the two rigid groups (moving / still). Each is convex, so inside a
  // group back-face culling is enough; the groups are ordered by the cut plane.
  const groups = [{ moving: false, polys: [] }, { moving: true, polys: [] }];
  const addPoly = (group, pts, normal, fill, cls, index) => {
    const n = toView(normal);
    if (n[2] <= 1e-4) return;
    group.polys.push({ pts: pts.map(toView), n, fill, cls, index });
  };

  const animating = !!anim;
  for (let f = 0; f < 4; f++) {
    // black plastic behind the stickers (split in the moving / still parts)
    const fv = faceVerts(f);
    for (const grp of groups) {
      const idx = [...Array(7)].map((_, k) => f * 7 + k).filter((i) => !animating || geom.moving[i] === grp.moving);
      if (!idx.length) continue;
      if (!animating && grp.moving) continue;
      if (!animating || idx.length === 7) {
        addPoly(grp, fv.map((p) => tf(p, grp.moving)), tf(FACE_NORMAL[f], grp.moving), '#121318', 'plastic');
      } else {
        for (const i of idx) {
          const outline = STICKER_BARY[i % 7].map((b) => lerpBary(fv, b));
          addPoly(grp, outline.map((p) => tf(p, grp.moving)), tf(FACE_NORMAL[f], grp.moving), '#121318', 'plastic');
        }
      }
    }
  }
  for (let i = 0; i < STICKERS; i++) {
    const moving = animating && geom.moving[i];
    const grp = groups[moving ? 1 : 0];
    const n = tf(FACE_NORMAL[Math.floor(i / 7)], moving);
    const light = 0.74 + 0.36 * Math.max(0, dot(toView(n), LIGHT));
    addPoly(grp, STICKER3D[i].map((p) => tf(p, moving)), n, shade(colorOf(state[i]), light), 'sticker', i);
  }
  let order = groups;
  if (animating && geom.cut) {
    const { tri, n } = geom.cut;
    // cut faces: the still part shows it facing the moving side and vice versa
    addPoly(groups[0], tri, n, '#0a0b0e', 'plastic');
    addPoly(groups[1], tri.map((p) => tf(p, true)), scale(n, -1), '#0a0b0e', 'plastic');
    const nv = toView(n);
    order = nv[2] > 0 ? [groups[0], groups[1]] : [groups[1], groups[0]];
  }

  const hl = highlight && !anim ? TURN_GEOM[highlight].moving : null;
  for (const grp of order) {
    // plastic first, then stickers
    grp.polys.sort((p, q) => (p.cls === q.cls ? 0 : p.cls === 'plastic' ? -1 : 1));
    for (const p of grp.polys) {
      const pts = p.pts.map((q) => `${q[0].toFixed(4)},${(-q[1]).toFixed(4)}`).join(' ');
      const attrs = { points: pts, fill: p.fill, class: p.cls };
      if (p.cls === 'plastic') Object.assign(attrs, { stroke: p.fill, 'stroke-width': 0.035 });
      else {
        Object.assign(attrs, { stroke: p.fill, 'stroke-width': 0.012, 'data-i': p.index });
        if (hl && hl[p.index]) Object.assign(attrs, { stroke: '#ffffff', 'stroke-width': 0.018 });
      }
      g.append(el('polygon', attrs));
    }
  }
}

// Net (unfolded puzzle): front in the middle, the other faces folded out.
const reflect = (p, a1, b1) => {
  const d = norm(sub(b1, a1));
  const proj = add(a1, scale(d, dot(sub(p, a1), d)));
  return sub(scale(proj, 2), p);
};
const NET_VERT = (() => {
  const s = 1, h = Math.sqrt(3) / 2;
  const top = [1, 0.6 + 0], fr = [1 + s / 2, 0.6 + h], fl = [1 - s / 2, 0.6 + h];
  return {
    [V.TOP]: top, [V.FR]: fr, [V.FL]: fl,
    back1: reflect(fl, top, fr), back2: reflect(fr, top, fl), back3: reflect(top, fr, fl),
  };
})();
const NET_FACES = [
  [NET_VERT[V.TOP], NET_VERT[V.FR], NET_VERT[V.FL]],
  [NET_VERT[V.TOP], NET_VERT.back1, NET_VERT[V.FR]],
  [NET_VERT[V.TOP], NET_VERT[V.FL], NET_VERT.back2],
  [NET_VERT[V.FR], NET_VERT.back3, NET_VERT[V.FL]],
];
// shift so the net starts at y = 0
{
  const minY = Math.min(...NET_FACES.flat().map((p) => p[1]));
  NET_FACES.forEach((f) => f.forEach((p, i) => { f[i] = [p[0], p[1] - minY]; }));
}
const FACE_NAMES = ['Front', 'Right', 'Left', 'Bottom'];

function drawNet() {
  net.replaceChildren();
  const g = el('g', { 'stroke-linejoin': 'round' });
  net.append(g);
  NET_FACES.forEach((fv) => {
    g.append(el('polygon', { points: fv.map((p) => p.join(',')).join(' '), fill: '#121318', stroke: '#121318', 'stroke-width': 0.03 }));
  });
  for (let i = 0; i < STICKERS; i++) {
    const fv = NET_FACES[Math.floor(i / 7)];
    const pts = STICKER_INSET[i % 7].map((b) => lerpBary(fv, b));
    const fill = colorOf(state[i]);
    g.append(el('polygon', {
      points: pts.map((p) => p.map((v) => v.toFixed(4)).join(',')).join(' '),
      fill, stroke: fill, 'stroke-width': 0.008, class: 'sticker', 'data-i': i,
    }));
  }
  NET_FACES.forEach((fv, f) => {
    const c = [0, 1].map((k) => (fv[0][k] + fv[1][k] + fv[2][k]) / 3);
    const t = el('text', { x: c[0].toFixed(3), y: (c[1] + 0.025).toFixed(3) });
    t.textContent = FACE_NAMES[f];
    g.append(t);
  });
}

// ---------------------------------------------------------------------------
// UI state
// ---------------------------------------------------------------------------
let brush = 0;
let paintMode = true;
let solution = null; // { steps, index }
let busy = false;

const $ = (id) => document.getElementById(id);

function renderPalette() {
  const box = $('palette');
  box.replaceChildren();
  const counts = colorCounts(state);
  const make = (c) => {
    const sw = document.createElement('div');
    sw.className = 'swatch' + (brush === c ? ' active' : '');
    sw.setAttribute('role', 'button');
    sw.tabIndex = 0;
    sw.title = c === UNSET ? 'Eraser (no color)' : `Color ${c + 1}`;
    const chip = document.createElement('div');
    chip.className = 'chip-color' + (c === UNSET ? ' unset-chip' : '');
    if (c !== UNSET) chip.style.background = palette[c];
    sw.append(chip);
    const cnt = document.createElement('span');
    if (c === UNSET) {
      const n = state.filter((x) => x === UNSET).length;
      cnt.className = 'count';
      cnt.textContent = n ? `${n} blank` : 'eraser';
    } else {
      cnt.className = 'count ' + (counts[c] === 7 ? 'ok' : counts[c] > 7 ? 'bad' : '');
      cnt.textContent = `${counts[c]}/7`;
    }
    sw.append(cnt);
    if (c !== UNSET) {
      const input = document.createElement('input');
      input.type = 'color';
      input.value = palette[c];
      input.title = 'Change this color';
      input.addEventListener('click', (e) => e.stopPropagation());
      input.addEventListener('input', () => { palette[c] = input.value; chip.style.background = input.value; save(); drawAll(false); });
      sw.append(input);
    }
    const pick = () => { brush = c; if (!paintMode) setPaintMode(true); renderPalette(); };
    sw.addEventListener('click', pick);
    sw.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    return sw;
  };
  [0, 1, 2, 3, UNSET].forEach((c) => box.append(make(c)));
}

function renderIssues() {
  const ul = $('issues');
  ul.replaceChildren();
  for (const msg of validate(state)) {
    const li = document.createElement('li');
    li.textContent = msg;
    ul.append(li);
  }
}

function renderStatus() {
  const s = $('status');
  const solved = state.some((c) => c !== UNSET) && isSolved(state);
  const partial = state.includes(UNSET);
  s.textContent = solved ? (partial ? '✓ Solved (colored stickers)' : '✓ Solved') : history.length ? `${history.length} turn${history.length > 1 ? 's' : ''}` : '';
  s.classList.toggle('solved', solved);
  const h = $('history');
  h.replaceChildren();
  for (const id of history.slice(-40)) {
    const c = document.createElement('span');
    c.className = 'chip';
    c.textContent = id;
    h.append(c);
  }
}

function renderSolution() {
  const out = $('solverOut');
  const pb = $('playback');
  if (!solution) { pb.classList.add('hidden'); return; }
  out.replaceChildren();
  const head = document.createElement('div');
  head.textContent = solution.steps.length === 0
    ? 'Already solved!'
    : `${solution.steps.length} turns${solution.ms != null ? ` · found in ${solution.ms} ms` : ''}`;
  out.append(head);
  if (solution.partial) {
    const note = document.createElement('div');
    note.className = 'muted small';
    note.textContent = 'Solves the colored stickers only — blank stickers are ignored.';
    out.append(note);
  }
  const list = document.createElement('div');
  list.className = 'solution';
  solution.steps.forEach((id, k) => {
    const s = document.createElement('span');
    s.className = 'step' + (k < solution.index ? ' done' : k === solution.index ? ' next' : '');
    s.textContent = id;
    s.title = MOVES[TURN_BY_ID[id].base].name + (id.endsWith("'") ? ' (reverse)' : '');
    list.append(s);
  });
  out.append(list);
  pb.classList.toggle('hidden', solution.steps.length === 0);
  $('stepBack').disabled = solution.index === 0;
  $('stepFwd').disabled = solution.index >= solution.steps.length;
  $('playAll').disabled = solution.index >= solution.steps.length;
}

function drawAll(full = true) {
  drawStage();
  drawNet();
  if (full) {
    renderPalette();
    renderIssues();
    renderStatus();
  }
}

function setPaintMode(on) {
  paintMode = on;
  $('paintToggle').checked = on;
  stage.classList.toggle('paint', on);
  $('stageHint').textContent = on ? 'Drag to look around · click a sticker to paint it' : 'Drag to look around';
}

// ---------------------------------------------------------------------------
// Turning
// ---------------------------------------------------------------------------
const queue = [];
let running = false;

function turn(id, { record = true, fromSolution = false } = {}) {
  queue.push({ id, record, fromSolution });
  if (!running) runQueue();
}

async function runQueue() {
  running = true;
  while (queue.length) {
    const { id, record, fromSolution } = queue.shift();
    const t = TURN_BY_ID[id];
    const duration = queue.length > 2 ? 110 : 260;
    await new Promise((resolve) => {
      anim = { turn: t, start: performance.now(), duration };
      const frame = () => {
        drawStage();
        if (performance.now() - anim.start >= duration) { resolve(); return; }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    anim = null;
    state = permute(state, t.perm);
    if (record) history.push(id);
    if (!fromSolution && solution) { solution = null; $('solverOut').replaceChildren(); renderSolution(); }
    save();
    drawAll();
  }
  running = false;
}

function undo() {
  if (running || !history.length) return;
  const id = history.pop();
  turn(inverseId(id), { record: false });
}

// ---------------------------------------------------------------------------
// Build move pad
// ---------------------------------------------------------------------------
{
  const pad = $('moves');
  for (const key of ['R', 'U', 'Y']) {
    const group = document.createElement('div');
    group.className = 'move-group';
    const label = document.createElement('div');
    label.className = 'label';
    label.textContent = MOVES[key].name;
    group.append(label);
    for (const id of [key, key + "'"]) {
      const b = document.createElement('button');
      b.className = 'move-btn';
      b.textContent = id;
      b.title = `${MOVES[key].name}${id.endsWith("'") ? ' (reverse)' : ''} — key ${id.endsWith("'") ? 'Shift+' : ''}${key}`;
      b.addEventListener('click', () => turn(id));
      b.addEventListener('pointerenter', () => { highlight = key; if (!anim) drawStage(); });
      b.addEventListener('pointerleave', () => { highlight = null; if (!anim) drawStage(); });
      group.append(b);
    }
    pad.append(group);
  }
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, dialog[open]')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toUpperCase();
  if (MOVES[k]) { e.preventDefault(); turn(e.shiftKey ? k + "'" : k); }
});

// ---------------------------------------------------------------------------
// Painting & view dragging
// ---------------------------------------------------------------------------
function paint(index) {
  if (!paintMode || running) return;
  const i = Number(index);
  if (state[i] === brush) return;
  state = [...state];
  state[i] = brush;
  history = [];
  if (solution) { solution = null; $('solverOut').replaceChildren(); renderSolution(); }
  save();
  drawAll();
}

{
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch, moved: false, target: e.target };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    stage.classList.add('dragging');
    const k = 2.6 / stage.clientWidth;
    view.yaw = drag.yaw + dx * k * 2.2;
    view.pitch = Math.max(-1.5, Math.min(1.5, drag.pitch + dy * k * 2.2));
    if (!anim) drawStage();
  });
  const end = () => {
    if (drag && !drag.moved && drag.target?.dataset?.i != null) paint(drag.target.dataset.i);
    drag = null;
    stage.classList.remove('dragging');
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', () => { drag = null; stage.classList.remove('dragging'); });
}

// On the net: click or drag across stickers to paint.
{
  let painting = false;
  const hit = (e) => {
    const t = document.elementFromPoint(e.clientX, e.clientY);
    if (t && t.dataset && t.dataset.i != null && net.contains(t)) paint(t.dataset.i);
  };
  net.addEventListener('pointerdown', (e) => { painting = true; net.setPointerCapture(e.pointerId); hit(e); });
  net.addEventListener('pointermove', (e) => { if (painting) hit(e); });
  net.addEventListener('pointerup', () => { painting = false; });
  net.addEventListener('pointercancel', () => { painting = false; });
}

$('viewReset').addEventListener('click', () => { view = { ...DEFAULT_VIEW }; drawStage(); });
$('paintToggle').addEventListener('change', (e) => setPaintMode(e.target.checked));

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------
const resetSolution = () => { solution = null; $('solverOut').replaceChildren(); renderSolution(); };

$('undoBtn').addEventListener('click', undo);
$('resetBtn').addEventListener('click', () => {
  if (running) return;
  state = solvedState(); history = []; resetSolution(); save(); drawAll();
});
$('scrambleBtn').addEventListener('click', () => {
  if (running) return;
  // A solved puzzle with blank stickers keeps its blanks, so you can practice
  // solving just part of it (for example only the edges).
  const keepBlanks = state.includes(UNSET) && state.some((c) => c !== UNSET) && isSolved(state) && !validate(state).length;
  if (!keepBlanks) state = solvedState();
  let last = null;
  const seq = [];
  while (seq.length < 25) {
    const t = TURNS[Math.floor(Math.random() * TURNS.length)];
    if (t.base === last) continue;
    last = t.base; seq.push(t.id);
  }
  for (const id of seq) state = permute(state, TURN_BY_ID[id].perm);
  history = []; resetSolution(); save(); drawAll();
});
$('clearBtn').addEventListener('click', () => {
  if (running) return;
  state = Array(STICKERS).fill(UNSET); history = []; resetSolution(); save(); drawAll();
});
for (const [kind, locals] of Object.entries(KINDS)) {
  $(`blank-${kind}`).addEventListener('click', () => {
    if (running) return;
    state = state.map((c, i) => (locals.includes(i % 7) ? UNSET : c));
    history = []; resetSolution(); save(); drawAll();
  });
}
$('fillSolvedBtn').addEventListener('click', () => {
  if (running) return;
  state = solvedState(); history = []; resetSolution(); save(); drawAll();
});
$('helpBtn').addEventListener('click', () => $('help').showModal());

// ---------------------------------------------------------------------------
// Solver
// ---------------------------------------------------------------------------
let worker = null;
let cancelSearch = null;
function getWorker() {
  if (!worker) {
    try { worker = new Worker(new URL('./solver.js', import.meta.url), { type: 'module' }); }
    catch { worker = null; }
  }
  return worker;
}

async function runSolver(s, turns) {
  const w = getWorker();
  if (!w) {
    const { solve } = await import('./solver.js');
    const t0 = performance.now();
    return { ...solve(s, { turns }), ms: Math.round(performance.now() - t0) };
  }
  return new Promise((resolve) => {
    cancelSearch = () => { w.terminate(); worker = null; resolve({ status: 'cancelled' }); };
    w.onmessage = (e) => {
      if (e.data.type === 'progress') {
        $('solverOut').innerHTML = `<span class="spinner"></span>Searching… ${e.data.nodes.toLocaleString()} positions`;
      } else resolve(e.data);
    };
    w.postMessage({ state: s, turns });
  });
}

$('solveBtn').addEventListener('click', async () => {
  if (busy || running) return;
  const out = $('solverOut');
  const issues = validate(state);
  if (issues.length) {
    out.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'issues-inline';
    p.style.color = 'var(--danger)';
    p.textContent = 'Fix the colors first: ' + issues[0];
    out.append(p);
    return;
  }
  busy = true;
  $('solveBtn').disabled = true;
  $('cancelBtn').classList.remove('hidden');
  out.innerHTML = '<span class="spinner"></span>Searching…';
  const turns = TURNS.filter((t) => $('useTop').checked || t.base !== 'U').map((t) => t.id);
  const partial = state.includes(UNSET);
  const res = await runSolver([...state], turns);
  busy = false;
  cancelSearch = null;
  $('solveBtn').disabled = false;
  $('cancelBtn').classList.add('hidden');
  if (res.status !== 'solved') {
    out.innerHTML = '';
    const p = document.createElement('p');
    p.style.color = 'var(--danger)';
    if (res.status === 'cancelled') {
      p.style.color = '';
      p.textContent = 'Search stopped.';
    } else if (res.status === 'limit') {
      p.textContent = 'This search is too large. Color a few more stickers, or leave whole groups blank (for example all corners), and try again.';
    } else if (!$('useTop').checked) {
      p.textContent = 'No solution found without top turns. Try allowing top turns.';
    } else {
      p.textContent = 'This coloring cannot be reached by turning the puzzle. Check the stickers against your real puzzle — two of them are probably swapped.';
    }
    out.append(p);
    solution = null;
    renderSolution();
    return;
  }
  solution = { steps: res.moves, index: 0, ms: res.ms, partial };
  renderSolution();
});

$('cancelBtn').addEventListener('click', () => cancelSearch?.());

$('stepFwd').addEventListener('click', () => {
  if (!solution || running || solution.index >= solution.steps.length) return;
  turn(solution.steps[solution.index++], { fromSolution: true });
  renderSolution();
});
$('stepBack').addEventListener('click', () => {
  if (!solution || running || solution.index === 0) return;
  const id = solution.steps[--solution.index];
  history.pop();
  turn(inverseId(id), { record: false, fromSolution: true });
  renderSolution();
});
$('playAll').addEventListener('click', () => {
  if (!solution || running) return;
  while (solution.index < solution.steps.length) turn(solution.steps[solution.index++], { fromSolution: true });
  renderSolution();
});

// ---------------------------------------------------------------------------
setPaintMode(true);
drawAll();
if (!saved) $('help').showModal();
