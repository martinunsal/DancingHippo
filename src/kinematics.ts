import { Matrix4, Quaternion, Vector3 } from 'three';
import type { BoneInfo, Pose, Rig } from './rig';

/** Forward kinematics shared by the page and the collision worker. */
export class Skeleton {
  readonly names: string[];
  readonly index: Map<string, number>;
  readonly parent: Int32Array;
  readonly offset: Vector3[];
  readonly local: Quaternion[];
  readonly world: Matrix4[];
  private readonly drivers: { dof: string; axis: Vector3; k: number }[][];
  private readonly q = new Quaternion();
  private readonly m = new Matrix4();
  private readonly one = new Vector3(1, 1, 1);

  constructor(readonly bones: BoneInfo[], readonly rig: Rig) {
    this.names = bones.map((b) => b.name);
    this.index = new Map(this.names.map((n, i) => [n, i]));
    this.parent = Int32Array.from(bones, (b) => (b.parent ? this.index.get(b.parent)! : -1));
    this.offset = bones.map((b, i) => new Vector3(...b.rest).sub(this.parent[i] < 0 ? new Vector3() : new Vector3(...bones[this.parent[i]].rest)));
    this.local = bones.map(() => new Quaternion());
    this.world = bones.map(() => new Matrix4());
    this.drivers = bones.map(() => []);
    for (const d of rig.dofs) for (const p of d.parts) {
      const i = this.index.get(p.node);
      if (i === undefined) throw new Error(`Unknown bone ${p.node}`);
      this.drivers[i].push({ dof: d.id, axis: new Vector3(...p.axis).normalize(), k: p.k });
    }
    this.solve({});
  }

  solve(pose: Pose) {
    for (let i = 0; i < this.names.length; i++) {
      const l = this.local[i].identity();
      for (const d of this.drivers[i]) {
        const deg = pose[d.dof] ?? 0;
        if (deg) l.multiply(this.q.setFromAxisAngle(d.axis, (deg * d.k * Math.PI) / 180));
      }
      this.m.compose(this.offset[i], l, this.one);
      if (this.parent[i] < 0) this.world[i].copy(this.m);
      else this.world[i].multiplyMatrices(this.world[this.parent[i]], this.m);
    }
  }
}
