import { Vector3 } from 'three';
import type { Skeleton } from './kinematics';

/**
 * A rough body: blobs of flesh fixed to bones, melted into one skin.
 * Positions are in the standing pose (metres; +x forward, +y up, +z the hippo's right). z > 0 entries marked `pair` are mirrored.
 */
type P = [x: number, y: number, z: number];
interface Blob { bone: string; a: P; ra: number; b: P; rb: number }
const FLESH: [bone: string, a: P, ra: number, b?: P | null, rb?: number][] = [
  // barrel
  ['pelvis', [0.02, 0.9, 0], 0.3], ['L4', [0.2, 0.86, 0], 0.37], ['L2', [0.34, 0.83, 0], 0.4], ['T15', [0.48, 0.81, 0], 0.415], ['T13', [0.6, 0.8, 0], 0.425], ['T11', [0.72, 0.8, 0], 0.43], ['T9', [0.84, 0.81, 0], 0.43],
  ['T7', [0.96, 0.83, 0], 0.42], ['T5', [1.08, 0.86, 0], 0.4], ['T3', [1.2, 0.9, 0], 0.36], ['T1', [1.32, 0.94, 0], 0.31], ['T1', [1.36, 0.82, 0], 0.22],
  // along the spine
  ['pelvis', [0.08, 1.02, 0], 0.17], ['L4', [0.22, 1.08, 0], 0.15], ['L2', [0.35, 1.1, 0], 0.14], ['T15', [0.48, 1.13, 0], 0.14], ['T13', [0.6, 1.15, 0], 0.14], ['T11', [0.72, 1.17, 0], 0.14], ['T9', [0.84, 1.19, 0], 0.14], ['T7', [0.96, 1.2, 0], 0.14], ['T5', [1.08, 1.2, 0], 0.14], ['T3', [1.2, 1.19, 0], 0.16], ['T1', [1.33, 1.13, 0], 0.16],
  // neck and head
  ['C6', [1.43, 0.97, 0], 0.27], ['C4', [1.53, 0.97, 0], 0.255], ['C2_axis', [1.64, 0.97, 0], 0.235],
  ['skull', [1.8, 1.0, 0], 0.19, [2.0, 0.99, 0], 0.17], ['skull', [2.0, 0.97, 0], 0.16, [2.24, 0.9, 0], 0.15], ['skull', [1.86, 0.84, 0], 0.13, [2.24, 0.8, 0], 0.12], ['skull', [2.29, 0.89, 0], 0.16],
];
const PAIRS: typeof FLESH = [
  ['pelvis', [-0.04, 0.92, 0.12], 0.23], ['pelvis', [-0.18, 0.93, 0.09], 0.14], ['pelvis', [0.14, 0.99, 0.17], 0.2], ['pelvis', [0.24, 1.07, 0.29], 0.1], ['pelvis', [-0.26, 0.82, 0.09], 0.07], ['radius_ulna_R', [1.05, 0.55, 0.35], 0.065], ['skull', [2.12, 0.79, 0.13], 0.075],
  ['scapula_R', [1.22, 1.02, 0.2], 0.14, [1.32, 0.8, 0.24], 0.16],
  ['skull', [1.9, 0.86, 0.12], 0.13], ['skull', [2.28, 0.87, 0.1], 0.155], ['skull', [2.32, 0.95, 0.09], 0.11], ['skull', [1.99, 1.13, 0.11], 0.055], ['skull', [2.36, 1.04, 0.07], 0.035], ['skull', [1.79, 1.15, 0.13], 0.03, [1.77, 1.24, 0.17], 0.035],
  ['femur_R', [0.02, 0.84, 0.17], 0.2, [0.16, 0.58, 0.26], 0.15], ['tibia_fibula_R', [0.16, 0.53, 0.27], 0.14, [0.07, 0.26, 0.21], 0.105],
  ['ankle_R', [0.06, 0.2, 0.21], 0.1, [0.12, 0.09, 0.215], 0.1],
  ['humerus_R', [1.32, 0.74, 0.26], 0.17, [1.19, 0.54, 0.31], 0.14], ['radius_ulna_R', [1.17, 0.5, 0.31], 0.135, [1.13, 0.24, 0.22], 0.1], ['wrist_R', [1.12, 0.2, 0.215], 0.095, [1.16, 0.09, 0.22], 0.098],
];
const MELT = 0.028, STEP = 0.02; // how softly blobs run together, and the grid size

function blobs(sk: Skeleton): Blob[] {
  const out: Blob[] = [], add = (f: (typeof FLESH)[number], left: boolean) => {
    const flip = (p: P): P => (left ? [p[0], p[1], -p[2]] : p), a = flip(f[1]), b = f[3] ? flip(f[3]) : a;
    out.push({ bone: left ? f[0].replace(/_R$/, '_L') : f[0], a, ra: f[2], b, rb: f[4] ?? f[2] });
  };
  for (const f of FLESH) add(f, false);
  for (const f of PAIRS) { add(f, false); add(f, true); }
  const rest = (n: string) => sk.bones[sk.index.get(n)!].rest;
  for (let i = 1; i < 14; i++) out.push({ bone: `Ca${i}`, a: rest(`Ca${i}`), ra: 0.078 - 0.004 * i, b: rest(`Ca${i + 1}`), rb: 0.074 - 0.004 * i });
  for (const s of ['R', 'L']) for (const foot of ['fore', 'hind']) for (let t = 2; t <= 5; t++) for (let k = 1; k <= 3; k++) {
    const n = `${foot}_toe${t}_phalanx`, p = rest(`${n}${k}_${s}`), q = k < 3 ? rest(`${n}${k + 1}_${s}`) : ([p[0] + 0.022, p[1], p[2]] as P);
    out.push({ bone: `${n}${k}_${s}`, a: [p[0], Math.max(p[1], 0.03), p[2]], ra: 0.033, b: [q[0], Math.max(q[1], 0.026), q[2]], rb: 0.028 });
  }
  return out;
}

/** Blobs carried along by the bones of whatever pose `sk` is in. */
function carried(sk: Skeleton, all: Blob[]): Blob[] {
  const v = new Vector3(), go = (bone: string, p: P): P => { const i = sk.index.get(bone)!, r = sk.bones[i].rest; return v.set(p[0] - r[0], p[1] - r[1], p[2] - r[2]).applyMatrix4(sk.world[i]).toArray() as P; };
  return all.map((b) => ({ ...b, a: go(b.bone, b.a), b: go(b.bone, b.b) }));
}

/** Signed distance to a capsule with a different radius at each end. */
function distance(b: Blob, x: number, y: number, z: number) {
  const dx = b.b[0] - b.a[0], dy = b.b[1] - b.a[1], dz = b.b[2] - b.a[2], px = x - b.a[0], py = y - b.a[1], pz = z - b.a[2], l = dx * dx + dy * dy + dz * dz;
  const t = l ? Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / l)) : 0;
  return Math.hypot(px - t * dx, py - t * dy, pz - t * dz) - b.ra - t * (b.rb - b.ra);
}

export interface Surface { position: Float32Array; index: Uint32Array }
interface Grid { n: P; o: P; f: Float32Array; step: number }
function melt(all: Blob[], floor: number, step: number): Grid {
  const lo: P = [Infinity, Infinity, Infinity], hi: P = [-Infinity, -Infinity, -Infinity], pad = 0.1;
  for (const b of all) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.a[k] - b.ra - pad, b.b[k] - b.rb - pad); hi[k] = Math.max(hi[k], b.a[k] + b.ra + pad, b.b[k] + b.rb + pad); }
  const n = lo.map((v, k) => Math.ceil((hi[k] - v) / step) + 1) as P, f = new Float32Array(n[0] * n[1] * n[2]);
  for (const b of all) {
    const from = [0, 1, 2].map((k) => Math.max(0, Math.floor((Math.min(b.a[k] - b.ra, b.b[k] - b.rb) - 0.12 - lo[k]) / step))), to = [0, 1, 2].map((k) => Math.min(n[k] - 1, Math.ceil((Math.max(b.a[k] + b.ra, b.b[k] + b.rb) + 0.12 - lo[k]) / step)));
    for (let k = from[2]; k <= to[2]; k++) for (let j = from[1]; j <= to[1]; j++) for (let i = from[0]; i <= to[0]; i++) f[i + n[0] * (j + n[1] * k)] += Math.exp(-distance(b, lo[0] + i * step, lo[1] + j * step, lo[2] + k * step) / MELT);
  }
  for (let c = 0, k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++, c++) f[c] = Math.max(-MELT * Math.log(f[c] + 1e-9), floor - (lo[1] + j * step));
  return { n, o: lo, f, step };
}
/** Surface nets: one vertex per cell the skin passes through. */
function skinOf({ n, o, f, step: size }: Grid): Surface {
  const at = new Int32Array(f.length).fill(-1), pos: number[] = [], index: number[] = [], step = [1, n[0], n[0] * n[1]];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const c = i + n[0] * (j + n[1] * k); let x = 0, y = 0, z = 0, m = 0;
    for (let e = 0; e < 12; e++) {
      const ax = e >> 2, u = (ax + 1) % 3, w = (ax + 2) % 3, s = [0, 0, 0]; s[u] = e & 1; s[w] = (e >> 1) & 1;
      const p = c + s[0] * step[0] + s[1] * step[1] + s[2] * step[2], A = f[p], B = f[p + step[ax]];
      if (A < 0 === B < 0) continue;
      s[ax] = A / (A - B); x += s[0]; y += s[1]; z += s[2]; m++;
    }
    if (!m) continue;
    at[c] = pos.length / 3; pos.push(o[0] + (i + x / m) * size, o[1] + (j + y / m) * size, o[2] + (k + z / m) * size);
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const c = i + n[0] * (j + n[1] * k);
    for (let ax = 0; ax < 3; ax++) {
      const A = f[c] < 0, B = f[c + step[ax]] < 0; if (A === B) continue;
      const u = step[(ax + 1) % 3], w = step[(ax + 2) % 3], q = [at[c], at[c - u], at[c - u - w], at[c - w]];
      if (A) index.push(q[0], q[1], q[2], q[0], q[2], q[3]); else index.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  }
  return { position: Float32Array.from(pos), index: Uint32Array.from(index) };
}

/** The skin in the current pose, squashed flat where it meets the floor. A bigger `step` is quicker and coarser. */
export const growSkin = (sk: Skeleton, floor: number, step = STEP): Surface => skinOf(melt(carried(sk, blobs(sk)), floor, step));

export interface Lump { bone: number; share: number; at: Vector3 } // share of the body's weight, centred at a point fixed to a bone
/** Weigh the standing body, taking flesh as equally heavy throughout: each bit counts towards the bone whose flesh is nearest. */
export function weighFlesh(sk: Skeleton): Lump[] {
  const all = blobs(sk), step = 0.04, { n, o, f } = melt(all, 0, step), sums = new Map<number, [number, Vector3]>(), p = new Vector3(); let total = 0;
  for (let c = 0, k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++, c++) {
    if (f[c] > 0) continue;
    p.set(o[0] + i * step, o[1] + j * step, o[2] + k * step);
    let near = Infinity, bone = '';
    for (const b of all) { const d = distance(b, p.x, p.y, p.z); if (d < near) { near = d; bone = b.bone; } }
    const id = sk.index.get(bone)!, s = sums.get(id) ?? [0, new Vector3()];
    s[0]++; s[1].add(p); sums.set(id, s); total++;
  }
  return [...sums].map(([bone, [count, sum]]) => ({ bone, share: count / total, at: sum.divideScalar(count).sub(new Vector3(...sk.bones[bone].rest)) }));
}
/** Measures how far points lie outside the skin of the current pose (negative inside). */
export function skinGauge(sk: Skeleton) {
  const all = carried(sk, blobs(sk));
  return (x: number, y: number, z: number) => -MELT * Math.log(all.reduce((t, b) => t + Math.exp(-distance(b, x, y, z) / MELT), 0));
}
