import { Checker, type HitMesh } from './collide';
import type { BoneInfo, Pose, Rig } from './rig';

export type ToWorker = { type: 'init'; bones: BoneInfo[]; rig: Rig; meshes: HitMesh[]; share: [number, number] } | { type: 'pose'; pose: Pose; version: number; first: string | null };
let checker: Checker, share: [number, number] = [0, 1], latest = 0;
const pause = () => new Promise<void>((r) => setTimeout(r));

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'init') {
    share = data.share;
    checker = new Checker(data.bones, data.rig, data.meshes);
    self.postMessage({ type: 'ready', ignored: checker.ignored, contacts: checker.contacts });
    return;
  }
  const { pose, version, first } = data;
  latest = version;
  await pause(); // let newer poses overtake this one
  if (latest !== version) return;
  if (share[0] === 0) self.postMessage({ type: 'problems', version, problems: checker.problems(pose) });
  const joint = first?.split('.')[0];
  const mine = checker.sk.rig.dofs.filter((d, i) => d.joint !== 'body' && i % share[1] === share[0]).sort((a, b) => Number(b.joint === joint) - Number(a.joint === joint));
  for (const d of mine) {
    // the pose's own angle is always sampled, so the band and the problem list agree about it
    const n = Math.round((d.hi - d.lo) / 5), values = [...new Set([pose[d.id] ?? 0, ...Array.from({ length: n + 1 }, (_, i) => d.lo + ((d.hi - d.lo) * i) / n)])].sort((a, b) => a - b), blocked: boolean[] = [];
    for (const v of values) {
      blocked.push(...checker.sweep(pose, d.id, [v]));
      if (blocked.length % 6 === 0) { await pause(); if (latest !== version) return; }
    }
    // sharpen each edge to about half a degree
    const edges: number[] = [];
    for (let i = 1; i < values.length; i++) if (blocked[i] !== blocked[i - 1]) {
      let a = values[i - 1], b = values[i];
      while (b - a > 0.6) { const m = (a + b) / 2; if (checker.sweep(pose, d.id, [m])[0] === blocked[i - 1]) a = m; else b = m; }
      edges.push((a + b) / 2);
    }
    const cuts = [d.lo, ...edges, d.hi], red: [number, number][] = [];
    for (let i = 0; i + 1 < cuts.length; i++) if (blocked[0] === (i % 2 === 0)) red.push([cuts[i], cuts[i + 1]]);
    await pause();
    if (latest !== version) return;
    self.postMessage({ type: 'band', version, dof: d.id, red });
  }
  self.postMessage({ type: 'done', version });
};
