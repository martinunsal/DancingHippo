import { Vector3 } from 'three';
import { weighFlesh, type Lump } from './body';
import type { HitMesh } from './collide';
import type { Skeleton } from './kinematics';

const flesh = new WeakMap<Skeleton, Lump[]>();
/** Where the weight of the whole body sits in the current pose. */
export function centreOfMass(sk: Skeleton, out = new Vector3()) {
  let lumps = flesh.get(sk);
  if (!lumps) flesh.set(sk, (lumps = weighFlesh(sk)));
  const v = new Vector3();
  out.set(0, 0, 0);
  for (const l of lumps) out.addScaledVector(v.copy(l.at).applyMatrix4(sk.world[l.bone]), l.share);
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
