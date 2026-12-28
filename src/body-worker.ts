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
  for (const [delay, step] of [[0, 0.035], [150, 0.02]]) { // a quick coarse skin while sliders move, then a finer one
    await wait(delay);
    if (latest !== version) return;
    sk.solve(pose);
    const { position, index } = growSkin(sk, floor, step);
    self.postMessage({ version, position, index, fine: step === 0.02 }, { transfer: [position.buffer, index.buffer] });
  }
};
