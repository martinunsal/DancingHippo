import { growSkin } from './body';
import { Skeleton } from './kinematics';
import type { BoneInfo, Pose, Rig } from './rig';

export type ToBody = { type: 'init'; bones: BoneInfo[]; rig: Rig } | { type: 'pose'; pose: Pose; floor: number; version: number };
let sk: Skeleton, latest = 0;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

self.onmessage = async ({ data }: MessageEvent<ToBody>) => {
  if (data.type === 'init') { sk = new Skeleton(data.bones, data.rig); return; }
  const { pose, floor, version } = data;
  latest = version;
  for (const [delay, step] of [[0, 0.03], [120, 0.0125]]) { // a quick coarse skin while sliders move, then a finer one
    await wait(delay);
    if (latest !== version) return;
    sk.solve(pose);
    const skin = growSkin(sk, floor, step, step < 0.02);
    self.postMessage({ version, ...skin, fine: step < 0.02 }, { transfer: Object.values(skin).map((a) => a.buffer) });
  }
};
