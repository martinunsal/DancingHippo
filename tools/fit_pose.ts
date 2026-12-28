// Finds joint angles that make the skeleton strike a ballet pose. Usage: npm run fit <pose> [seed] [sliders]
// Give a pattern such as '^(neck|head)' to start from the saved pose and adjust only the sliders it matches.
// "balletic" gets as close as it can and only mildly dislikes collisions; "plausible" may never enter the red.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { centreOfMass } from '../src/balance';
import { Checker } from '../src/collide';
import { buildRig, withFeet, type Pose } from '../src/rig';
import { loadBones, loadHits } from '../tests/load';

const bones = withFeet(loadBones()), rig = buildRig(bones), hits = loadHits(), c = new Checker(bones, rig, hits), sk = c.sk;
let seed = Number(process.argv[3] ?? 1);
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const at = (n: string, v = new Vector3()) => v.setFromMatrixPosition(sk.world[sk.index.get(n)!]);
const deg = (r: number) => (r * 180) / Math.PI, side = (a: number, out = 0): [number, number, number] => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180), out];

// the skull's own long axis when standing: from its middle to its front
const skull = hits.find((h) => h.name === 'skull')!.position, mid = new Vector3(), tip = new Vector3(); let far = -9, n = 0;
for (let i = 0; i < skull.length; i += 3) far = Math.max(far, skull[i]);
for (let i = 0; i < skull.length; i += 3) { mid.x += skull[i]; mid.y += skull[i + 1]; if (skull[i] > far - 0.08) { tip.x += skull[i]; tip.y += skull[i + 1]; n++; } }
const muzzle = tip.divideScalar(n).sub(mid.divideScalar(skull.length / 3)).normalize();

type Dir = [number, number, number];
type Aim = [what: string, from: string, to: string, dir: Dir, weight: number];
/** `right` is where the hippo's right side points when the trunk leans sideways; `lying` lists bones that should rest on the floor. */
interface Target { aims: Aim[]; muzzle: number | Dir; flat: string[]; toes?: Dir; on: string[]; mirror?: boolean; right?: Dir; headRight?: Dir; chinOnHands?: boolean; lying?: string[]; lift?: number }
// Angles given to side() are in the side plane: 0 = forward, 90 = up, 180 = back. +z is the hippo's right.
const leg = (s: string, thigh: Dir, shin: Dir, foot?: Dir): Aim[] => [[`thigh ${s}`, `femur_${s}`, `tibia_fibula_${s}`, thigh, 2], [`shin ${s}`, `tibia_fibula_${s}`, `ankle_${s}`, shin, 2], ...(foot ? [[`foot ${s}`, `ankle_${s}`, `hind_toe3_phalanx3_${s}`, foot, 1.5] as Aim] : [])];
const arm = (s: string, upper: Dir, fore: Dir, hand: Dir): Aim[] => [[`upper arm ${s}`, `humerus_${s}`, `radius_ulna_${s}`, upper, 0.6], [`forearm ${s}`, `radius_ulna_${s}`, `wrist_${s}`, fore, 2], [`hand ${s}`, `wrist_${s}`, `fore_toe3_phalanx3_${s}`, hand, 0.7]];
const trunk = (a: number | Dir): Aim => ['trunk', 'L4', 'C7', typeof a === 'number' ? side(a) : a, 2], tail = (a: number): Aim => ['tail', 'Ca1', 'Ca14', side(a), 0.5];
const POSES: Record<string, Target> = {
  // read off a drawing
  arabesque: { muzzle: 12, flat: ['R'], on: ['R'], aims: [trunk(78), tail(188), ...leg('R', side(-84), side(-113)), ...leg('L', side(217, -0.15), side(188, -0.15), side(200, -0.15)), ...arm('R', [0.3, 0.8, 0.4], [0.15, 1, 0.1], [0.45, 0.9, 0]), ...arm('L', [-0.6, 0, -0.8], [-0.75, 0, -0.65], [-0.75, -0.2, -0.65])] },
  // the rest follow the textbook position for a human dancer
  plie: { muzzle: 5, flat: ['R'], toes: [0.65, 0, 0.75], on: ['R', 'L'], mirror: true, aims: [trunk(88), tail(200), ...leg('R', [0.35, -0.45, 0.82], [-0.2, -0.9, -0.38]), ...arm('R', [0.35, -0.2, 0.9], [0.5, -0.1, 0.85], [0.6, -0.2, 0.75])] },
  pointe: { muzzle: 15, flat: [], on: ['R', 'L'], mirror: true, aims: [trunk(90), tail(200), ...leg('R', side(-88), side(-93), side(-90)), ...arm('R', [0.3, 0.75, 0.6], [0.2, 0.95, -0.2], [0.2, 0.7, -0.65])] },
  pirouette: { muzzle: 5, flat: [], on: ['R'], aims: [trunk(90), tail(200), ...leg('R', side(-88), side(-93), side(-90)), ...leg('L', [0.5, -0.2, -0.84], [-0.25, -0.75, 0.6], [0, -0.85, 0.5]), ...arm('R', [0.5, -0.3, 0.8], [0.8, 0.05, -0.6], [0.45, 0, -0.9]), ...arm('L', [0.5, -0.3, -0.8], [0.8, 0.05, 0.6], [0.45, 0, 0.9])] },
  jete: { muzzle: 15, flat: [], on: [], aims: [trunk(85), tail(190), ...leg('R', side(5), side(-3), side(-8)), ...leg('L', side(185), side(178), side(182)), ...arm('L', [0.7, 0.4, -0.5], [0.85, 0.5, -0.2], [0.9, 0.4, 0]), ...arm('R', [-0.2, 0.1, 0.95], [-0.3, 0.2, 0.9], [-0.3, 0, 0.95])] },
  // read by eye off frames of the film; each is in the hippo's own frame, whichever way she faces on screen
  penche: { muzzle: -12, flat: [], on: ['L'], aims: [trunk(27), tail(150), ...leg('L', side(-72), side(-104), side(-92)), ...leg('R', side(196, 0.1), side(170), side(172)), ...arm('L', [-0.7, 0.45, -0.5], [-0.8, 0.6, -0.15], [-0.4, 0.9, 0]), ...arm('R', [0.8, -0.55, 0.3], [-0.1, 0.45, -0.7], [-0.3, 0.35, -0.8])] },
  ballonne: { muzzle: 32, flat: [], on: [], lift: 15, aims: [trunk(82), tail(170), ...leg('L', side(-82), side(-100), side(-78)), ...leg('R', [0.75, -0.3, 0.55], [0.9, -0.1, -0.35], [1, 0.05, -0.15]), ...arm('R', [-0.75, -0.1, 0.7], [-0.9, 0, 0.35], [-0.6, 0.7, 0.3]), ...arm('L', [0.6, 0.2, -0.75], [0.8, 0.45, -0.35], [0.9, 0.3, -0.2])] },
  tour: { muzzle: 58, flat: [], on: [], lift: 15, aims: [trunk(88), tail(190), ...leg('L', side(-86), side(-93), side(-80)), ...leg('R', side(-86), side(-93), side(-80)), ...arm('R', [0.75, -0.35, 0.6], [0.35, 0.2, -0.9], [0, 0.4, -0.9]), ...arm('L', [0.75, -0.55, -0.6], [0.45, 0.05, 0.9], [0, 0.3, 0.9])] },
  chat: { muzzle: [0.9, -0.25, 0.1], flat: [], on: [], lift: 60, right: [0, 0.35, 0.94], aims: [trunk([0.05, 0.93, -0.35]), tail(190), ...leg('L', [-0.1, -0.85, 0.35], [-0.3, -0.85, 0.45], [0, -0.85, 0.5]), ...leg('R', [0.75, 0.1, 0.65], [-0.1, -0.6, -0.8], [0.4, -0.7, -0.6]), ...arm('R', [0, -0.45, 0.9], [0.15, -0.5, 0.85], [0.2, 0.15, 0.95]), ...arm('L', [0, -0.35, -0.9], [0.15, -0.15, -0.95], [0.2, 0.5, -0.85])] },
  elance: { muzzle: 45, flat: [], on: [], lift: 25, aims: [trunk(92), tail(200), ...leg('R', [0.4, -0.88, -0.2], [0.1, -0.95, -0.3], [0.45, -0.88, -0.1]), ...leg('L', [-0.35, -0.93, -0.05], [-0.75, 0, 0.6], [-0.8, 0.1, 0.55]), ...arm('R', [0.1, 0.45, 0.88], [0.15, 0.3, 0.93], [0.4, -0.15, 0.9]), ...arm('L', [0.1, 0.45, -0.88], [0.15, 0.3, -0.93], [0.4, -0.15, -0.9])] },
  retire: { muzzle: [0.9, -0.35, 0.1], flat: [], on: ['L'], right: [0, -0.16, 0.98], aims: [trunk([-0.35, 0.92, 0.15]), tail(190), ...leg('L', side(-86), side(-94), side(-90)), ...leg('R', [0.5, 0.82, 0.28], [0, -1, 0], [0.1, -1, 0]), ...arm('R', [-0.25, 0.1, 0.95], [-0.25, 0, 0.95], [-0.1, 0.35, 0.9]), ...arm('L', [0.25, 0, -0.95], [0.3, -0.1, -0.95], [0.3, -0.2, -0.93])] },
  barre: { muzzle: 45, flat: [], on: ['R'], aims: [trunk(32), tail(140), ...leg('R', side(-78), side(-106), side(-45)), ...leg('L', side(125, -0.1), side(148), side(150)), ...arm('L', [0.85, -0.25, -0.35], [0.8, 0.55, 0.05], [0.8, 0.5, 0.2]), ...arm('R', [0.85, -0.25, 0.35], [0.8, 0.55, -0.05], [0.8, 0.5, -0.2])] },
  terre: { muzzle: [0.83, 0.53, -0.15], headRight: [-0.2, 0.53, 0.82], chinOnHands: true, flat: [], on: [], lying: ['radius_ulna_R', 'radius_ulna_L', 'sternum', 'tibia_fibula_R', 'tibia_fibula_L'], aims: [trunk(6), tail(150), ...leg('R', [-0.92, -0.2, 0.3], [-0.6, 0.65, -0.4], [-0.75, 0.6, -0.2]), ...leg('L', [-0.92, -0.2, -0.3], [-0.8, 0.35, 0.45], [-0.9, 0.3, 0.2]), ...arm('R', [0.7, -0.6, 0.35], [0.45, 0.55, -0.7], [0.1, 0.2, -0.95]), ...arm('L', [0.7, -0.6, -0.35], [0.45, 0.5, 0.7], [0.1, 0.1, 0.95])] },
};
const T = POSES[process.argv[2] ?? 'arabesque'];
if (!T) throw new Error(`Poses: ${Object.keys(POSES).join(', ')}`);
const goals = T.aims.map((a) => new Vector3(...a[3]).normalize()), u = new Vector3(), w = new Vector3();
const air = ['Ca14', ...['R', 'L'].flatMap((s) => [`tibia_fibula_${s}`, `radius_ulna_${s}`, `fore_toe3_phalanx3_${s}`, ...(T.on.includes(s) ? [] : [`ankle_${s}`, `hind_toe3_phalanx3_${s}`])])];
/** Mirrored poses are searched on the right side only. */
const whole = (p: Pose): Pose => (T.mirror ? { ...p, ...Object.fromEntries(Object.entries(p).filter(([k]) => /R\./.test(k)).map(([k, v]) => [k.replace('R.', 'L.'), v])) } : p);
const heavy = hits.filter((h) => /^(pelvis|sternum|skull|humerus|radius_ulna|femur|patella|tibia_fibula)/.test(h.name));
const lowest = (h: (typeof hits)[number]) => { const m = sk.world[sk.index.get(h.name)!].elements, p = h.position; let y = Infinity; for (let i = 0; i < p.length; i += 9) y = Math.min(y, m[1] * p[i] + m[5] * p[i + 1] + m[9] * p[i + 2] + m[13]); return y; };
let steady = false; // the plausible search also wants the weight over the standing toes
function errors(pose: Pose): [string, number, number][] {
  sk.solve(whole(pose));
  const out = T.aims.map((a, i): [string, number, number] => [a[0], deg(at(a[2], u).sub(at(a[1], w)).angleTo(goals[i])), a[4]]);
  const turned = (bone: string, v: Vector3) => v.transformDirection(sk.world[sk.index.get(bone)!]);
  out.push(['muzzle', deg(turned('skull', u.copy(muzzle)).angleTo(w.set(...(typeof T.muzzle === 'number' ? side(T.muzzle) : T.muzzle)).normalize())), 1.5]);
  if (T.headRight) out.push(['head tilt', deg(turned('skull', u.set(0, 0, 1)).angleTo(w.set(...T.headRight).normalize())), 2.5]);
  if (T.chinOnHands) for (const s of ['R', 'L']) { // palm to the underside of the jaw
    const rest = bones[sk.index.get('skull')!].rest, jaw = w.set(1.9 - rest[0], 0.7 - rest[1], (s === 'R' ? 0.09 : -0.09) - rest[2]).applyMatrix4(sk.world[sk.index.get('skull')!]);
    out.push([`chin to hand ${s} (cm)`, Math.max(0, at(`fore_metapodial3_${s}`, u).distanceTo(jaw) - 0.1) * 100, 0.3]);
  }
  for (const s of T.flat) out.push(['sole flat', deg(turned(`ankle_${s}`, u.set(0, 1, 0)).angleTo(w.set(0, 1, 0))), 3], ['toes point', deg(turned(`ankle_${s}`, u.set(1, 0, 0)).angleTo(w.set(...(T.toes ?? [1, 0, 0])).normalize())), 0.5]);
  for (const [name, bone, k] of [['chest square', 'T5', 2.5], ['shoulders square', 'T1', 1], ['hips square', 'pelvis', 1.5]] as const) out.push([name, deg(turned(bone, u.set(0, 0, 1)).angleTo(w.set(...(T.right ?? [0, 0, 1])).normalize())), k]);
  if (T.on.length) { // everything but the standing feet stays off the floor
    const floor = Math.min(...T.on.map((s) => at(`hind_toe3_phalanx3_${s}`, u).y)), low = Math.min(...air.map((n) => at(n, u).y)) - floor;
    out.push(['too low (cm)', Math.max(0, 0.08 - low) * 100, 4]);
  }
  if (T.lying) {
    const y = new Map(heavy.map((h) => [h.name, lowest(h)])), floor = Math.min(...y.values());
    for (const n of T.lying) out.push([`${n} off the floor (cm)`, (y.get(n)! - floor) * 100, n.startsWith('radius') ? 5 : 1.5]);
  }
  if (steady && T.on.length) {
    const c = centreOfMass(sk, w); let x = 0, z = 0;
    for (const s of T.on) { at(`hind_toe3_phalanx3_${s}`, u); x += u.x / T.on.length; z += u.z / T.on.length; }
    out.push(['weight past the toes (cm)', Math.hypot(c.x - x, c.z - z) * 100, 5]);
  }
  return out;
}
const only = process.argv[4] ? new RegExp(process.argv[4]) : null;
const dofs = rig.dofs.filter((d) => (!only || only.test(d.id)) && d.id !== 'body.lift' && !d.id.startsWith('ftoes') && !T.flat.some((s) => d.id.startsWith(`htoes${s}`)) && !(T.mirror && (/L\./.test(d.id) || /\.(side|twist|turn|roll)$/.test(d.id) && !/R\./.test(d.id))));
const fit = (p: Pose) => errors(p).reduce((t, [, e, k]) => t + k * (e / 10) ** 2, 0) + dofs.reduce((t, d) => t + (/^(loin|chest|neck|head)\.(twist|side|turn)|^blade/.test(d.id) ? 0.6 : 0.06) * ((p[d.id] ?? 0) / 30) ** 2, 0); // no bone stops spine twist or a sliding shoulder blade, but muscle would, so discourage both

/** Random search. `hit` is the price of each collision; Infinity forbids them. */
function improve(start: Pose, hit: number, seconds: number, first = 25) {
  const price = (p: Pose, limit: number) => { const f = fit(p); if (f >= limit || !hit) return f; const k = c.problems(whole(p)).length; return k ? f + hit * k : f; };
  let best = { ...start }, cost = price(best, Infinity), size = first; const end = performance.now() + seconds * 1000;
  while (performance.now() < end) {
    const p = { ...best }, count = rnd() < 0.4 ? 1 : rnd() < 0.6 ? 2 : 4, s = size * (0.05 + rnd());
    for (let i = 0; i < count; i++) { const d = dofs[Math.floor(rnd() * dofs.length)]; p[d.id] = Math.max(d.lo, Math.min(d.hi, (p[d.id] ?? 0) + (rnd() * 2 - 1) * s)); }
    const f = price(p, cost);
    if (f < cost) { best = p; cost = f; size = Math.min(40, size * 1.15); } else size = size < 1.5 ? first : size * 0.997; // widen again when stuck
  }
  return best;
}
function finish(best: Pose, plausible: boolean) {
  for (const d of dofs) { const p = { ...best, [d.id]: Math.round(best[d.id] ?? 0) }; if (!plausible || !c.problems(whole(p)).length) best = p; } // whole degrees
  return { best, cost: fit(best) };
}
if (only) {
  const saved = (JSON.parse(readFileSync('src/poses.json', 'utf8')) as { id: string; balletic: Pose; plausible: Pose }[]).find((p) => p.id === process.argv[2])!;
  for (const kind of ['balletic', 'plausible'] as const) {
    steady = kind === 'plausible';
    const best = improve(saved[kind], steady ? Infinity : 0.5, steady ? 20 : 12, 15);
    for (const d of dofs) { const p = { ...best, [d.id]: Math.round(best[d.id] ?? 0) }; if (!steady || !c.problems(p).length) Object.assign(best, p); }
    console.log(JSON.stringify({ kind, cost: +fit(best).toFixed(2), off: Object.fromEntries(errors(best).map((x) => [x[0], Math.round(x[1])])), problems: c.problems(best).length, angles: Object.fromEntries(Object.entries(best).filter(([, v]) => v)) }));
  }
  process.exit();
}
const free = improve({}, 0, 4), close = improve(free, 0.5, 10);
steady = true;
let clean = close;
for (const hit of [2, 6, 20]) clean = improve(clean, hit, 4);
while (c.problems(whole(clean)).length) clean = Object.fromEntries(Object.entries(clean).map(([k, v]) => [k, v * 0.95])); // back off towards standing until clear
const starts = [improve(clean, Infinity, 9), improve({}, Infinity, 9)]; // from the balletic version, and afresh from standing
clean = improve(fit(starts[0]) < fit(starts[1]) ? starts[0] : starts[1], Infinity, 14);
for (const plausible of [false, true]) {
  steady = plausible;
  const { best, cost } = finish(plausible ? clean : close, plausible);
  const pose = whole(Object.fromEntries(dofs.filter((d) => Math.round(best[d.id] ?? 0)).map((d) => [d.id, best[d.id]])));
  const off = Object.fromEntries(errors(pose).map((x) => [x[0], Math.round(x[1])]));
  console.log(JSON.stringify({ pose: process.argv[2] ?? 'arabesque', kind: plausible ? 'plausible' : 'balletic', cost: +cost.toFixed(2), off, problems: c.problems(pose).map((p) => (p.kind === 'apart' ? `${p.joint} apart` : `${p.a}/${p.b}`)), angles: T.lift ? { ...pose, 'body.lift': T.lift } : pose }));
}
