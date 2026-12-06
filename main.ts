// Solver Rubik's Cube untuk rubiks-cube-solver-01 (make.fun).
// Algoritma dua fase Kociemba yang ditulis dari nol: model cubie, koordinat
// phase-1/phase-2 dengan tabel move dan tabel pruning BFS yang digenerate saat
// startup, lalu pencarian iterasi kedalaman phase-1 (solveFirst untuk solusi
// awal cepat, improveView2 untuk perbaikan per view dengan attempt phase-2
// langsung di tiap endpoint G1)
// yang dijalankan pada kubus asli, kubus invers, dan dua konjugasi rotasi
// sumbu. Semua budget menghitung node pencarian, tidak pernah jam, jadi dua
// eksekusi menulis byte yang identik.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Budget node DFS per kubus (phase-1 + phase-2, semua view berbagi satu counter).
// Koordinator mengkalibrasi nilai ini setelah mengukur kecepatan node/detik.
const NODE_BUDGET_PER_CUBE = 15000000;

// ---------------------------------------------------------------- model cubie
// Corner: URF UFL ULB UBR DFR DLF DBL DRB. Edge: UR UF UL UB DR DF DL DB FR FL BL BR.
// Move m (0..17): wajah (m/3)|0 urutan U R F D L B, power m%3 (0=CW, 1=half, 2=CCW),
// metrik half-turn. Multiply: new.cp[to]=c.cp[t.cp[to]], new.co[to]=(c.co[t.cp[to]]+t.co[to])%3,
// edge analog %2.

const BASIC = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

function identity() {
  return {
    cp: new Int8Array([0, 1, 2, 3, 4, 5, 6, 7]),
    co: new Int8Array(8),
    ep: new Int8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    eo: new Int8Array(12),
  };
}

function multiply(c, t) {
  const cp = new Int8Array(8), co = new Int8Array(8);
  const ep = new Int8Array(12), eo = new Int8Array(12);
  for (let to = 0; to < 8; to++) {
    const from = t.cp[to];
    cp[to] = c.cp[from];
    co[to] = (c.co[from] + t.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = t.ep[to];
    ep[to] = c.ep[from];
    eo[to] = (c.eo[from] + t.eo[to]) & 1;
  }
  return { cp, co, ep, eo };
}

// 18 move sebagai tabel cubie (quarter, half, counter-quarter per wajah).
const MOVE18 = [];
for (let f = 0; f < 6; f++) {
  let cur = identity();
  for (let p = 0; p < 3; p++) {
    cur = multiply(cur, BASIC[f]);
    MOVE18.push(cur);
  }
}

function applyMoves(c, moves, count) {
  let cur = c;
  for (let i = 0; i < count; i++) cur = multiply(cur, MOVE18[moves[i]]);
  return cur;
}

function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

function invertCubie(c) {
  const inv = identity();
  for (let i = 0; i < 8; i++) {
    inv.cp[c.cp[i]] = i;
    inv.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    inv.ep[c.ep[i]] = i;
    inv.eo[c.ep[i]] = c.eo[i];
  }
  return inv;
}

// ------------------------------------------------------------ parsing facelet
// String facelet: 54 huruf, wajah U R F D L B berurutan, 9 per wajah, dibaca baris
// demi baris dari luar kubus. Tabel slot memberi indeks facelet per posisi
// corner/edge (slot primer U/D atau F/B dulu).

const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  const c = identity();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    const slot = CORNER_FACELET[i];
    let ori = 0;
    while (ori < 3 && s[slot[ori]] !== 'U' && s[slot[ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const key = s[slot[ori]] + s[slot[(ori + 1) % 3]] + s[slot[(ori + 2) % 3]];
    const j = CORNER_COLOR.indexOf(key);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.indexOf(a + b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.indexOf(b + a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ----------------------------------------------------------------- koordinat
// Tabel binomial C[n][k] untuk koordinat slice.
const C = [];
for (let n = 0; n <= 12; n++) {
  C.push(new Array(13).fill(0));
  C[n][0] = 1;
  for (let k = 1; k <= n; k++) C[n][k] = C[n - 1][k - 1] + C[n - 1][k];
}

function getTwist(c) {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + c.co[i];
  return t;
}
function setTwist(c, t) {
  let sum = 0;
  for (let i = 0; i < 7; i++) { c.co[i] = t % 3; sum += c.co[i]; t = (t / 3) | 0; }
  c.co[7] = (3 - (sum % 3)) % 3;
}

function getFlip(c) {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + c.eo[i];
  return f;
}
function setFlip(c, f) {
  let sum = 0;
  for (let i = 0; i < 11; i++) { c.eo[i] = f & 1; sum += c.eo[i]; f >>= 1; }
  c.eo[11] = sum & 1;
}

// Koordinat slice: posisi empat edge slice (ep >= 8), dienkode pada posisi terbalik
// sehingga 0 berarti edge slice berada di posisi slice 8..11 (keadaan G1).
function getSlice(c) {
  const p = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) p.push(i);
  let idx = 0;
  for (let j = 0; j < 4; j++) idx += C[11 - p[3 - j]][j + 1];
  return idx;
}
function setSlice(c, idx) {
  const r = [0, 0, 0, 0];
  for (let k = 4; k >= 1; k--) {
    let q = k - 1;
    while (C[q + 1][k] <= idx) q++;
    r[k - 1] = q;
    idx -= C[q][k];
  }
  const pos = [11 - r[3], 11 - r[2], 11 - r[1], 11 - r[0]];
  let s = 8, u = 0;
  for (let i = 0; i < 12; i++) {
    if (i === pos[0] || i === pos[1] || i === pos[2] || i === pos[3]) c.ep[i] = s++;
    else c.ep[i] = u++;
  }
}

function permCoord(arr, n) {
  let coord = 0;
  for (let i = 0; i < n; i++) {
    let cnt = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) cnt++;
    coord = coord * (n - i) + cnt;
  }
  return coord;
}
function setPerm(arr, n, coord, offset) {
  const cnt = new Array(n);
  for (let i = n - 1; i >= 0; i--) { cnt[i] = coord % (n - i); coord = (coord / (n - i)) | 0; }
  const avail = [];
  for (let v = 0; v < n; v++) avail.push(v + offset);
  for (let i = 0; i < n; i++) arr[i] = avail.splice(cnt[i], 1)[0];
}

function getCornerPerm(c) { return permCoord(c.cp, 8); }
function setCornerPerm(c, p) { setPerm(c.cp, 8, p, 0); }
function getUDEdgePerm(c) { return permCoord(c.ep.subarray(0, 8), 8); }
function setUDEdgePerm(c, p) { const a = new Int8Array(8); setPerm(a, 8, p, 0); c.ep.set(a, 0); }
function getSlicePerm(c) {
  const a = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  return permCoord(a, 4);
}
function setSlicePerm(c, p) { const a = new Int8Array(4); setPerm(a, 4, p, 8); c.ep.set(a, 8); }

// ------------------------------------------------------------- tabel move
// Move phase-2 (subgrup G1): U U2 U' D D2 D' R2 F2 L2 B2.
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
const ALL_MOVES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

function genMoveTable(size, setFn, getFn, moves) {
  const table = new Int32Array(size * moves.length);
  for (let v = 0; v < size; v++) {
    const c = identity();
    setFn(c, v);
    for (let mi = 0; mi < moves.length; mi++) {
      table[v * moves.length + mi] = getFn(multiply(c, MOVE18[moves[mi]]));
    }
  }
  return table;
}

let twistMove, flipMove, sliceMove, cornerMove2, udEdgeMove2, slicePermMove2;
let prunTwistSlice, prunFlipSlice, prunCornerSlice, prunUDEdgeSlice;

// BFS phase-1 atas indeks gabungan slice * coordSize + coord.
function bfsPhase1(size, coordSize, moveSlice, moveCoord) {
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  dist[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const idx = queue[head++];
    const d = dist[idx] + 1;
    const slice = (idx / coordSize) | 0;
    const coord = idx - slice * coordSize;
    const sBase = slice * 18, cBase = coord * 18;
    for (let m = 0; m < 18; m++) {
      const nIdx = moveSlice[sBase + m] * coordSize + moveCoord[cBase + m];
      if (dist[nIdx] === 255) { dist[nIdx] = d; queue[tail++] = nIdx; }
    }
  }
  return dist;
}

// BFS phase-2 atas indeks gabungan perm * 24 + slicePerm, 10 move phase-2.
function bfsPhase2(permMove) {
  const size = 40320 * 24;
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  dist[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const idx = queue[head++];
    const d = dist[idx] + 1;
    const perm = (idx / 24) | 0;
    const sp = idx - perm * 24;
    const pBase = perm * 10, sBase = sp * 10;
    for (let mi = 0; mi < 10; mi++) {
      const nIdx = permMove[pBase + mi] * 24 + slicePermMove2[sBase + mi];
      if (dist[nIdx] === 255) { dist[nIdx] = d; queue[tail++] = nIdx; }
    }
  }
  return dist;
}

// Bola meet-in-the-middle phase-2: jarak eksak dari keadaan solved untuk semua
// keadaan phase-2 dalam BALL_DEPTH move, disimpan di hash table open-addressing
// (kunci Float64, jarak Int8; -1 = slot kosong). Kunci gabungan
// (corner*40320 + udEdge)*24 + slicePerm selalu < 2^53 sehingga eksak di Float64.
// BFS menghormati pruning move standar (tidak ada wajah sama berurutan; wajah
// berlawanan hanya dalam urutan kanonik) lewat prevFace yang dibawa tiap entri
// frontier, tetapi jarak yang disimpan per keadaan adalah jarak tanpa konteks
// prevFace — minimum atas semua prevFace, yang memang jarak terpendek sejati
// karena urutan kanonik tidak pernah memperpanjang jalur terpendek.
const BALL_DEPTH = 7;
const BALL_SIZE = 1 << 22;
const BALL_MASK = BALL_SIZE - 1;
let ballKeys, ballDist;

function ballHash(key) {
  return Math.imul((key % 2147483647) | 0, 2654435761) & BALL_MASK;
}
function ballLookup(key) {
  let i = ballHash(key);
  while (ballDist[i] !== -1) {
    if (ballKeys[i] === key) return ballDist[i];
    i = (i + 1) & BALL_MASK;
  }
  return -1;
}
function buildBall() {
  ballKeys = new Float64Array(BALL_SIZE);
  ballDist = new Int8Array(BALL_SIZE).fill(-1);
  const insert = (key, d) => {
    let i = ballHash(key);
    while (ballDist[i] !== -1) {
      if (ballKeys[i] === key) return false;
      i = (i + 1) & BALL_MASK;
    }
    ballKeys[i] = key;
    ballDist[i] = d;
    return true;
  };
  insert(0, 0);
  // Frontier membawa (key, prevFace). Pasangan yang sama tidak diekspansi dua
  // kali, tetapi satu key boleh muncul dengan beberapa prevFace pada kedalaman
  // yang sama agar tidak ada successor yang hilang hanya karena pruning wajah
  // pada jalur pertama yang menemukannya. Kode pasangan: key*8 + (prevFace+1).
  const seenPair = new Set([0]); // root: key 0, prevFace -1
  let fKeys = [0];
  let fFaces = [-1];
  for (let d = 1; d <= BALL_DEPTH; d++) {
    const nKeys = [];
    const nFaces = [];
    for (let fi = 0; fi < fKeys.length; fi++) {
      const key = fKeys[fi];
      const prevFace = fFaces[fi];
      const sp = key % 24;
      const tmp = Math.floor(key / 24);
      const ue = tmp % 40320;
      const cp = Math.floor(tmp / 40320);
      for (let mi = 0; mi < 10; mi++) {
        const face = (PHASE2_MOVES[mi] / 3) | 0;
        if (face === prevFace) continue;
        if (prevFace >= 0 && face % 3 === prevFace % 3 && face < prevFace) continue;
        const nk = (cornerMove2[cp * 10 + mi] * 40320 + udEdgeMove2[ue * 10 + mi]) * 24 + slicePermMove2[sp * 10 + mi];
        insert(nk, d);
        const pair = nk * 8 + (face + 1);
        if (!seenPair.has(pair)) {
          seenPair.add(pair);
          nKeys.push(nk);
          nFaces.push(face);
        }
      }
    }
    fKeys = nKeys;
    fFaces = nFaces;
  }
}
function ballDistOf(corner, udEdge, slicePerm) {
  return ballLookup((corner * 40320 + udEdge) * 24 + slicePerm);
}

function initTables() {
  twistMove = genMoveTable(2187, setTwist, getTwist, ALL_MOVES);
  flipMove = genMoveTable(2048, setFlip, getFlip, ALL_MOVES);
  sliceMove = genMoveTable(495, setSlice, getSlice, ALL_MOVES);
  cornerMove2 = genMoveTable(40320, setCornerPerm, getCornerPerm, PHASE2_MOVES);
  udEdgeMove2 = genMoveTable(40320, setUDEdgePerm, getUDEdgePerm, PHASE2_MOVES);
  slicePermMove2 = genMoveTable(24, setSlicePerm, getSlicePerm, PHASE2_MOVES);
  prunTwistSlice = bfsPhase1(495 * 2187, 2187, sliceMove, twistMove);
  prunFlipSlice = bfsPhase1(495 * 2048, 2048, sliceMove, flipMove);
  prunCornerSlice = bfsPhase2(cornerMove2);
  prunUDEdgeSlice = bfsPhase2(udEdgeMove2);
  buildBall();
}

function h1(twist, flip, slice) {
  const a = prunTwistSlice[slice * 2187 + twist];
  const b = prunFlipSlice[slice * 2048 + flip];
  return a > b ? a : b;
}
function h2(corner, udEdge, slicePerm) {
  const a = prunCornerSlice[corner * 24 + slicePerm];
  const b = prunUDEdgeSlice[udEdge * 24 + slicePerm];
  let h = a > b ? a : b;
  const bd = ballDistOf(corner, udEdge, slicePerm);
  if (bd > h) h = bd;
  return h;
}

// ------------------------------------------------------------------- search
// Satu counter node global per kubus; semua view berbagi budget yang sama.
let nodes = 0;
let nodeBudget = NODE_BUDGET_PER_CUBE;
let budgetHit = false;
const p1Moves = new Int8Array(32);
const p2Moves = new Int8Array(32);
let p2Len = 0;
// Scratch ordering move phase-2 per kedalaman (rekursi tidak saling menimpa).
const p2Order = new Int8Array(32 * 10);
const p2OrderH = new Int16Array(32 * 10);
const p2Succ = new Int32Array(32 * 10 * 3);

// Seluruh pencarian (semua view, phase-1 dan phase-2) berbagi satu budget
// node bersama dan berhenti bersih saat budgetHit; attempt phase-2 di
// improveView2 dibatasi cap per attempt dari budget yang sama.

// Phase-2 IDA* solusi pertama dengan bound tertentu; true bila terselesaikan.
// Bila keadaan berada di dalam bola (jarak eksak ballDist <= sisa bound), coba
// turun greedy mengikuti jarak bola yang menurun satu per move — solusi eksak
// tanpa membakar node DFS. Bila langkah greedy terblokir aturan wajah
// (prevFace), jatuh kembali ke DFS biasa dengan move diurutkan menurut h2
// successor menaik (tie-break indeks move, deterministik).
function phase2Solve(corner, udEdge, slicePerm, depth, bound, prevFace) {
  nodes++;
  if (nodes > nodeBudget) { budgetHit = true; return false; }
  if (corner === 0 && udEdge === 0 && slicePerm === 0) { p2Len = depth; return true; }
  if (depth === bound) return false;
  if (depth + h2(corner, udEdge, slicePerm) > bound) return false;
  const bd = ballDistOf(corner, udEdge, slicePerm);
  if (bd > 0 && depth + bd <= bound) {
    let gc = corner, gu = udEdge, gs = slicePerm, gPrev = prevFace, gd = bd, gDepth = depth;
    let greedyOk = true;
    while (gd > 0) {
      let stepped = false;
      for (let mi = 0; mi < 10; mi++) {
        const m = PHASE2_MOVES[mi];
        const face = (m / 3) | 0;
        if (face === gPrev) continue;
        if (gPrev >= 0 && face % 3 === gPrev % 3 && face < gPrev) continue;
        const nc = cornerMove2[gc * 10 + mi];
        const nu = udEdgeMove2[gu * 10 + mi];
        const ns = slicePermMove2[gs * 10 + mi];
        if (ballDistOf(nc, nu, ns) === gd - 1) {
          p2Moves[gDepth++] = m;
          gc = nc; gu = nu; gs = ns; gPrev = face; gd--;
          stepped = true;
          break;
        }
      }
      if (!stepped) { greedyOk = false; break; }
    }
    if (greedyOk) { p2Len = gDepth; return true; }
    // Greedy terblokir prevFace: lanjut ke DFS biasa di bawah (move parsial
    // yang sempat ditulis akan ditimpa DFS).
  }
  const base = depth * 10;
  let cnt = 0;
  for (let mi = 0; mi < 10; mi++) {
    const m = PHASE2_MOVES[mi];
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (prevFace >= 0 && face % 3 === prevFace % 3 && face < prevFace) continue;
    const nc = cornerMove2[corner * 10 + mi];
    const nu = udEdgeMove2[udEdge * 10 + mi];
    const ns = slicePermMove2[slicePerm * 10 + mi];
    p2Order[base + cnt] = mi;
    p2OrderH[base + cnt] = h2(nc, nu, ns);
    p2Succ[(base + cnt) * 3] = nc;
    p2Succ[(base + cnt) * 3 + 1] = nu;
    p2Succ[(base + cnt) * 3 + 2] = ns;
    cnt++;
  }
  for (let i = 1; i < cnt; i++) {
    const mi = p2Order[base + i], hh = p2OrderH[base + i];
    const sc = p2Succ[(base + i) * 3], su = p2Succ[(base + i) * 3 + 1], ss = p2Succ[(base + i) * 3 + 2];
    let j = i - 1;
    while (j >= 0 && (p2OrderH[base + j] > hh || (p2OrderH[base + j] === hh && p2Order[base + j] > mi))) {
      p2Order[base + j + 1] = p2Order[base + j];
      p2OrderH[base + j + 1] = p2OrderH[base + j];
      p2Succ[(base + j + 1) * 3] = p2Succ[(base + j) * 3];
      p2Succ[(base + j + 1) * 3 + 1] = p2Succ[(base + j) * 3 + 1];
      p2Succ[(base + j + 1) * 3 + 2] = p2Succ[(base + j) * 3 + 2];
      j--;
    }
    p2Order[base + j + 1] = mi;
    p2OrderH[base + j + 1] = hh;
    p2Succ[(base + j + 1) * 3] = sc;
    p2Succ[(base + j + 1) * 3 + 1] = su;
    p2Succ[(base + j + 1) * 3 + 2] = ss;
  }
  for (let i = 0; i < cnt; i++) {
    const mi = p2Order[base + i];
    const m = PHASE2_MOVES[mi];
    const face = (m / 3) | 0;
    p2Moves[depth] = m;
    if (phase2Solve(p2Succ[(base + i) * 3], p2Succ[(base + i) * 3 + 1], p2Succ[(base + i) * 3 + 2], depth + 1, bound, face)) return true;
    if (budgetHit) return false;
  }
  return false;
}

// Enumerasi phase-1 (dipakai solveFallback): memanggil onGoal(depth) untuk tiap
// keadaan G1 yang dicapai tepat pada `bound` move.
function phase1Enum(twist, flip, slice, depth, bound, prevFace, onGoal) {
  if (budgetHit) return;
  nodes++;
  if (nodes > nodeBudget) { budgetHit = true; return; }
  if (twist === 0 && flip === 0 && slice === 0) {
    if (depth === bound) onGoal(depth);
    return;
  }
  if (depth === bound) return;
  if (depth + h1(twist, flip, slice) > bound) return;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (prevFace >= 0 && face % 3 === prevFace % 3 && face < prevFace) continue;
    p1Moves[depth] = m;
    phase1Enum(twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m], depth + 1, bound, face, onGoal);
    if (budgetHit) return;
  }
}

// Gabungkan move wajah-sama berurutan (juga di perbatasan fase) sampai stabil.
function mergeMoves(moves) {
  const out = [];
  for (const m of moves) {
    const face = (m / 3) | 0, power = m % 3;
    if (out.length > 0) {
      const last = out[out.length - 1];
      if (((last / 3) | 0) === face) {
        const total = (last % 3) + 1 + power + 1;
        out.pop();
        if (total % 4 !== 0) out.push(face * 3 + (total % 4) - 1);
        continue;
      }
    }
    out.push(m);
  }
  return out;
}

// Phase-1 IDA* solusi pertama: DFS depth-limited yang berhenti pada keadaan G1
// pertama yang dicapai (depth <= bound) dan mengembalikan depth-nya, atau -1
// bila tidak ada G1 dalam bound. Move dicatat di p1Moves. Node dihitung ke
// budget bersama.
function phase1First(twist, flip, slice, depth, bound, prevFace) {
  if (budgetHit) return -1;
  nodes++;
  if (nodes > nodeBudget) { budgetHit = true; return -1; }
  if (twist === 0 && flip === 0 && slice === 0) return depth;
  if (depth === bound) return -1;
  if (depth + h1(twist, flip, slice) > bound) return -1;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (prevFace >= 0 && face % 3 === prevFace % 3 && face < prevFace) continue;
    p1Moves[depth] = m;
    const found = phase1First(twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m], depth + 1, bound, face);
    if (found >= 0) return found;
    if (budgetHit) return -1;
  }
  return -1;
}

// Solusi pertama cepat untuk satu view: phase-1 IDA* (bound naik dari h1(start))
// ke G1 pertama, lalu phase-2 IDA* (bound naik dari h2) dari endpoint itu.
// Semua node dihitung ke budget bersama (bukan allowance terpisah), sehingga
// bestLen awal ~19-22 didapat dalam milidetik dan selalu ada solusi selama
// budget belum habis. Mengembalikan solusi gabungan (sudah mergeMoves) atau
// null bila budget bersama habis.
function solveFirst(cubie) {
  const t0 = getTwist(cubie), f0 = getFlip(cubie), s0 = getSlice(cubie);
  for (let d1 = h1(t0, f0, s0); d1 <= 12 && !budgetHit; d1++) {
    const depth = phase1First(t0, f0, s0, 0, d1, -1);
    if (depth < 0) continue;
    const mid = applyMoves(cubie, p1Moves, depth);
    const c2 = getCornerPerm(mid), u2 = getUDEdgePerm(mid), s2 = getSlicePerm(mid);
    const prevFace = depth > 0 ? (p1Moves[depth - 1] / 3) | 0 : -1;
    const p1Copy = Array.from(p1Moves.subarray(0, depth));
    for (let b2 = h2(c2, u2, s2); b2 <= 18 && !budgetHit; b2++) {
      if (phase2Solve(c2, u2, s2, 0, b2, prevFace)) {
        return mergeMoves(p1Copy.concat(Array.from(p2Moves.subarray(0, p2Len))));
      }
    }
    if (budgetHit) return null;
    // Phase-2 tidak selesai dalam 18 move (seharusnya tidak terjadi untuk
    // keadaan G1 valid): coba kedalaman phase-1 berikutnya.
  }
  return null;
}

// Perbaikan untuk satu view dengan iterasi kedalaman phase-1 naik: untuk tiap
// d1 mulai dari h1(start), DFS phase-1 mencari jalur tepat d1 move yang
// berakhir di G1 (jalur boleh masuk G1 lebih awal, keluar, lalu masuk lagi —
// node G1 sebelum d1 tidak menghentikan DFS), dan tiap endpoint G1 langsung
// dicoba phase-2 dengan bound bestLen - d1 - 1 (perbaikan ketat). Tiap attempt
// phase-2 dibatasi ATTEMPT_CAP node dari budget bersama agar satu endpoint
// buruk tidak menghabiskan seluruh budget; cap attempt yang terlampaui tidak
// dianggap budget global habis. Mengembalikan solusi terbaik yang ditemukan
// (panjang < bestLen awal) atau null bila tidak ada perbaikan.
function improveView2(cubie, bestLen) {
  const ATTEMPT_CAP = 1500000;
  const t0 = getTwist(cubie), f0 = getFlip(cubie), s0 = getSlice(cubie);
  const lb = h1(t0, f0, s0);
  let best = null;
  let curBestLen = bestLen;
  let d1 = lb;
  const phase1DFS = (twist, flip, slice, depth, prevFace) => {
    if (budgetHit) return;
    if (d1 >= curBestLen) return;
    nodes++;
    if (nodes > nodeBudget) { budgetHit = true; return; }
    if (depth + h1(twist, flip, slice) > d1) return;
    if (depth === d1) {
      if (twist === 0 && flip === 0 && slice === 0) {
        const mid = applyMoves(cubie, p1Moves, d1);
        const c2 = getCornerPerm(mid), u2 = getUDEdgePerm(mid), s2 = getSlicePerm(mid);
        if (d1 + h2(c2, u2, s2) < curBestLen) {
          const saved = nodeBudget;
          nodeBudget = Math.min(saved, nodes + ATTEMPT_CAP);
          const ok = phase2Solve(c2, u2, s2, 0, curBestLen - d1 - 1, prevFace);
          nodeBudget = saved;
          if (budgetHit && nodes <= saved) budgetHit = false;
          if (ok) {
            const cand = mergeMoves(Array.from(p1Moves.subarray(0, d1)).concat(Array.from(p2Moves.subarray(0, p2Len))));
            if (cand.length < curBestLen) {
              curBestLen = cand.length;
              best = cand;
            }
          }
        }
      }
      return;
    }
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (prevFace >= 0 && face % 3 === prevFace % 3 && face < prevFace) continue;
      p1Moves[depth] = m;
      phase1DFS(twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m], depth + 1, face);
      if (budgetHit) return;
      if (d1 >= curBestLen) return;
    }
  };
  for (d1 = lb; d1 < curBestLen && !budgetHit; d1++) {
    phase1DFS(t0, f0, s0, 0, -1);
  }
  return best;
}

// Fallback paranoia: two-phase solusi pertama klasik (IDA* phase-1 ke G1, lalu
// IDA* phase-2), dengan allowance node sendiri yang besar tapi terbatas. Hampir
// tidak pernah terpakai karena solveFirst menemukan solusi pertamanya jauh
// sebelum budget habis.
function solveFallback(cubie) {
  const savedBudget = nodeBudget;
  const savedNodes = nodes;
  nodeBudget = 60000000;
  nodes = 0;
  budgetHit = false;
  const t0 = getTwist(cubie), f0 = getFlip(cubie), s0 = getSlice(cubie);
  let result = null;
  for (let d1 = h1(t0, f0, s0); d1 <= 12 && result === null && !budgetHit; d1++) {
    phase1Enum(t0, f0, s0, 0, d1, -1, (depth) => {
      if (result !== null) return;
      const mid = applyMoves(cubie, p1Moves, depth);
      const c2 = getCornerPerm(mid), u2 = getUDEdgePerm(mid), s2 = getSlicePerm(mid);
      const prevFace = depth > 0 ? (p1Moves[depth - 1] / 3) | 0 : -1;
      const p1Copy = Array.from(p1Moves.subarray(0, depth));
      for (let b2 = h2(c2, u2, s2); b2 <= 18 && !budgetHit; b2++) {
        if (phase2Solve(c2, u2, s2, 0, b2, prevFace)) {
          result = mergeMoves(p1Copy.concat(Array.from(p2Moves.subarray(0, p2Len))));
          return;
        }
      }
    });
  }
  nodes = savedNodes;
  nodeBudget = savedBudget;
  budgetHit = false;
  return result;
}

function invertMoves(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i], face = (m / 3) | 0, power = m % 3;
    out.push(face * 3 + (power === 1 ? 1 : 2 - power));
  }
  return out;
}

// Rotasi kubus utuh sumbu x dan z sebagai tabel cubie. Konjugasi kubus olehnya
// (R^-1 * C * R) memberi kubus fisik yang sama dalam frame terotasi — keadaan
// cubie valid yang subgrup dua fasenya adalah sumbu lain. Menyelesaikan kubus
// terkonjugasi lalu memetakan wajah tiap move lewat permutasi wajah invers
// memberi solusi kubus asli.
const ROT_X = { cp: [4, 5, 1, 0, 7, 6, 2, 3], co: [2, 1, 2, 1, 1, 2, 1, 2], ep: [8, 5, 9, 1, 11, 7, 10, 3, 4, 6, 2, 0], eo: [0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0] };
const ROT_Z = { cp: [1, 5, 6, 2, 0, 4, 7, 3], co: [1, 2, 1, 2, 2, 1, 2, 1], ep: [2, 9, 6, 10, 0, 8, 4, 11, 1, 5, 7, 3], eo: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] };
// Ke mana tiap wajah pergi di bawah rotasi (urutan U R F D L B); move dipetakan balik lewat inversnya.
const FACE_ROT_X = [5, 1, 0, 2, 4, 3];
const FACE_ROT_Z = [1, 3, 2, 4, 0, 5];
const invFaceMap = (fm) => { const inv = []; fm.forEach((v, i) => { inv[v] = i; }); return inv; };
const asCubie = (t) => ({ cp: Int8Array.from(t.cp), co: Int8Array.from(t.co), ep: Int8Array.from(t.ep), eo: Int8Array.from(t.eo) });
const AXES = [
  { rot: asCubie(ROT_X), inv: invertCubie(asCubie(ROT_X)), back: invFaceMap(FACE_ROT_X) },
  { rot: asCubie(ROT_Z), inv: invertCubie(asCubie(ROT_Z)), back: invFaceMap(FACE_ROT_Z) },
];

// Multi-view dengan satu budget node bersama per kubus: asli, invers, konjugasi
// rotasi X, konjugasi rotasi Z. Per view: solveFirst memberi solusi awal cepat,
// lalu improveView2 mencari perbaikan yang mengalahkan best saat ini.
// Berhenti lebih awal bila solusi terbaik <= 15 atau budget habis.
function solve(cubie) {
  if (isSolved(cubie)) return [];
  nodes = 0;
  nodeBudget = NODE_BUDGET_PER_CUBE;
  budgetHit = false;
  let best = null;
  const consider = (viewCubie, mapBack) => {
    if (budgetHit) return;
    if (best !== null && best.length <= 15) return;
    const first = solveFirst(viewCubie);
    if (first !== null) {
      const cand = mapBack(first);
      if (best === null || cand.length < best.length) best = cand;
    }
    if (budgetHit || best === null || best.length <= 15) return;
    const imp = improveView2(viewCubie, best.length);
    if (imp !== null) {
      const cand = mapBack(imp);
      if (cand.length < best.length) best = cand;
    }
  };
  consider(cubie, (s) => s);
  if (!budgetHit && (best === null || best.length > 15)) {
    consider(invertCubie(cubie), (s) => invertMoves(s));
  }
  for (const axis of AXES) {
    if (budgetHit || (best !== null && best.length <= 15)) break;
    const rc = multiply(multiply(axis.inv, cubie), axis.rot);
    consider(rc, (s) => mergeMoves(s.map((m) => axis.back[(m / 3) | 0] * 3 + (m % 3))));
  }
  if (best === null) best = solveFallback(cubie);
  return best ?? [];
}

// ----------------------------------------------------------------------- IO
const FACES = 'URFDLB';
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  const cubie = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  const moves = cubie === null ? [] : solve(cubie);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
