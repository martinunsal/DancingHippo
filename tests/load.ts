import { readFileSync } from 'node:fs';
import type { BoneInfo, V3 } from '../src/rig';
import type { HitMesh } from '../src/collide';

/** Minimal GLB reader: enough for our own exports (no compression, node translations only). */
function glb(path: string) {
  const f = readFileSync(path), n = f.readUInt32LE(12), json = JSON.parse(f.subarray(20, 20 + n).toString()), bin = f.subarray(28 + n);
  const read = (i: number) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), len = a.count * (a.type === 'VEC3' ? 3 : 1);
    const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[a.componentType as 5126 | 5125 | 5123 | 5121];
    return new T(bin.buffer.slice(bin.byteOffset + at, bin.byteOffset + at + len * T.BYTES_PER_ELEMENT) as ArrayBuffer);
  };
  return { json, read };
}
export function loadBones(): BoneInfo[] {
  const { json } = glb('public/models/hippo_skeleton.glb'), out: BoneInfo[] = [];
  const walk = (i: number, parent: BoneInfo | null) => {
    const n = json.nodes[i], t: V3 = n.translation ?? [0, 0, 0], base = parent?.rest ?? [0, 0, 0];
    if (n.rotation || n.scale) throw new Error(`${n.name} is not axis-aligned`);
    const b = { name: n.name, parent: parent?.name ?? null, rest: t.map((v, k) => v + base[k]) as V3 };
    out.push(b); (n.children ?? []).forEach((c: number) => walk(c, b));
  };
  json.scenes[0].nodes.forEach((i: number) => walk(i, null));
  return out;
}
export function loadHits(): HitMesh[] {
  const { json, read } = glb('public/models/hippo_collision.glb');
  return json.nodes.filter((n: { mesh?: number }) => n.mesh !== undefined).map((n: { name: string; mesh: number }) => {
    const p = json.meshes[n.mesh].primitives[0];
    return { name: n.name.replace(/^hit_/, ''), position: read(p.attributes.POSITION) as Float32Array, index: Uint32Array.from(read(p.indices)) };
  });
}
