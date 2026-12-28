import { Matrix4, Quaternion, Vector3 } from 'three';
import { Skeleton } from './kinematics';

/**
 * The body, grown afresh for every pose. Each part (trunk, head, limbs, tail) is a set of rounded shapes fixed to bones and melted together.
 * Parts join softly only near their own joint. Anywhere else they meet they press together and leave a crease.
 * Positions are in the standing pose (metres; +x forward, +y up, +z the hippo's right). Everything named `_R` is mirrored to the left.
 */
type P = [x: number, y: number, z: number];
type Shape = [bone: string, a: P, ra: number, b?: P | null, rb?: number, flat?: [axis: P, scale: number]]; // `flat` squeezes a shape along an axis
interface Part { name: string; melt: number; joint?: { bone: string; at: P; near: number; far: number; soft: number }; shapes: Shape[]; pairs?: Shape[] }

const TRUNK: Part = {
  name: 'trunk', melt: 0.03,
  shapes: [
    ['pelvis', [0.03, 0.88, 0], 0.265], ['L4', [0.2, 0.84, 0], 0.33], ['L2', [0.34, 0.81, 0], 0.37], ['T15', [0.48, 0.79, 0], 0.4], ['T13', [0.6, 0.77, 0], 0.42], ['T11', [0.72, 0.77, 0], 0.42], ['T9', [0.84, 0.78, 0], 0.42],
    ['T7', [0.96, 0.79, 0], 0.42], ['T5', [1.08, 0.81, 0], 0.408], ['T3', [1.2, 0.84, 0], 0.388], ['T1', [1.32, 0.88, 0], 0.35], ['T1', [1.42, 0.8, 0], 0.26],
    ['L4', [0.22, 1.1, 0], 0.12], ['L2', [0.35, 1.13, 0], 0.115], ['T15', [0.48, 1.16, 0], 0.115], ['T13', [0.6, 1.18, 0], 0.115], ['T11', [0.72, 1.2, 0], 0.115], ['T9', [0.84, 1.22, 0], 0.115], ['T7', [0.96, 1.23, 0], 0.115], ['T5', [1.08, 1.23, 0], 0.115], ['T3', [1.2, 1.22, 0], 0.115], ['T1', [1.33, 1.18, 0], 0.125], ['C7', [1.4, 1.13, 0], 0.125],
    ['C6', [1.43, 0.95, 0], 0.3], ['C4', [1.53, 0.95, 0], 0.285], ['C2_axis', [1.64, 0.96, 0], 0.245], ['C4', [1.54, 0.79, 0], 0.2], ['C2_axis', [1.67, 0.82, 0], 0.175],
  ],
  pairs: [['pelvis', [-0.1, 0.92, 0.13], 0.19], ['pelvis', [-0.2, 0.86, 0.09], 0.12], ['pelvis', [0.14, 1.0, 0.18], 0.17], ['pelvis', [0.22, 1.07, 0.275], 0.09], ['pelvis', [0.2, 1.0, 0.24], 0.13], ['pelvis', [0.08, 1.05, 0.05], 0.14],
    ...([['L4', 0.22], ['L3', 0.29], ['L2', 0.36], ['T15', 0.48], ['T13', 0.6], ['T11', 0.72], ['T9', 0.84], ['T7', 0.96], ['T5', 1.08]] as const).map(([bone, x]): Shape => [bone, [x, 1.08, 0.16], 0.15])],
};
const HEAD: Part = {
  name: 'head', melt: 0.014, joint: { bone: 'C1_atlas', at: [1.74, 0.98, 0], near: 0.22, far: 0.36, soft: 0.07 },
  shapes: [
    ['skull', [1.78, 1.04, 0], 0.17, [1.98, 1.05, 0], 0.115], ['skull', [1.98, 1.03, 0], 0.115, [2.3, 0.95, 0], 0.105], ['skull', [1.85, 0.86, 0], 0.14, [2.3, 0.8, 0], 0.09], ['skull', [2.41, 0.91, 0], 0.105], ['skull', [2.36, 0.775, 0.0], 0.078],
  ],
  pairs: [
    ['skull', [1.83, 0.88, 0.13], 0.135, [2.0, 0.87, 0.125], 0.1], ['skull', [1.85, 1.0, 0.13], 0.1, [2.02, 1.02, 0.14], 0.065], ['skull', [1.95, 0.8, 0.12], 0.09, [2.25, 0.78, 0.12], 0.08], ['skull', [2.36, 0.772, 0.06], 0.07], ['skull', [2.12, 0.93, 0.08], 0.085, [2.28, 0.92, 0.14], 0.105],
    ['skull', [2.34, 0.91, 0.145], 0.112], ['skull', [2.27, 0.875, 0.175], 0.08, [2.37, 0.86, 0.14], 0.08], ['skull', [2.385, 1.0, 0.08], 0.05],
    ['skull', [1.99, 1.07, 0.125], 0.075], ['skull', [2.0, 1.108, 0.138], 0.05], ['skull', [1.94, 1.1, 0.108], 0.085],
    ['skull', [1.81, 1.1, 0.135], 0.034, [1.805, 1.165, 0.165], 0.026], ['skull', [1.8, 1.19, 0.175], 0.044, [1.796, 1.22, 0.188], 0.043, [[0.75, 0.05, 0.66], 0.5]],
  ],
};
const ARM: Part = {
  name: 'arm', melt: 0.016, joint: { bone: 'scapula_R', at: [1.25, 0.93, 0.2], near: 0.25, far: 0.4, soft: 0.09 },
  shapes: [
    ['scapula_R', [1.19, 1.04, 0.21], 0.115, [1.32, 0.8, 0.25], 0.135], ['humerus_R', [1.33, 0.75, 0.27], 0.135, [1.19, 0.54, 0.31], 0.108], ['humerus_R', [1.22, 0.74, 0.27], 0.12, [1.1, 0.57, 0.32], 0.085],
    ['radius_ulna_R', [1.06, 0.565, 0.345], 0.05, [1.13, 0.45, 0.31], 0.08], ['radius_ulna_R', [1.165, 0.5, 0.315], 0.107, [1.13, 0.28, 0.23], 0.074],
    ['wrist_R', [1.12, 0.22, 0.225], 0.077], ['midwrist_R', [1.125, 0.17, 0.22], 0.076, [1.15, 0.1, 0.222], 0.073], ['midwrist_R', [1.12, 0.07, 0.225], 0.055],
  ],
};
const LEG: Part = {
  name: 'leg', melt: 0.018, joint: { bone: 'pelvis', at: [0.02, 0.84, 0.17], near: 0.24, far: 0.42, soft: 0.1 },
  shapes: [
    ['femur_R', [0.02, 0.84, 0.19], 0.175, [0.17, 0.59, 0.27], 0.12], ['femur_R', [-0.06, 0.78, 0.18], 0.13, [0.06, 0.58, 0.25], 0.09], ['tibia_fibula_R', [0.155, 0.53, 0.27], 0.118, [0.075, 0.3, 0.22], 0.077],
    ['tibia_fibula_R', [0.09, 0.48, 0.265], 0.09, [0.06, 0.34, 0.23], 0.068], ['ankle_R', [0.055, 0.23, 0.225], 0.077], ['ankle_R', [0.0, 0.225, 0.235], 0.05], ['ankle_R', [0.06, 0.17, 0.215], 0.075, [0.11, 0.095, 0.215], 0.073], ['ankle_R', [0.07, 0.065, 0.22], 0.05],
  ],
};

/** Shallow grooves cut into a part. `at` gives the distance from the groove's line in the standing pose; `gate` says where it applies. */
interface Groove { part: string; bone: string; depth: number; width: number; reach: [P, number]; at: (x: number, y: number, z: number) => number; gate?: (x: number, y: number, z: number) => number; lips?: boolean }
const step01 = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const plane = (o: P, n: P) => { const l = Math.hypot(...n); return (x: number, y: number, z: number) => ((x - o[0]) * n[0] + (y - o[1]) * n[1] + (z - o[2]) * n[2]) / l; };
const EYE: P = [2.012, 1.112, 0.172];
const lip = (x: number) => 0.802 + 0.012 * Math.sin((x - 2.1) * 11) + 0.5 * Math.max(0, 2.19 - x);
const GROOVES: Groove[] = [
  { part: 'head', bone: 'skull', depth: 0.018, width: 0.0085, reach: [[2.27, 0.84, 0], 0.32], at: (x, y) => y - lip(x), gate: (x) => step01(2.06, 2.12, x) },
  { part: 'head', bone: 'skull', depth: 0.009, width: 0.01, reach: [[2.44, 0.93, 0], 0.09], at: (_x, _y, z) => z, gate: (x) => step01(2.38, 2.44, x) },
  { part: 'trunk', bone: 'C3', depth: 0.016, width: 0.021, reach: [[1.6, 0.95, 0], 0.42], at: plane([1.6, 0.95, 0], [1, 0.28, 0]), gate: (_x, y) => 1 - 0.75 * step01(0.95, 1.15, y) },
  { part: 'trunk', bone: 'C5', depth: 0.018, width: 0.023, reach: [[1.49, 0.95, 0], 0.46], at: plane([1.49, 0.95, 0], [1, 0.22, 0]), gate: (_x, y) => 1 - 0.75 * step01(0.95, 1.2, y) },
  { part: 'arm', bone: 'radius_ulna_R', depth: 0.0045, width: 0.016, reach: [[1.13, 0.27, 0.23], 0.13], at: plane([1.13, 0.265, 0.23], [0.1, 1, 0]) },
  { part: 'leg', bone: 'tibia_fibula_R', depth: 0.0045, width: 0.016, reach: [[0.07, 0.28, 0.22], 0.14], at: plane([0.07, 0.275, 0.22], [0.25, 1, 0]) },
];
/** Optional touches, so that they can be compared. `bulge`: flesh swells beside a place where it is pressed. `rolls`: skin gathers on the inside of a bend. */
export interface Touches { bulge: boolean; rolls: boolean }
const PLAIN: Touches = { bulge: false, rolls: false };
/** Where the trunk can gather into rolls: a vertebra, and its neighbours used to measure the bend. */
const STATIONS: [bone: string, before: string, after: string][] = [['L3', 'pelvis', 'L1'], ['T14', 'L1', 'T11'], ['T10', 'T12', 'T7'], ['T5', 'T7', 'T2']];
/** Hollows: small rounded shapes scooped out of the head. */
const HOLLOWS: Shape[] = [
  ['skull', [2.41, 1.048, 0.085], 0.016, [2.375, 1.0, 0.075], 0.012, [[0.3, 0, 1], 0.65]],
  ['skull', [1.822, 1.172, 0.188], 0.022, [1.815, 1.222, 0.206], 0.035, [[0.75, 0.05, 0.66], 0.6]],
];

const W = 14; // numbers kept per shape
interface Built { name: string; melt: number; from: number; to: number; joint: { bone: number; at: Vector3; near: number; far: number; soft: number } | null; grooves: { g: Groove; bone: number; left: boolean }[] }
interface Plan { bone: Int32Array; rest: Float32Array; parts: Built[]; hollow: [number, number]; count: number; standing?: Float32Array }
const plans = new WeakMap<Skeleton, Plan>();

/** Lay out every shape once per skeleton. */
function plan(sk: Skeleton): Plan {
  const old = plans.get(sk); if (old) return old;
  const bone: number[] = [], rest: number[] = [], parts: Built[] = [];
  const flip = (p: P, left: boolean): P => (left ? [p[0], p[1], -p[2]] : p), id = (n: string, left: boolean) => sk.index.get(left ? n.replace(/_R$/, '_L') : n)!;
  const add = ([name, a, ra, b, rb, flat]: Shape, left: boolean) => {
    const n = flat ? flip(flat[0], left) : [0, 0, 0], l = Math.hypot(...n) || 1;
    bone.push(id(name, left)); rest.push(...flip(a, left), ra, ...flip(b ?? a, left), rb ?? ra, n[0] / l, n[1] / l, n[2] / l, flat ? 1 / flat[1] - 1 : 0, 0, 0);
  };
  const at = (n: string) => sk.bones[sk.index.get(n)!].rest;
  const build = (p: Part, left: boolean) => {
    const from = bone.length;
    for (const s of p.shapes) add(s, left);
    for (const s of p.pairs ?? []) { add(s, false); add(s, true); }
    const foot = p.name === 'arm' ? 'fore' : p.name === 'leg' ? 'hind' : null, side = left ? 'L' : 'R';
    if (foot) for (let t = 2; t <= 5; t++) for (let k = 1; k <= 3; k++) {
      const q = at(`${foot}_toe${t}_phalanx${k}_${side}`), r = k < 3 ? at(`${foot}_toe${t}_phalanx${k + 1}_${side}`) : [q[0] + 0.022, q[1], q[2]];
      add([`${foot}_toe${t}_phalanx${k}_${side}`, [q[0], Math.max(q[1], 0.032), q[2]], 0.031 - 0.001 * k, [r[0], Math.max(r[1], 0.026), r[2]], 0.03 - 0.001 * k], false);
    }
    const grooves = GROOVES.filter((g) => g.part === p.name).map((g) => ({ g, bone: id(g.bone, left), left }));
    if (foot) for (let t = 2; t < 5; t++) { // clefts between the toes
      const mid = (k: number) => at(`${foot}_toe${t}_phalanx${k}_R`).map((v, c) => (v + at(`${foot}_toe${t + 1}_phalanx${k}_R`)[c]) / 2) as P, a = mid(1), b = mid(3);
      grooves.push({ g: { part: p.name, bone: '', depth: 0.02, width: 0.0085, reach: [b, 0.1], at: plane(a, [a[2] - b[2], 0, b[0] - a[0]]), gate: (x, y) => step01(a[0] + 0.01, a[0] + 0.07, x) * (1 - 0.6 * step01(0.05, 0.09, y)) }, bone: sk.index.get(`${foot}_toe${t}_phalanx2_${side}`)!, left });
    }
    const j = p.joint;
    parts.push({ name: p.name, melt: p.melt, from, to: bone.length, joint: j ? { bone: id(j.bone, left), at: new Vector3(...flip(j.at, left)), near: j.near, far: j.far, soft: j.soft } : null, grooves });
  };
  build(TRUNK, false); build(HEAD, false);
  for (const left of [false, true]) { build(ARM, left); build(LEG, left); }
  build({ name: 'tail', melt: 0.014, joint: { bone: 'pelvis', at: [-0.14, 0.99, 0], near: 0.1, far: 0.2, soft: 0.05 }, shapes: Array.from({ length: 13 }, (_, i): Shape => [`Ca${i + 1}`, at(`Ca${i + 1}`), 0.062 - 0.003 * i, at(`Ca${i + 2}`), 0.059 - 0.003 * i, [[0, 0, 1], 0.8]]) }, false);
  const h = bone.length;
  for (const s of HOLLOWS) { add(s, false); add(s, true); }
  const out: Plan = { bone: Int32Array.from(bone), rest: Float32Array.from(rest), parts, hollow: [h, bone.length] as [number, number], count: bone.length };
  plans.set(sk, out);
  return out;
}

/** The body as a function of space: negative inside, zero on the skin, positive outside. */
class Flesh {
  readonly plan: Plan;
  private readonly s: Float32Array; // shapes where this pose puts them
  private readonly joints: (Vector3 | null)[];
  private readonly inverse: Matrix4[];
  private readonly spots: { g: Groove; inv: Matrix4; left: boolean; at: Vector3; r: number }[][];
  private readonly near: Int32Array; private readonly ends: Int32Array; // shapes that matter around the current spot, part by part
  private readonly dist: Float32Array;
  private readonly v = new Vector3();
  private readonly level: Float32Array; // distance to each part
  crease = 0; // 1 deep in a crease between two parts
  trunk = 1; head = 0; // how much of the last point's flesh belongs to each
  main = 0; // the part the last point belongs to
  private readonly press: Float32Array; // how hard each part is pushed into the ones before it, as the height of the swelling
  constructor(readonly sk: Skeleton, touches = PLAIN) {
    const p = (this.plan = plan(sk)), r = p.rest, s = (this.s = new Float32Array(p.count * W)), v = this.v;
    for (let i = 0; i < p.count; i++) {
      const m = sk.world[p.bone[i]], o = sk.bones[p.bone[i]].rest, k = i * W;
      v.set(r[k] - o[0], r[k + 1] - o[1], r[k + 2] - o[2]).applyMatrix4(m); s[k] = v.x; s[k + 1] = v.y; s[k + 2] = v.z;
      v.set(r[k + 4] - o[0], r[k + 5] - o[1], r[k + 6] - o[2]).applyMatrix4(m); s[k + 3] = v.x - s[k]; s[k + 4] = v.y - s[k + 1]; s[k + 5] = v.z - s[k + 2];
      const l = s[k + 3] ** 2 + s[k + 4] ** 2 + s[k + 5] ** 2; s[k + 6] = l > 1e-9 ? 1 / l : 0; s[k + 7] = r[k + 3]; s[k + 8] = r[k + 7] - r[k + 3];
      if (r[k + 11]) { v.set(r[k + 8], r[k + 9], r[k + 10]).transformDirection(m); s[k + 9] = v.x; s[k + 10] = v.y; s[k + 11] = v.z; s[k + 12] = r[k + 11]; }
    }
    this.inverse = sk.world.map((m) => m.clone().invert());
    this.joints = p.parts.map((q) => (q.joint ? this.carry(q.joint.bone, q.joint.at) : null));
    this.spots = p.parts.map((q) => q.grooves.map(({ g, bone, left }) => ({ g, left, inv: new Matrix4().makeTranslation(...sk.bones[bone].rest).multiply(this.inverse[bone]), at: this.carry(bone, left ? [g.reach[0][0], g.reach[0][1], -g.reach[0][2]] : g.reach[0]), r: g.reach[1] })));
    this.near = new Int32Array(p.count); this.ends = new Int32Array(p.parts.length + 1); this.dist = new Float32Array(p.count); this.level = new Float32Array(p.parts.length).fill(9); this.press = new Float32Array(p.parts.length);
    if (touches.rolls) for (const [bone, before, after] of STATIONS) {
      const i = sk.index.get(bone)!, a = sk.index.get(before)!, b = sk.index.get(after)!, o = sk.bones[i].rest, gap = sk.bones[b].rest[0] - sk.bones[a].rest[0];
      const turn = new Quaternion().setFromRotationMatrix(new Matrix4().multiplyMatrices(this.inverse[a], sk.world[b])), k = (2 * Math.acos(Math.min(1, Math.abs(turn.w)))) / (Math.sqrt(1 - Math.min(1, turn.w * turn.w)) || 1) * Math.sign(turn.w || 1), side = turn.y * k, bend = turn.z * k;
      if (Math.hypot(side, bend) < 0.08) continue;
      const squeeze = (_x: number, y: number, z: number) => Math.min(1, Math.max(0, (bend * (y - 1.12) - side * z) / gap - 0.1) * 1.8);
      this.spots[0].push({ g: { part: 'trunk', bone, depth: 0.042, width: 0.036, reach: [[0, 0, 0], 0], at: (x) => x - o[0] - 0.03, gate: squeeze, lips: true }, left: false, inv: new Matrix4().makeTranslation(...o).multiply(this.inverse[i]), at: this.carry(i, [o[0] + 0.03, o[1] - 0.15, 0]), r: 0.75 });
    }
    this.all();
    if (touches.bulge) {
      p.standing ??= new Flesh(new Skeleton(sk.bones, sk.rig)).squash(); // what already touches when she stands is not being pressed
      this.squash().forEach((d, q) => (this.press[q] = Math.min(0.03, 0.4 * Math.max(0, d - p.standing![q]))));
    }
  }
  /** Measure how deep each limb, tail or head is pushed into the parts before it, away from its own joint. */
  squash() {
    const s = this.s, deep = new Float32Array(this.plan.parts.length);
    for (let q = 1; q < this.plan.parts.length; q++) {
      const p = this.plan.parts[q], j = p.joint!, c = this.joints[q]!;
      for (let i = p.from; i < p.to; i++) for (const t of [0, 0.5, 1]) {
        const k = i * W, x = s[k] + t * s[k + 3], y = s[k + 1] + t * s[k + 4], z = s[k + 2] + t * s[k + 5], tight = step01(j.near, j.far, Math.hypot(x - c.x, y - c.y, z - c.z));
        if (!tight) continue;
        let low = Infinity; for (let n = 0; n < this.plan.parts[q - 1].to; n++) low = Math.min(low, this.one(n, x, y, z));
        const r = s[k + 7] + t * s[k + 8]; deep[q] = Math.max(deep[q], tight * step01(0.07, 0.11, r) * (r - low)); // thin flesh, such as a hand, hardly presses
      }
    }
    return deep;
  }
  /** Where a point of the standing body goes when it is fixed to a bone. */
  carry(bone: number, q: P | Vector3) { const o = this.sk.bones[bone].rest, a = q instanceof Vector3 ? q.toArray() : q; return new Vector3(a[0] - o[0], a[1] - o[1], a[2] - o[2]).applyMatrix4(this.sk.world[bone]); }
  bounds(pad: number) {
    const lo: P = [Infinity, Infinity, Infinity], hi: P = [-Infinity, -Infinity, -Infinity], s = this.s;
    for (let i = 0; i < this.plan.hollow[0]; i++) for (let c = 0, k = i * W; c < 3; c++) { const r = Math.max(s[k + 7], s[k + 7] + s[k + 8]) + pad, a = s[k + c], b = a + s[k + 3 + c]; lo[c] = Math.min(lo[c], a - r, b - r); hi[c] = Math.max(hi[c], a + r, b + r); }
    return { lo, hi };
  }
  private one(i: number, x: number, y: number, z: number) {
    const s = this.s, k = i * W; let px = x - s[k], py = y - s[k + 1], pz = z - s[k + 2];
    if (s[k + 12]) { const e = (px * s[k + 9] + py * s[k + 10] + pz * s[k + 11]) * s[k + 12]; px += e * s[k + 9]; py += e * s[k + 10]; pz += e * s[k + 11]; }
    let t = (px * s[k + 3] + py * s[k + 4] + pz * s[k + 5]) * s[k + 6]; t = t < 0 ? 0 : t > 1 ? 1 : t;
    px -= t * s[k + 3]; py -= t * s[k + 4]; pz -= t * s[k + 5];
    return Math.sqrt(px * px + py * py + pz * pz) - s[k + 7] - t * s[k + 8];
  }
  /** Consider every shape. */
  all() { let n = 0; this.plan.parts.forEach((p, q) => { this.ends[q] = n; for (let i = p.from; i < p.to; i++) this.near[n++] = i; }); this.ends[this.plan.parts.length] = n; }
  /** Consider only shapes that can matter within `r` of a point. Returns a rough distance to the skin. */
  focus(x: number, y: number, z: number, r: number) {
    let n = 0, total = Infinity;
    for (let q = 0; q < this.plan.parts.length; q++) {
      const p = this.plan.parts[q]; let low = Infinity; this.ends[q] = n;
      for (let i = p.from; i < p.to; i++) { const d = (this.dist[i] = this.one(i, x, y, z)); if (d < low) low = d; }
      total = Math.min(total, low);
      if (low > 2.3 * r + 0.13) continue;
      for (let i = p.from; i < p.to; i++) if (this.dist[i] < low + 7 * p.melt + 3 * r) this.near[n++] = i;
    }
    this.ends[this.plan.parts.length] = n;
    return total;
  }
  at(x: number, y: number, z: number): number {
    let body = 1, swell = 0; this.crease = 0; this.main = 0;
    for (let q = 0; q < this.plan.parts.length; q++) {
      if (this.ends[q] === this.ends[q + 1]) continue;
      const p = this.plan.parts[q]; let sum = 0, low = Infinity;
      for (let n = this.ends[q]; n < this.ends[q + 1]; n++) { const d = (this.dist[n] = this.one(this.near[n], x, y, z)); if (d < low) low = d; }
      for (let n = this.ends[q]; n < this.ends[q + 1]; n++) { const e = (this.dist[n] - low) / p.melt; if (e < 9) sum += Math.exp(-e); }
      let d = low - p.melt * Math.log(sum);
      if (d < 0.05 && d > -0.05) for (const o of this.spots[q]) {
        const away = ((x - o.at.x) ** 2 + (y - o.at.y) ** 2 + (z - o.at.z) ** 2) / (o.r * o.r); if (away > 1) continue;
        const v = this.v.set(x, y, z).applyMatrix4(o.inv), vz = o.left ? -v.z : v.z, h = o.g.at(v.x, v.y, vz) / o.g.width;
        if (h * h < (o.g.lips ? 20 : 7)) d += o.g.depth * (Math.exp(-h * h) - (o.g.lips ? 0.55 * Math.exp(-(((Math.abs(h) - 2.3) / 1.1) ** 2)) : 0)) * (o.g.gate ? o.g.gate(v.x, v.y, vz) : 1) * (1 - step01(0.6, 1, away)); // fades out towards the end of its reach
      }
      const j = p.joint, c = this.joints[q]; let k = 0, tight = 0;
      if (j && c) { tight = step01(j.near, j.far, Math.hypot(x - c.x, y - c.y, z - c.z)); k = j.soft + (0.008 - j.soft) * tight; }
      const gap = Math.abs(body - d);
      if (tight && gap < 0.08) this.crease = Math.max(this.crease, tight * Math.exp(-gap / 0.016));
      this.level[q] = d;
      if (this.press[q] && tight && gap < 0.13) swell = Math.max(swell, this.press[q] * tight * Math.exp(-(((gap - 0.045) / 0.03) ** 2)));
      if (d < body) this.main = q;
      body = Math.min(body, d) - (k && gap < k ? ((k - gap) * (k - gap)) / (4 * k) : 0);
    }
    body -= swell; // a swelling just beside the crease
    if (body < 0.05 && body > -0.07 && this.ends[1 + 1] > this.ends[1]) for (let i = this.plan.hollow[0]; i < this.plan.hollow[1]; i++) {
      const d = -this.one(i, x, y, z), k = 0.006, gap = Math.abs(body - d);
      if (d > body - k) body = Math.max(body, d) + (gap < k ? ((k - gap) * (k - gap)) / (4 * k) : 0);
    }
    return body;
  }
  /** The bone whose flesh is nearest. */
  owner(x: number, y: number, z: number) { let low = Infinity, best = 0; for (let i = 0; i < this.plan.hollow[0]; i++) { const d = this.one(i, x, y, z); if (d < low) { low = d; best = i; } } return this.plan.bone[best]; }
  /** Where the point last measured sits when the hippo stands: pins colour and wrinkles to the flesh. */
  standing(x: number, y: number, z: number, out: Vector3) {
    const soft = 0.03, best = this.level[this.main]; let sum = 0, head = 0, trunk = 0; out.set(0, 0, 0);
    for (let q = 0; q < this.plan.parts.length; q++) {
      const a = this.ends[q], b = this.ends[q + 1]; if (a === b || (q !== this.main && (this.crease > 0.25 || this.level[q] > best + 0.12))) continue; // across a crease nothing blends
      for (let n = a; n < b; n++) {
        const w = Math.exp(-(this.dist[n] - best) / soft); if (w < 4e-3) continue;
        const i = this.plan.bone[this.near[n]], o = this.sk.bones[i].rest, m = this.inverse[i].elements;
        out.x += w * (m[0] * x + m[4] * y + m[8] * z + m[12] + o[0]); out.y += w * (m[1] * x + m[5] * y + m[9] * z + m[13] + o[1]); out.z += w * (m[2] * x + m[6] * y + m[10] * z + m[14] + o[2]); sum += w;
        if (q === 0) trunk += w; else if (q === 1) head += w;
      }
    }
    out.divideScalar(sum || 1);
    this.head = head / (sum || 1); this.trunk = trunk / (sum || 1);
  }
}

export interface Surface { position: Float32Array; normal: Float32Array; color: Float32Array; rest: Float32Array; index: Uint32Array }
const near = (x: number, y: number, z: number, p: P, r: number) => Math.exp(-((x - p[0]) ** 2 + (y - p[1]) ** 2 + (Math.abs(z) - p[2]) ** 2) / (r * r));

/** Places that need finer detail: a ball fixed to a bone. */
const ZONES: [bone: string, at: P, radius: number][] = [['skull', [2.2, 0.93, 0], 0.37], ['skull', [1.8, 1.2, 0.17], 0.1], ['midwrist_R', [1.17, 0.07, 0.22], 0.15], ['ankle_R', [0.13, 0.07, 0.215], 0.15]];

/** Surface nets inside a box: one point per cell the skin passes through. */
function net(f: Flesh, floor: number, lo: P, hi: P, step: number, pos: number[], home: number[], index: number[], ball?: { c: Vector3; r: number }) {
  const B = 4, size = B * step, half = (size * Math.sqrt(3)) / 2;
  const m = lo.map((v, k) => Math.ceil((hi[k] - v) / size)) as P, n = m.map((v) => v * B) as P, g = new Float32Array(n[0] * n[1] * n[2]).fill(1), hop = [1, n[0], n[0] * n[1]], blocks: number[] = [];
  // find the blocks the skin passes near, and measure only those finely
  for (let k = 0; k < m[2]; k++) for (let j = 0; j < m[1]; j++) for (let i = 0; i < m[0]; i++) {
    const x = lo[0] + (i + 0.5) * size - step / 2, y = lo[1] + (j + 0.5) * size - step / 2, z = lo[2] + (k + 0.5) * size - step / 2, d = f.focus(x, y, z, half), live = d < half * 1.2 + 0.08 && d > -half * 2.3 - 0.16;
    if (!live && d > 0) continue;
    if (ball && Math.hypot(x - ball.c.x, y - ball.c.y, z - ball.c.z) > ball.r + half + 2 * step) continue;
    let some = live; // blocks wholly inside need no detail
    if (live) { const c = f.at(x, y, z); if (Math.abs(c) > half * 1.15 + 0.036) some = false; }
    if (live) blocks.push(i, j, k);
    const flat = some ? 0 : f.at(x, y, z) < 0 ? -1 : 1;
    for (let c = 0; c < B; c++) for (let b = 0; b < B; b++) for (let a = 0; a < B; a++) {
      const X = i * B + a, Y = j * B + b, Z = k * B + c, py = lo[1] + Y * step;
      g[X + hop[1] * Y + hop[2] * Z] = Math.max(flat || f.at(lo[0] + X * step, py, lo[2] + Z * step), floor - py);
    }
  }
  const seat = new Int32Array(g.length).fill(-1), done = new Uint8Array(g.length);
  const cells = (go: (c: number, i: number, j: number, k: number, q: number) => void) => {
    for (let q = 0; q < blocks.length; q += 3) for (let c = -1; c < B; c++) for (let b = -1; b < B; b++) for (let a = -1; a < B; a++) {
      const i = blocks[q] * B + a, j = blocks[q + 1] * B + b, k = blocks[q + 2] * B + c;
      if (i >= 0 && j >= 0 && k >= 0 && i < n[0] - 1 && j < n[1] - 1 && k < n[2] - 1) go(i + hop[1] * j + hop[2] * k, i, j, k, q);
    }
  };
  cells((c, i, j, k, q) => {
    if (seat[c] !== -1) return;
    seat[c] = -2; let x = 0, y = 0, z = 0, hits = 0;
    for (let e = 0; e < 12; e++) {
      const ax = e >> 2, u = (ax + 1) % 3, w = (ax + 2) % 3, s = [0, 0, 0]; s[u] = e & 1; s[w] = (e >> 1) & 1;
      const p = c + s[0] + s[1] * hop[1] + s[2] * hop[2], A = g[p], D = g[p + hop[ax]];
      if (A < 0 === D < 0) continue;
      s[ax] = A / (A - D); x += s[0]; y += s[1]; z += s[2]; hits++;
    }
    if (!hits) return;
    seat[c] = pos.length / 3; pos.push(lo[0] + (i + x / hits) * step, lo[1] + (j + y / hits) * step, lo[2] + (k + z / hits) * step);
    home.push(lo[0] + (blocks[q] + 0.5) * size, lo[1] + (blocks[q + 1] + 0.5) * size, lo[2] + (blocks[q + 2] + 0.5) * size);
  });
  cells((c, i, j, k) => {
    if (done[c] || !i || !j || !k) return;
    done[c] = 1;
    for (let ax = 0; ax < 3; ax++) {
      const A = g[c] < 0; if (A === g[c + hop[ax]] < 0) continue;
      const u = hop[(ax + 1) % 3], w = hop[(ax + 2) % 3], q = [seat[c], seat[c - u], seat[c - u - w], seat[c - w]];
      if (Math.min(...q) < 0) continue; // the edge of a zone's box
      if (A) index.push(q[0], q[1], q[2], q[0], q[2], q[3]); else index.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  });
}

/**
 * The skin in the current pose, squashed flat where it meets the floor.
 * With `detail`, the face and feet are grown again at a finer grain. The two grains overlap by a sliver, and lie on the same surface, so no seam shows.
 * `share` lets two workers split the job: one grows the body with holes for the detail, the other grows the detail.
 */
export function growSkin(sk: Skeleton, floor: number, step = 0.0125, detail = true, touches = PLAIN, share: 'all' | 'body' | 'detail' = 'all'): Surface {
  const f = new Flesh(sk, touches), { lo, hi } = f.bounds(0.1), pos: number[] = [], home: number[] = [], index: number[] = [];
  if (Number.isFinite(floor)) lo[1] = Math.max(lo[1], floor - 2.5 * step);
  if (share !== 'detail') net(f, floor, lo, hi, step, pos, home, index);
  if (detail) {
    const zones = ZONES.flatMap(([bone, at, r]) => (bone === 'skull' && !at[2] ? [false] : [false, true]).map((left) => ({ c: f.carry(sk.index.get(left ? bone.replace(/_R$/, '_L') : bone)!, left ? [at[0], at[1], -at[2]] : at), r })));
    const within = (i: number, z: (typeof zones)[number], less: number) => (pos[3 * i] - z.c.x) ** 2 + (pos[3 * i + 1] - z.c.y) ** 2 + (pos[3 * i + 2] - z.c.z) ** 2 < (z.r - less) ** 2;
    let kept = 0;
    for (let t = 0; t < index.length; t += 3) if (!zones.some((z) => within(index[t], z, 0.02) && within(index[t + 1], z, 0.02) && within(index[t + 2], z, 0.02))) { index[kept++] = index[t]; index[kept++] = index[t + 1]; index[kept++] = index[t + 2]; }
    index.length = kept;
    if (share !== 'body') for (const z of zones) {
      const more: number[] = [], pad = step, box = (s: number) => [z.c.x, z.c.y, z.c.z].map((v) => v + s * (z.r + pad)) as P, low = box(-1);
      if (Number.isFinite(floor)) low[1] = Math.max(low[1], floor - 1.5 * step);
      net(f, floor, low, box(1), step / 2, pos, home, more, z);
      for (let t = 0; t < more.length; t += 3) if (within(more[t], z, 0) && within(more[t + 1], z, 0) && within(more[t + 2], z, 0)) index.push(more[t], more[t + 1], more[t + 2]);
    }
  }
  // keep only the points in use, then shade each from the exact shape rather than from the triangles
  const seat = new Int32Array(pos.length / 3).fill(-1); let count = 0;
  for (const v of index) if (seat[v] < 0) seat[v] = 1;
  const used: number[] = []; seat.forEach((v, i) => { if (v > 0) { seat[i] = count++; used.push(i); } });
  const position = new Float32Array(3 * count), normal = new Float32Array(3 * count), color = new Float32Array(3 * count), rest = new Float32Array(3 * count), out = new Vector3(), e = 0.003;
  let hx = NaN, hy = NaN, hz = NaN;
  for (let i = 0; i < count; i++) {
    const u = 3 * used[i], o = 3 * i; let x = pos[u], y = pos[u + 1], z = pos[u + 2];
    if (home[u] !== hx || home[u + 1] !== hy || home[u + 2] !== hz) f.focus((hx = home[u]), (hy = home[u + 1]), (hz = home[u + 2]), 3.8 * step); // neighbours share their list of shapes
    if (y < floor + step * 0.6) { normal[o + 1] = -1; f.at(x, y, z); }
    else {
      const a = f.at(x + e, y, z), b = f.at(x, y + e, z), c = f.at(x, y, z + e), d = f.at(x, y, z), p = a - d, q = b - d, w = c - d, l = Math.hypot(p, q, w) || 1;
      normal[o] = p / l; normal[o + 1] = q / l; normal[o + 2] = w / l;
      if (y > floor + step * 2) { const slide = Math.max(-step / 2, Math.min(step / 2, (d * e) / Math.max(l, e / 2))) / l; x -= p * slide; y -= q * slide; z -= w * slide; } // settle exactly onto the surface
    }
    position[o] = x; position[o + 1] = y; position[o + 2] = z;
    f.standing(x, y, z, out); rest[o] = out.x; rest[o + 1] = out.y; rest[o + 2] = out.z;
    paint(f.trunk, f.head, out, f.crease, color, o);
  }
  return { position, normal, color, rest, index: Uint32Array.from(index, (v) => seat[v]) };
}

const HIDE: P = [0.165, 0.14, 0.143], PINK: P = [0.5, 0.25, 0.2], DARK: P = [0.045, 0.025, 0.025];
/** Slate-brown on top, pinker underneath and wherever skin folds. Colours are linear, not sRGB. */
function paint(trunk: number, head: number, r: Vector3, crease: number, out: Float32Array, o: number) {
  const { x, y, z } = r, blotch = Math.sin(x * 9 + Math.sin(z * 11)) * Math.sin(y * 8 + z * 5) * 0.07;
  const belly = Math.max(0.75 * (1 - step01(0.42, 0.78, y)), 0.45 * near(x, y, z, [1.55, 0.82, 0.2], 0.16)); let dark = 0, face = 0;
  if (head > 0) {
    const edge = x > 2.06 ? y - lip(x) : 1;
    face = Math.max(0.55 * (1 - step01(0.76, 0.93, y)), 0.8 * near(x, y, z, EYE, 0.055), 0.85 * near(x, y, z, [1.81, 1.2, 0.18], 0.055), 0.7 * Math.exp(-((edge / 0.02) ** 2)));
    dark = head * Math.max(near(x, y, z, [2.4, 1.03, 0.08], 0.018), 0.75 * Math.exp(-((edge / 0.006) ** 2)));
  }
  let pink = belly * trunk + face * head + 0.18 * (1 - trunk - head);
  pink = Math.min(1, Math.max(0, pink + blotch) + 0.35 * crease); dark = Math.min(1, dark + 0.6 * crease * crease);
  for (let c = 0; c < 3; c++) { const v = HIDE[c] + (PINK[c] - HIDE[c]) * pink; out[o + c] = v + (DARK[c] - v) * dark; }
}

export interface Lump { bone: number; share: number; at: Vector3 } // share of the body's weight, centred at a point fixed to a bone
/** Weigh the standing body, taking flesh as equally heavy throughout: each bit counts towards the bone whose flesh is nearest. */
export function weighFlesh(posed: Skeleton): Lump[] {
  const sk = new Skeleton(posed.bones, posed.rig), f = new Flesh(sk), step = 0.04, { lo, hi } = f.bounds(0), sums = new Map<number, [number, Vector3]>(), p = new Vector3(); let total = 0;
  for (p.z = lo[2]; p.z < hi[2]; p.z += step) for (p.y = Math.max(0, lo[1]) + step / 2; p.y < hi[1]; p.y += step) for (p.x = lo[0]; p.x < hi[0]; p.x += step) {
    f.all(); if (f.at(p.x, p.y, p.z) > 0) continue;
    const bone = f.owner(p.x, p.y, p.z), s = sums.get(bone) ?? [0, new Vector3()];
    s[0]++; s[1].add(p); sums.set(bone, s); total++;
  }
  return [...sums].map(([bone, [count, sum]]) => ({ bone, share: count / total, at: sum.divideScalar(count).sub(new Vector3(...sk.bones[bone].rest)) }));
}
/** Measures how far points lie outside the skin of the current pose (negative inside). */
export function skinGauge(sk: Skeleton) { const f = new Flesh(sk); return (x: number, y: number, z: number) => f.at(x, y, z); }
export const EYES = { at: [EYE[0] + 0.002, EYE[1] - 0.001, EYE[2] - 0.001] as P, radius: 0.033 };
