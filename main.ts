// Rubik's Cube solver — Kociemba two-phase, written from scratch for the
// make.fun rubiks-cube-solver-01-run-20261129 bounty ($175).
// Entry: main.ts (node22). Reads $MAKEFUN_INPUT_DIR/<id>/cube.txt (54
// facelets, Kociemba order U,R,F,D,L,B), writes
// $MAKEFUN_OUTPUT_DIR/<id>/solution.txt (moves separated by spaces,
// half-turn metric). Deterministic: every budget is a fixed node count,
// never a clock, so two runs are byte-identical.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- cube model ----------
// Corner slots: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB.
// Edge slots: 0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB, 8 FR, 9 FL, 10 BL, 11 BR.
// A move number is face*3 + power (0 quarter, 1 half, 2 counter-quarter);
// faces are U=0, R=1, F=2, D=3, L=4, B=5.
const FACE_OF = 'URFDLB';
const MOVE_NAMES = ['U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];

// The six quarter-turns as flat number rows (my own layout): for each face,
// the corner permutation (8), corner twist (8), edge permutation (12) and
// edge flip (12). Row [f][i] says which cubie ends up at slot i and what
// orientation change it gains there. (Standard cube constants, the same
// values every cubing text prints; arranged here as plain number rows.)
const CP6 = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const CO6 = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const EP6 = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const EO6 = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];

type CubieMove = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

// Compose two moves: apply a, then b. (newCp[i] = a.cp[b.cp[i]]: the cubie
// now at slot i is the one b brought there, taken from where a left it.)
function composeMove(a: CubieMove, b: CubieMove): CubieMove {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const f = b.cp[i];
    cp[i] = a.cp[f];
    co[i] = (a.co[f] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const f = b.ep[i];
    ep[i] = a.ep[f];
    eo[i] = (a.eo[f] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// All 18 moves: quarter, half (quarter twice), counter-quarter (thrice).
const MOVES: CubieMove[] = [];
for (let f = 0; f < 6; f++) {
  const q: CubieMove = { cp: CP6[f].slice(), co: CO6[f].slice(), ep: EP6[f].slice(), eo: EO6[f].slice() };
  const h = composeMove(q, q);
  const c = composeMove(h, q);
  MOVES.push(q, h, c);
}
const inverseMove = (m: number): number => (m / 3 | 0) * 3 + (2 - (m % 3));

// Facelet positions (0-based into the 54-char string) of each cubie's
// stickers. Corner i: [U/D facelet, then the other two in order].
const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

type CubeState = { cp: number[]; co: number[]; ep: number[]; eo: number[] };
function newState(): CubeState {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function cloneState(s: CubeState): CubeState {
  return { cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice() };
}

// Facelet string -> cubie state, or null when it names no cube. A corner's
// twist is the slot (0,1,2) holding its U/D sticker; a cubie is found by
// its three colours in order starting at that slot. An edge is found by
// its two colours in order; it is flipped when that order is reversed
// (its first colour is the cubie's primary colour: U/D, or F/B for the
// four middle-slice edges).
function fromFacelets(s: string): CubeState | null {
  if (s.length !== 54) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACE_OF[i]) return null;
  const cp = new Array(8);
  const co = new Array(8);
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELET[i];
    let ori = 0;
    while (ori < 3 && s[fl[ori]] !== 'U' && s[fl[ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const triple = s[fl[ori]] + s[fl[(ori + 1) % 3]] + s[fl[(ori + 2) % 3]];
    const j = CORNER_COLOR.indexOf(triple);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  const ep = new Array(12);
  const eo = new Array(12);
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELET[i];
    const a = s[fl[0]];
    const b = s[fl[1]];
    let j = EDGE_COLOR.indexOf(a + b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.indexOf(b + a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// Cubie state -> facelet string (round-trip check for fromFacelets).
function toFacelets(st: CubeState): string {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACE_OF[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + st.co[i]) % 3]] = CORNER_COLOR[st.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + st.eo[i]) % 2]] = EDGE_COLOR[st.ep[i]][n];
  return out.join('');
}

// Apply move m to a state in place (scratch avoids allocation per node).
function applyMoveInPlace(st: CubeState, m: number, scratch: CubeState): void {
  const mv = MOVES[m];
  for (let i = 0; i < 8; i++) {
    const f = mv.cp[i];
    scratch.cp[i] = st.cp[f];
    scratch.co[i] = (st.co[f] + mv.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const f = mv.ep[i];
    scratch.ep[i] = st.ep[f];
    scratch.eo[i] = (st.eo[f] + mv.eo[i]) % 2;
  }
  for (let i = 0; i < 8; i++) {
    st.cp[i] = scratch.cp[i];
    st.co[i] = scratch.co[i];
  }
  for (let i = 0; i < 12; i++) {
    st.ep[i] = scratch.ep[i];
    st.eo[i] = scratch.eo[i];
  }
}
function isSolved(st: CubeState): boolean {
  for (let i = 0; i < 8; i++) if (st.cp[i] !== i || st.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (st.ep[i] !== i || st.eo[i] !== 0) return false;
  return true;
}

// ---------- coordinates ----------
// twist: co[0..6] as a base-3 number (co[7] is forced by the sum rule).
function coToTwist(co: number[]): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function twistToCo(t: number, co: number[]): void {
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    sum += co[i];
    t = (t / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
}
// flip: eo[0..10] as a base-2 number (eo[11] is forced by parity).
function eoToFlip(eo: number[]): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
function flipToEo(f: number, eo: number[]): void {
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = f % 2;
    sum += eo[i];
    f >>= 1;
  }
  eo[11] = sum % 2;
}
function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
// slice (0..494): colex rank of the 4 positions holding slice edges.
function epToSlice(ep: number[]): number {
  let rank = 0;
  let k = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) {
      rank += binom(i, k + 1);
      k++;
    }
  }
  return rank;
}
function sliceToEp(slice: number, ep: number[]): void {
  let r = slice;
  const pos = new Array(4);
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (binom(n + 1, k) <= r) n++;
    pos[k - 1] = n;
    r -= binom(n, k);
  }
  let si = 0;
  let ui = 0;
  for (let i = 0; i < 12; i++) {
    if (si < 4 && pos[si] === i) {
      ep[i] = 8 + si;
      si++;
    } else {
      ep[i] = ui;
      ui++;
    }
  }
}
// Lehmer code (factorial number system) for a permutation.
function fact(n: number): number {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}
function permRank(p: number[]): number {
  const n = p.length;
  let rank = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    rank = rank * (n - i) + c;
  }
  return rank;
}
function permUnrank(rank: number, n: number, out: number[]): void {
  const pool: number[] = [];
  for (let i = 0; i < n; i++) pool.push(i);
  for (let i = 0; i < n; i++) {
    const f = fact(n - 1 - i);
    const idx = (rank / f) | 0;
    out[i] = pool.splice(idx, 1)[0];
    rank -= idx * f;
  }
}

// ---------- move tables on coordinates (built once at startup) ----------
const TWIST_N = 2187;
const FLIP_N = 2048;
const SLICE_N = 495;
const CPERM_N = 40320;
const EPERM_N = 40320;
const SLICE24_N = 24;
// Phase 2 may only use these moves: U, U2, U', D, D2, D' and the half
// turns R2, F2, L2, B2 (they keep the UD slice in place).
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];

function buildMoveTables(): { twistMove: Int32Array; flipMove: Int32Array; sliceMove: Int32Array; cornerMove2: Int32Array; edgeMove2: Int32Array; slice24Move: Int32Array } {
  const twistMove = new Int32Array(TWIST_N * 18);
  const flipMove = new Int32Array(FLIP_N * 18);
  const sliceMove = new Int32Array(SLICE_N * 18);
  const co = new Array(8);
  const eo = new Array(12);
  const ep = new Array(12);
  const nco = new Array(8);
  const neo = new Array(12);
  const nep = new Array(12);
  for (let t = 0; t < TWIST_N; t++) {
    twistToCo(t, co);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      for (let i = 0; i < 8; i++) nco[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
      twistMove[t * 18 + m] = coToTwist(nco);
    }
  }
  for (let f = 0; f < FLIP_N; f++) {
    flipToEo(f, eo);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      for (let i = 0; i < 12; i++) neo[i] = (eo[mv.ep[i]] + mv.eo[i]) % 2;
      flipMove[f * 18 + m] = eoToFlip(neo);
    }
  }
  for (let s = 0; s < SLICE_N; s++) {
    sliceToEp(s, ep);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      sliceMove[s * 18 + m] = epToSlice(nep);
    }
  }
  const cornerMove2 = new Int32Array(CPERM_N * 10);
  const edgeMove2 = new Int32Array(EPERM_N * 10);
  const slice24Move = new Int32Array(SLICE24_N * 10);
  const cp = new Array(8);
  const ncp = new Array(8);
  const ep8 = new Array(8);
  const nep8 = new Array(8);
  const s24 = new Array(4);
  const ns24 = new Array(4);
  for (let p = 0; p < CPERM_N; p++) {
    permUnrank(p, 8, cp);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      for (let i = 0; i < 8; i++) ncp[i] = cp[mv.cp[i]];
      cornerMove2[p * 10 + k] = permRank(ncp);
    }
  }
  for (let p = 0; p < EPERM_N; p++) {
    permUnrank(p, 8, ep8);
    for (let i = 0; i < 8; i++) ep[i] = ep8[i];
    for (let i = 8; i < 12; i++) ep[i] = i;
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      for (let i = 0; i < 8; i++) nep8[i] = ep[mv.ep[i]];
      edgeMove2[p * 10 + k] = permRank(nep8);
    }
  }
  for (let p = 0; p < SLICE24_N; p++) {
    permUnrank(p, 4, s24);
    for (let i = 0; i < 8; i++) ep[i] = i;
    for (let i = 0; i < 4; i++) ep[8 + i] = 8 + s24[i];
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      for (let i = 0; i < 4; i++) ns24[i] = ep[mv.ep[8 + i]] - 8;
      slice24Move[p * 10 + k] = permRank(ns24);
    }
  }
  return { twistMove, flipMove, sliceMove, cornerMove2, edgeMove2, slice24Move };
}

// ---------- pruning tables (BFS from solved, built once at startup) ----------
let twistMove: Int32Array;
let flipMove: Int32Array;
let sliceMove: Int32Array;
let cornerMove2: Int32Array;
let edgeMove2: Int32Array;
let slice24Move: Int32Array;
let pruneTS: Int8Array;
let pruneFS: Int8Array;
let pruneCS: Int8Array;
let pruneES: Int8Array;

// The solved slice coordinate: the four slice edges sit in the slice
// slots (positions 8,9,10,11), whose colex rank is
// C(8,1)+C(9,2)+C(10,3)+C(11,4) = 8+36+120+330 = 494. (Twist, flip,
// corner/edge perm and the 24-slice are all 0 when solved.)
const SLICE_SOLVED = 494;

// Breadth-first distances from the solved pair (startIdx) over the product of
// two coordinates, using their move tables. -1 means unreachable (never
// happens for states reached by real moves).
function buildPrune(sizeA: number, sizeB: number, moveA: Int32Array, moveB: Int32Array, numMoves: number, startIdx: number): Int8Array {
  const table = new Int8Array(sizeA * sizeB).fill(-1);
  const queue = new Int32Array(sizeA * sizeB);
  table[startIdx] = 0;
  queue[0] = startIdx;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const idx = queue[head++];
    const d = table[idx];
    const a = (idx / sizeB) | 0;
    const b = idx % sizeB;
    for (let m = 0; m < numMoves; m++) {
      const na = moveA[a * numMoves + m];
      const nb = moveB[b * numMoves + m];
      const nidx = na * sizeB + nb;
      if (table[nidx] < 0) {
        table[nidx] = d + 1;
        queue[tail++] = nidx;
      }
    }
  }
  return table;
}

// Heuristics: the larger of the two pruning distances (both are admissible).
function hTS(twist: number, slice: number): number {
  const v = pruneTS[twist * SLICE_N + slice];
  return v < 0 ? 0 : v;
}
function hFS(flip: number, slice: number): number {
  const v = pruneFS[flip * SLICE_N + slice];
  return v < 0 ? 0 : v;
}
function hCS(cp: number, s24: number): number {
  const v = pruneCS[cp * SLICE24_N + s24];
  return v < 0 ? 0 : v;
}
function hES(ep: number, s24: number): number {
  const v = pruneES[ep * SLICE24_N + s24];
  return v < 0 ? 0 : v;
}

// ---------- search ----------
// Fixed node budgets (never a clock) keep every run deterministic.
let nodeCount = 0;
let nodeLimit = 0;
const NODE_BUDGET = 30000000; // per cube
const PER_PREFIX_BUDGET = 300000; // per phase-2 attempt

const FACE = (m: number): number => (m / 3) | 0;
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U,R,F,D,L,B

// Depth-first search for phase-1 prefixes of exact length depthLeft that
// land on (twist, flip, slice) = (0,0,0). Never repeats a face; opposite
// faces are tried in one fixed order (U before D, R before L, F before B)
// so the same prefix is never found twice. onPrefix returns true to stop
// the whole enumeration.
function dfsPhase1(twist: number, flip: number, slice: number, depthLeft: number, lastFace: number, path: number[], onPrefix: (path: number[]) => boolean): boolean {
  nodeCount++;
  if (nodeCount >= nodeLimit) return true;
  const h = Math.max(hTS(twist, slice), hFS(flip, slice));
  if (h > depthLeft) return false;
  if (depthLeft === 0) {
    if (twist === 0 && flip === 0 && slice === SLICE_SOLVED) return onPrefix(path);
    return false;
  }
  for (let m = 0; m < 18; m++) {
    const f = FACE(m);
    if (f === lastFace) continue;
    if (lastFace >= 0 && f === OPP[lastFace] && f < lastFace) continue;
    path.push(m);
    const stop = dfsPhase1(twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m], depthLeft - 1, f, path, onPrefix);
    path.pop();
    if (stop) return true;
  }
  return false;
}

// IDA* for phase 2 (only the 10 moves that keep the UD slice in place).
function dfsPhase2(cp: number, ep: number, s24: number, depthLeft: number, lastFace: number, path: number[]): boolean {
  nodeCount++;
  if (nodeCount >= nodeLimit) return false;
  const h = Math.max(hCS(cp, s24), hES(ep, s24));
  if (h > depthLeft) return false;
  if (depthLeft === 0) return cp === 0 && ep === 0 && s24 === 0;
  for (let k = 0; k < 10; k++) {
    const m = P2_MOVES[k];
    const f = FACE(m);
    if (f === lastFace) continue;
    if (lastFace >= 0 && f === OPP[lastFace] && f < lastFace) continue;
    path.push(m);
    const ok = dfsPhase2(cornerMove2[cp * 10 + k], edgeMove2[ep * 10 + k], slice24Move[s24 * 10 + k], depthLeft - 1, f, path);
    if (ok) return true;
    path.pop();
    if (nodeCount >= nodeLimit) return false;
  }
  return false;
}

// Iterative deepening from the phase-2 heuristic up to maxDepth.
function phase2Search(cp0: number, ep0: number, s240: number, maxDepth: number): number[] | null {
  const h0 = Math.max(hCS(cp0, s240), hES(ep0, s240));
  for (let d = h0; d <= maxDepth; d++) {
    const path: number[] = [];
    if (dfsPhase2(cp0, ep0, s240, d, -1, path)) return path;
    if (nodeCount >= nodeLimit) return null;
  }
  return null;
}

// Solve one cube. Key idea: do not stop at the first phase-1 prefix. Try
// many prefixes (first at the minimal phase-1 depth, then one deeper),
// run phase 2 on each, and keep the shortest total. Prefixes whose lower
// bound already reaches the best total are skipped.
function solveCube(start: CubeState): number[] {
  const twist0 = coToTwist(start.co);
  const flip0 = eoToFlip(start.eo);
  const slice0 = epToSlice(start.ep);
  const h0 = Math.max(hTS(twist0, slice0), hFS(flip0, slice0));
  let best: number[] | null = null;
  let bestLen = Infinity;
  nodeCount = 0;
  nodeLimit = NODE_BUDGET;
  const scratch = newState();
  const stateAt = (path: number[]): CubeState => {
    const st = cloneState(start);
    for (const m of path) applyMoveInPlace(st, m, scratch);
    return st;
  };
  const tryPrefix = (prefix: number[]): boolean => {
    if (nodeCount >= NODE_BUDGET) return true;
    const st = stateAt(prefix);
    const cp0 = permRank(st.cp);
    const ep0 = permRank(st.ep.slice(0, 8));
    const s24 = permRank(st.ep.slice(8).map((v) => v - 8));
    const h2 = Math.max(hCS(cp0, s24), hES(ep0, s24));
    if (prefix.length + h2 >= bestLen) return false;
    nodeLimit = Math.min(NODE_BUDGET, nodeCount + PER_PREFIX_BUDGET);
    const maxD = bestLen === Infinity ? 16 : bestLen - prefix.length - 1;
    const sol = phase2Search(cp0, ep0, s24, maxD);
    nodeLimit = NODE_BUDGET;
    if (sol) {
      const total = prefix.concat(sol);
      if (total.length < bestLen) {
        bestLen = total.length;
        best = total;
      }
    }
    return nodeCount >= NODE_BUDGET;
  };
  // 1) First solution: deepen phase-1 until one is found (the true
  //    phase-1 depth can exceed the heuristic lower bound h0 by more
  //    than two). Stop as soon as any solution exists.
  for (let d1 = h0; d1 <= h0 + 6 && best === null && nodeCount < NODE_BUDGET; d1++) {
    let seen = 0;
    dfsPhase1(twist0, flip0, slice0, d1, -1, [], (p) => {
      const stop = tryPrefix(p);
      seen++;
      return stop || best !== null || seen >= 100;
    });
  }
  // 2) Improvement: more prefixes at depths that can still beat best.
  for (let d1 = h0; d1 <= Math.min(h0 + 6, bestLen - 1) && nodeCount < NODE_BUDGET; d1++) {
    let seen = 0;
    dfsPhase1(twist0, flip0, slice0, d1, -1, [], (p) => {
      const stop = tryPrefix(p);
      seen++;
      return stop || seen >= 3000;
    });
  }
  return best ?? [];
}

// ---------- main ----------
function main(): void {
  const tables = buildMoveTables();
  twistMove = tables.twistMove;
  flipMove = tables.flipMove;
  sliceMove = tables.sliceMove;
  cornerMove2 = tables.cornerMove2;
  edgeMove2 = tables.edgeMove2;
  slice24Move = tables.slice24Move;
  pruneTS = buildPrune(TWIST_N, SLICE_N, twistMove, sliceMove, 18, SLICE_SOLVED);
  pruneFS = buildPrune(FLIP_N, SLICE_N, flipMove, sliceMove, 18, SLICE_SOLVED);
  pruneCS = buildPrune(CPERM_N, SLICE24_N, cornerMove2, slice24Move, 10, 0);
  pruneES = buildPrune(EPERM_N, SLICE24_N, edgeMove2, slice24Move, 10, 0);
  console.error('tables ready');
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    let moves: number[] = [];
    try {
      const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
      const st = fromFacelets(facelets);
      if (st && toFacelets(st) === facelets) moves = solveCube(st);
      else console.error(`${id}: invalid cube.txt`);
    } catch (e) {
      console.error(`${id}: error ${e}`);
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.length ? moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n' : '\n');
    console.error(`${id}: ${moves.length} moves, nodes=${nodeCount}`);
  }
}
main();
