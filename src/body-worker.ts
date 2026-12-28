import { growSkin, type Touches } from './body';
import { Skeleton } from './kinematics';
import type { BoneInfo, Pose, Rig } from './rig';

export type ToBody = { type: 'init'; bones: BoneInfo[]; rig: Rig; share: 'body' | 'detail' } | { type: 'pose'; pose: Pose; floor: number; touches: Touches; version: number };
let sk: Skeleton, share: 'body' | 'detail', latest = 0;

self.onmessage = async ({ data }: MessageEvent<ToBody>) => {
  if (data.type === 'init') { sk = new Skeleton(data.bones, data.rig); share = data.share; return; }
  latest = data.version;
  await new Promise<void>((r) => setTimeout(r, 90)); // let a moving slider settle
  if (latest !== data.version) return;
  sk.solve(data.pose);
  const skin = growSkin(sk, data.floor, 0.0125, true, data.touches, share);
  self.postMessage({ version: data.version, share, ...skin }, { transfer: Object.values(skin).map((a) => a.buffer) });
};
