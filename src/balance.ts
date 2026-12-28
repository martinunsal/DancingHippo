import { Vector3 } from 'three';
import type { HitMesh } from './collide';
import type { Skeleton } from './kinematics';

/**
 * A rough guess at where a hippo's weight sits, since the skeleton has no flesh yet.
 * Each entry: bone, share of body weight, and how far below the bone the weight hangs (metres, in the standing pose).
 */
const FLESH: [bone: string, share: number, below: number][] = [
  ['T3', 0.11, 0.22], ['T6', 0.13, 0.26], ['T9', 0.14, 0.3], ['T12', 0.13, 0.3], ['L1', 0.12, 0.28], ['L4', 0.07, 0.22], ['pelvis', 0.05, 0.05],
  ['skull', 0.09, 0.08], ['C4', 0.05, 0.08],
  ...['R', 'L'].flatMap((s): [string, number, number][] => [[`humerus_${s}`, 0.015, 0.08], [`radius_ulna_${s}`, 0.01, 0.1], [`femur_${s}`, 0.025, 0.12], [`tibia_fibula_${s}`, 0.005, 0.1]]),
];
const TOTAL = FLESH.reduce((t, f) => t + f[1], 0);

export function centreOfMass(sk: Skeleton, out = new Vector3()) {
  const v = new Vector3();
  out.set(0, 0, 0);
  for (const [bone, share, below] of FLESH) out.addScaledVector(v.set(0, -below, 0).applyMatrix4(sk.world[sk.index.get(bone)!]), share / TOTAL);
  return out;
}

type P = [number, number];
const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
/** Outline around the points where the feet touch the floor. */
export function outline(points: P[]): P[] {
  const s = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (q: P[]) => { const h: P[] = []; for (const p of q) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } return h.slice(0, -1); };
  return s.length < 3 ? s : [...half(s), ...half(s.reverse())];
}
/** How far a point on the floor lies outside the outline (0 when inside), and which way. */
export function overhang(at: P, hull: P[]): { far: number; dir: P } {
  let far = Infinity, dir: P = [0, 0], inside = hull.length > 2;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    if (cross(a, b, at) < 0) inside = false;
    const ex = at[0] - a[0] - t * dx, ey = at[1] - a[1] - t * dy, d = Math.hypot(ex, ey);
    if (d < far) { far = d; dir = [ex, ey]; }
  });
  return inside ? { far: 0, dir: [0, 0] } : { far, dir };
}

/** Where the weight falls compared with whatever touches the floor, for the pose `sk` is in. */
export function weighUp(sk: Skeleton, meshes: HitMesh[]) {
  const v = new Vector3(), com = centreOfMass(sk), points: [number, number, number, string][] = [];
  let floor = Infinity;
  for (const { name, position: p } of meshes) {
    const m = sk.world[sk.index.get(name)!];
    for (let k = 0; k < p.length; k += 3) { v.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(m); if (v.y < floor + 0.025) { floor = Math.min(floor, v.y); points.push([v.x, v.z, v.y, name]); } }
  }
  const down = points.filter((q) => q[2] < floor + 0.025), hull = outline(down.map((q): P => [q[0], q[1]]));
  return { com, floor, hull, touching: new Set(down.map((q) => q[3])), ...overhang([com.x, com.z], hull) };
}
