import hinges from './hinges.json';

/**
 * The joints a user can move. Frame: +X forward, +Y up, +Z the hippo's right.
 * Every bone has no rotation when standing, so axes below are in that standing frame.
 */
export type V3 = [number, number, number];
export interface Part { node: string; axis: V3; k: number }
export interface Dof { id: string; joint: string; label: string; lo: number; hi: number; ends: [string, string]; parts: Part[]; unit?: string }
export interface Joint { id: string; label: string; group: string; note?: string; socket?: { on: string; ball: string } }
export interface BoneInfo { name: string; parent: string | null; rest: V3 } // rest = standing position in the world

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
const seq = (p: string, from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => `${p}${from - i}`);

/** Add wrist and ankle nodes so that each foot can turn as one piece. */
export function withFeet(bones: BoneInfo[]): BoneInfo[] {
  const at = new Map(bones.map((b) => [b.name, b]));
  const out = bones.map((b) => ({ ...b }));
  const extra: BoneInfo[] = [];
  for (const s of ['R', 'L']) {
    extra.push({ name: `wrist_${s}`, parent: `radius_ulna_${s}`, rest: at.get(`fore_carpal_intermediate_${s}`)!.rest });
    const w = at.get(`fore_carpal_intermediate_${s}`)!.rest;
    extra.push({ name: `midwrist_${s}`, parent: `wrist_${s}`, rest: [w[0], w[1] - 0.036, w[2]] }); // second wrist hinge, between the two rows of wrist bones
    extra.push({ name: `ankle_${s}`, parent: `tibia_fibula_${s}`, rest: at.get(`astragalus_${s}`)!.rest });
    for (const b of out) {
      if (b.parent === `radius_ulna_${s}`) b.parent = /carpal_(radial|intermediate|ulnar|accessory)_/.test(b.name) ? `wrist_${s}` : `midwrist_${s}`;
      if (b.parent === `tibia_fibula_${s}`) b.parent = `ankle_${s}`;
    }
  }
  const all = [...out, ...extra], byName = new Map(all.map((b) => [b.name, b])), done = new Set<string>(), sorted: BoneInfo[] = [];
  const visit = (b: BoneInfo) => { if (done.has(b.name)) return; if (b.parent) visit(byName.get(b.parent)!); done.add(b.name); sorted.push(b); };
  all.forEach(visit);
  return sorted; // parents always come first
}

export function buildRig(bones: BoneInfo[]) {
  const rest = new Map(bones.map((b) => [b.name, b.rest]));
  const along = (a: string, b: string): V3 => { const p = rest.get(a)!, q = rest.get(b)!; const d = p.map((v, i) => v - q[i]); const l = Math.hypot(...d); return d.map((v) => v / l) as V3; };
  const joints: Joint[] = [], dofs: Dof[] = [];
  const dof = (joint: string, id: string, label: string, lo: number, hi: number, ends: [string, string], parts: Part[]) => dofs.push({ id: `${joint}.${id}`, joint, label, lo, hi, ends, parts });

  joints.push({ id: 'body', label: 'Whole body', group: 'Body' });
  dof('body', 'pitch', 'Tip', -120, 120, ['nose down', 'nose up'], [{ node: 'pelvis', axis: Z, k: 1 }]);
  dof('body', 'roll', 'Roll', -180, 180, ['left', 'right'], [{ node: 'pelvis', axis: X, k: 1 }]);

  dofs.push({ id: 'body.lift', joint: 'body', label: 'Jump', lo: 0, hi: 120, ends: ['floor', 'high'], parts: [], unit: ' cm' }); // moves the whole hippo, not a joint

  const chain = (id: string, label: string, nodes: string[], bend: number, side: number, twist: number, note?: string) => {
    joints.push({ id, label, group: 'Spine', note });
    const k = 1 / nodes.length, all = (axis: V3, sign = 1) => nodes.map((node) => ({ node, axis, k: k * sign }));
    dof(id, 'bend', 'Bend', -bend, bend, ['down', 'up'], all(Z));
    dof(id, 'side', 'Side', -side, side, ['left', 'right'], all(Y, -1));
    dof(id, 'twist', 'Twist', -twist, twist, ['left', 'right'], all(X));
  };
  const guess = 'These bones are modelled, so treat the red as a rough guide.';
  chain('loin', 'Lower back', seq('L', 4, 1), 120, 90, 60, guess);
  chain('chest', 'Rib cage', seq('T', 15, 1), 150, 120, 90, guess);
  chain('neck', 'Neck', [...seq('C', 7, 3), 'C2_axis'], 150, 120, 90, guess);
  joints.push({ id: 'head', label: 'Head', group: 'Spine', socket: { on: 'C1_atlas', ball: 'skull' } });
  dof('head', 'nod', 'Nod', -90, 90, ['down', 'up'], [{ node: 'skull', axis: Z, k: 1 }]);
  dof('head', 'turn', 'Tilt', -90, 90, ['left', 'right'], [{ node: 'C1_atlas', axis: X, k: 1 }]);
  joints.push({ id: 'tail', label: 'Tail', group: 'Spine', note: guess });
  dof('tail', 'bend', 'Lift', -120, 200, ['down', 'up'], seq('Ca', 14, 1).map((node) => ({ node, axis: Z, k: -1 / 14 })));
  dof('tail', 'side', 'Swing', -200, 200, ['left', 'right'], seq('Ca', 14, 1).map((node) => ({ node, axis: Y, k: 1 / 14 })));

  for (const s of ['R', 'L'] as const) {
    const m = s === 'R' ? 1 : -1, side = s === 'R' ? 'right' : 'left';
    const mir = (a: number[]): V3 => (s === 'R' ? [a[0], a[1], a[2]] : [-a[0], -a[1], a[2]]); // reflect a rotation axis across the midline
    const F = `Front ${side} leg`, H = `Hind ${side} leg`;
    const ball = (joint: string, node: string, next: string) => {
      dof(joint, 'swing', 'Swing', -150, 150, ['back', 'forward'], [{ node, axis: Z, k: 1 }]);
      dof(joint, 'spread', 'Spread', -90, 150, ['in', 'out'], [{ node, axis: X, k: -m }]);
      dof(joint, 'twist', 'Turn', -120, 120, ['in', 'out'], [{ node, axis: along(node, next), k: -m }]);
    };
    joints.push({ id: `blade${s}`, label: 'Shoulder blade', group: F });
    dof(`blade${s}`, 'swing', 'Swing', -90, 90, ['back', 'forward'], [{ node: `scapula_${s}`, axis: Z, k: 1 }]);
    dof(`blade${s}`, 'spread', 'Spread', -60, 90, ['in', 'out'], [{ node: `scapula_${s}`, axis: X, k: -m }]);
    joints.push({ id: `shoulder${s}`, label: 'Shoulder', group: F, socket: { on: `scapula_${s}`, ball: `humerus_${s}` } });
    ball(`shoulder${s}`, `humerus_${s}`, `radius_ulna_${s}`);
    joints.push({ id: `elbow${s}`, label: 'Elbow', group: F, socket: { on: `radius_ulna_${s}`, ball: `humerus_${s}` } });
    dof(`elbow${s}`, 'bend', 'Bend', -90, 120, ['straighten', 'bend'], [{ node: `radius_ulna_${s}`, axis: mir(hinges.elbow), k: 1 }]);
    joints.push({ id: `wrist${s}`, label: 'Wrist', group: F });
    dof(`wrist${s}`, 'bend', 'Bend', -120, 120, ['curl back', 'lift forward'], [{ node: `wrist_${s}`, axis: Z, k: 0.5 }, { node: `midwrist_${s}`, axis: Z, k: 0.5 }]);
    joints.push({ id: `ftoes${s}`, label: 'Toes', group: F });
    joints.push({ id: `hip${s}`, label: 'Hip', group: H, socket: { on: 'pelvis', ball: `femur_${s}` } });
    ball(`hip${s}`, `femur_${s}`, `tibia_fibula_${s}`);
    joints.push({ id: `knee${s}`, label: 'Knee', group: H, socket: { on: `tibia_fibula_${s}`, ball: `femur_${s}` } });
    dof(`knee${s}`, 'bend', 'Bend', -90, 130, ['straighten', 'bend'], [{ node: `tibia_fibula_${s}`, axis: mir(hinges.knee), k: -1 }, { node: `patella_${s}`, axis: mir(hinges.knee), k: -0.7 }]);
    joints.push({ id: `ankle${s}`, label: 'Ankle', group: H, note: 'The ankle bones are modelled, so treat the red as a rough guide.' });
    dof(`ankle${s}`, 'bend', 'Point', -90, 120, ['flex up', 'point'], [{ node: `ankle_${s}`, axis: Z, k: -1 }]);
    joints.push({ id: `htoes${s}`, label: 'Toes', group: H, note: 'These toes are stand-ins copied from the front foot.' });
    for (const [j, foot] of [[`ftoes${s}`, 'fore'], [`htoes${s}`, 'hind']])
      dof(j, 'bend', 'Curl', -120, 120, ['lift', 'curl'], [2, 3, 4, 5].flatMap((t) => [1, 2, 3].map((p) => ({ node: `${foot}_toe${t}_phalanx${p}_${s}`, axis: Z, k: -[0.6, 0.3, 0.1][p - 1] }))));
  }
  return { joints, dofs };
}
export type Rig = ReturnType<typeof buildRig>;
export type Pose = Record<string, number>; // degrees per dof id; missing means 0
