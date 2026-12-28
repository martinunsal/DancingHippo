import { Box3, BufferAttribute, BufferGeometry, Matrix4, Sphere, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { Skeleton } from './kinematics';
import type { BoneInfo, Pose, Rig } from './rig';

export interface HitMesh { name: string; position: Float32Array; index: Uint32Array }
export type Problem = { kind: 'touch'; a: string; b: string } | { kind: 'apart'; joint: string };
interface Body { i: number; geo: BufferGeometry; bvh: MeshBVH; ball: Sphere; centre: Vector3 }
interface Socket { joint: string; on: number; ball: Body; points: Vector3[]; area: number[]; need: number }

const NEAR = 0.010, STILL_NEAR = 0.014, KEEP = 0.4; // metres; a joint is "apart" once under 40% of its standing contact remains

/** Points spread over a mesh, about `gap` metres apart, each with the area it stands for. */
function* surface(geo: BufferGeometry, gap: number): Generator<[Vector3, number]> {
  const pos = geo.getAttribute('position'), ix = geo.index!, a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let t = 0; t < ix.count; t += 3) {
    a.fromBufferAttribute(pos, ix.getX(t)); b.fromBufferAttribute(pos, ix.getX(t + 1)).sub(a); c.fromBufferAttribute(pos, ix.getX(t + 2)).sub(a);
    const n = Math.max(1, Math.round(Math.max(b.length(), c.length()) / gap));
    const area = new Vector3().crossVectors(b, c).length() / (n * (n + 1));
    for (let i = 0; i < n; i++) for (let j = 0; i + j < n; j++) yield [new Vector3().copy(a).addScaledVector(b, (i + 1 / 3) / n).addScaledVector(c, (j + 1 / 3) / n), area];
  }
}

/** Finds bones that pass through each other and joints whose surfaces no longer meet. */
export class Checker {
  readonly sk: Skeleton;
  private bodies: Body[] = [];
  private skip = new Set<number>();
  private sockets: Socket[] = [];
  private inv = new Matrix4();
  private rel = new Matrix4();
  private v = new Vector3();
  private box = new Box3();
  private n: number;
  private touching: number[] = [];

  constructor(bones: BoneInfo[], rig: Rig, meshes: HitMesh[]) {
    this.sk = new Skeleton(bones, rig);
    this.n = this.sk.names.length;
    for (const m of meshes) {
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(m.position, 3));
      geo.setIndex(new BufferAttribute(m.index, 1));
      const bvh = new MeshBVH(geo);
      geo.boundsTree = bvh;
      geo.computeBoundingSphere(); geo.computeBoundingBox();
      this.bodies.push({ i: this.sk.index.get(m.name)!, geo, bvh, ball: geo.boundingSphere!, centre: new Vector3() });
    }
    const byBone = new Map(this.bodies.map((b) => [b.i, b]));
    // ribs hinge on the spine and flex past each other in life, so only their contact with limbs, pelvis and head counts
    const rib = this.sk.names.map((n) => n.startsWith('rib')), spine = this.sk.names.map((n) => /^(C|T|L|Ca)\d|^sternum/.test(n));
    for (let a = 0; a < this.n; a++) for (let b = 0; b < this.n; b++) if (rib[a] && (rib[b] || spine[b])) { this.skip.add(a * this.n + b); this.skip.add(b * this.n + a); }
    const flexible = this.skip.size;
    for (const p of this.pairs(() => true)) this.skip.add(p[0].i * this.n + p[1].i); // already touching when standing
    this.touching = [...this.skip].slice(flexible);
    for (const j of rig.joints) {
      if (!j.socket) continue;
      const on = byBone.get(this.sk.index.get(j.socket.on)!)!, ball = byBone.get(this.sk.index.get(j.socket.ball)!)!;
      this.rel.copy(this.sk.world[ball.i]).invert().multiply(this.sk.world[on.i]);
      const points: [Vector3, number][] = [];
      for (const p of surface(on.geo, 0.005)) {
        const hit = ball.bvh.closestPointToPoint(this.v.copy(p[0]).applyMatrix4(this.rel), undefined, 0, NEAR);
        if (hit && hit.distance < NEAR) points.push(p);
      }
      const step = Math.max(1, Math.floor(points.length / 250)), sample = points.filter((_, k) => k % step === 0);
      if (sample.length < 6) throw new Error(`No contact surface found for ${j.id}`);
      this.sockets.push({ joint: j.id, on: on.i, ball, points: sample.map((x) => x[0]), area: sample.map((x) => x[1]), need: sample.reduce((t, x) => t + x[1], 0) * KEEP });
    }
  }
  get ignored() { return this.touching.map((k) => `${this.sk.names[Math.floor(k / this.n)]}/${this.sk.names[k % this.n]}`); }
  get contacts() { return this.sockets.map((s) => `${s.joint}:${s.points.length}`); }

  private *pairs(want: (a: number, b: number) => boolean): Generator<[Body, Body]> {
    const B = this.bodies, W = this.sk.world;
    for (const b of B) b.centre.copy(b.ball.center).applyMatrix4(W[b.i]);
    for (let x = 0; x < B.length; x++) for (let y = x + 1; y < B.length; y++) {
      const a = B[x], b = B[y], r = a.ball.radius + b.ball.radius;
      if (a.centre.distanceToSquared(b.centre) > r * r || this.skip.has(a.i * this.n + b.i) || !want(a.i, b.i)) continue;
      const [big, small] = a.geo.index!.count >= b.geo.index!.count ? [a, b] : [b, a];
      this.rel.copy(this.inv.copy(W[big.i]).invert()).multiply(W[small.i]);
      if (!this.box.copy(small.geo.boundingBox!).applyMatrix4(this.rel).intersectsBox(big.geo.boundingBox!)) continue;
      if (big.bvh.intersectsGeometry(small.geo, this.rel)) yield [a, b];
    }
  }
  private apart(s: Socket) {
    this.rel.copy(this.sk.world[s.ball.i]).invert().multiply(this.sk.world[s.on]);
    let near = 0;
    for (let k = 0; k < s.points.length; k++) {
      const hit = s.ball.bvh.closestPointToPoint(this.v.copy(s.points[k]).applyMatrix4(this.rel), undefined, 0, STILL_NEAR);
      if (hit && hit.distance < STILL_NEAR && (near += s.area[k]) >= s.need) return false;
    }
    return true;
  }

  /** Everything wrong with a pose. */
  problems(pose: Pose): Problem[] {
    this.sk.solve(pose);
    const out: Problem[] = [];
    for (const s of this.sockets) if (this.apart(s)) out.push({ kind: 'apart', joint: s.joint });
    for (const [a, b] of this.pairs(() => true)) out.push({ kind: 'touch', a: this.sk.names[a.i], b: this.sk.names[b.i] });
    return out;
  }

  /** For one slider: is each value blocked, looking only at bones this slider moves relative to each other? */
  sweep(pose: Pose, dof: string, values: number[]): boolean[] {
    const def = this.sk.rig.dofs.find((d) => d.id === dof)!, driven = new Set(def.parts.map((p) => this.sk.index.get(p.node)!));
    // bones that share the same nearest driven ancestor move as one piece
    const piece = new Int32Array(this.n);
    for (let i = 0; i < this.n; i++) piece[i] = driven.has(i) ? i : this.sk.parent[i] < 0 ? -1 : piece[this.sk.parent[i]];
    const moves = (a: number, b: number) => piece[a] !== piece[b];
    const sockets = this.sockets.filter((s) => moves(s.on, s.ball.i));
    return values.map((v) => {
      this.sk.solve({ ...pose, [dof]: v });
      if (sockets.some((s) => this.apart(s))) return true;
      return !this.pairs(moves).next().done;
    });
  }
}
