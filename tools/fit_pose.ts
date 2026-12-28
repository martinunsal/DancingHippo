// Finds joint angles that make the skeleton match a drawing. Usage: npm run fit [seed]
// "drawn" gets as close as it can and only mildly dislikes collisions; "honest" may never enter the red.
import { Vector3 } from 'three';
import { Checker } from '../src/collide';
import { buildRig, withFeet, type Pose } from '../src/rig';
import { loadBones, loadHits } from '../tests/load';

const bones = withFeet(loadBones()), rig = buildRig(bones), hits = loadHits(), c = new Checker(bones, rig, hits), sk = c.sk;
let seed = Number(process.argv[2] ?? 1);
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const at = (n: string, v = new Vector3()) => v.setFromMatrixPosition(sk.world[sk.index.get(n)!]);
const deg = (r: number) => (r * 180) / Math.PI, side = (a: number, out = 0): [number, number, number] => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180), out];

// the skull's own long axis when standing: from its middle to its front
const skull = hits.find((h) => h.name === 'skull')!.position, mid = new Vector3(), tip = new Vector3(); let far = -9, n = 0;
for (let i = 0; i < skull.length; i += 3) far = Math.max(far, skull[i]);
for (let i = 0; i < skull.length; i += 3) { mid.x += skull[i]; mid.y += skull[i + 1]; if (skull[i] > far - 0.08) { tip.x += skull[i]; tip.y += skull[i + 1]; n++; } }
const muzzle = tip.divideScalar(n).sub(mid.divideScalar(skull.length / 3)).normalize();

// Arabesque, read off the drawing. Angles are in the side plane: 0 = forward, 90 = up, 180 = back. +z is the hippo's right.
type Aim = [what: string, from: string, to: string, dir: [number, number, number], weight: number];
const AIMS: Aim[] = [
  ['trunk', 'L4', 'C7', side(78), 2],
  ['standing thigh', 'femur_R', 'tibia_fibula_R', side(-84), 2], ['standing shin', 'tibia_fibula_R', 'ankle_R', side(-113), 2],
  ['trailing thigh', 'femur_L', 'tibia_fibula_L', side(217, -0.15), 2], ['trailing shin', 'tibia_fibula_L', 'ankle_L', side(188, -0.15), 2], ['trailing foot', 'ankle_L', 'hind_toe3_phalanx3_L', side(200, -0.15), 1],
  ['raised upper arm', 'humerus_R', 'radius_ulna_R', [0.3, 0.8, 0.4], 0.5], ['raised forearm', 'radius_ulna_R', 'wrist_R', [0.15, 1, 0.1], 2], ['raised hand', 'wrist_R', 'fore_toe3_phalanx3_R', [0.45, 0.9, 0], 0.7],
  ['back upper arm', 'humerus_L', 'radius_ulna_L', [-0.6, 0, -0.8], 0.7], ['back forearm', 'radius_ulna_L', 'wrist_L', [-0.75, 0, -0.65], 2], ['back hand', 'wrist_L', 'fore_toe3_phalanx3_L', [-0.75, -0.2, -0.65], 0.7],
  ['tail', 'Ca1', 'Ca14', side(188), 0.5],
];
const goals = AIMS.map((a) => new Vector3(...a[3]).normalize()), u = new Vector3(), w = new Vector3();
function errors(pose: Pose): [string, number, number][] {
  sk.solve(pose);
  const out = AIMS.map((a, i): [string, number, number] => [a[0], deg(at(a[2], u).sub(at(a[1], w)).angleTo(goals[i])), a[4]]);
  const turned = (bone: string, v: Vector3) => v.transformDirection(sk.world[sk.index.get(bone)!]);
  out.push(['muzzle', deg(turned('skull', u.copy(muzzle)).angleTo(w.set(...side(12)).normalize())), 1.5]);
  out.push(['sole flat', deg(turned('ankle_R', u.set(0, 1, 0)).angleTo(w.set(0, 1, 0))), 3], ['foot forward', deg(turned('ankle_R', u.set(1, 0, 0)).angleTo(w.set(1, 0, 0))), 0.5]);
  for (const [name, bone, k] of [['chest square', 'T5', 2.5], ['shoulders square', 'T1', 1], ['hips square', 'pelvis', 1.5]] as const) out.push([name, deg(turned(bone, u.set(0, 0, 1)).angleTo(w.set(0, 0, 1))), k]);
  return out;
}
const dofs = rig.dofs.filter((d) => !/L?R?\.?ftoes|htoesR/.test(d.id));
const fit = (p: Pose) => errors(p).reduce((t, [, e, k]) => t + k * (e / 10) ** 2, 0) + dofs.reduce((t, d) => t + (/^(loin|chest|neck|head)\.(twist|side|turn)|^blade/.test(d.id) ? 0.6 : 0.06) * ((p[d.id] ?? 0) / 30) ** 2, 0); // no bone stops spine twist or a sliding shoulder blade, but muscle would, so discourage both

/** Random search. `hit` is the price of each collision; Infinity forbids them. */
function improve(start: Pose, hit: number, seconds: number, first = 25) {
  const price = (p: Pose, limit: number) => { const f = fit(p); if (f >= limit || !hit) return f; const k = c.problems(p).length; return k ? f + hit * k : f; };
  let best = { ...start }, cost = price(best, Infinity), size = first; const end = performance.now() + seconds * 1000;
  while (performance.now() < end) {
    const p = { ...best }, count = rnd() < 0.4 ? 1 : rnd() < 0.6 ? 2 : 4, s = size * (0.05 + rnd());
    for (let i = 0; i < count; i++) { const d = dofs[Math.floor(rnd() * dofs.length)]; p[d.id] = Math.max(d.lo, Math.min(d.hi, (p[d.id] ?? 0) + (rnd() * 2 - 1) * s)); }
    const f = price(p, cost);
    if (f < cost) { best = p; cost = f; size = Math.min(40, size * 1.15); } else size = size < 1.5 ? first : size * 0.997; // widen again when stuck
  }
  return best;
}
function finish(best: Pose, honest: boolean) {
  for (const d of dofs) { const p = { ...best, [d.id]: Math.round(best[d.id] ?? 0) }; if (!honest || !c.problems(p).length) best = p; } // whole degrees
  return { best, cost: fit(best) };
}
const free = improve({}, 0, 4), drawn = improve(free, 0.5, 14);
let clean = drawn;
if (seed % 2) clean = {}; else for (const hit of [2, 6, 20]) clean = improve(clean, hit, 4);
while (c.problems(clean).length) clean = Object.fromEntries(Object.entries(clean).map(([k, v]) => [k, v * 0.95])); // back off towards standing until clear
clean = improve(clean, Infinity, 20);
for (const honest of [false, true]) {
  const { best, cost } = finish(honest ? clean : drawn, honest);
  const pose = Object.fromEntries(dofs.filter((d) => Math.round(best[d.id] ?? 0)).map((d) => [d.id, best[d.id]]));
  const e = errors(pose), low = (re: RegExp) => Math.min(...hits.filter((h) => re.test(h.name)).map((h) => { let y = 9; const m = sk.world[sk.index.get(h.name)!]; for (let i = 0; i < h.position.length; i += 3) y = Math.min(y, u.set(h.position[i], h.position[i + 1], h.position[i + 2]).applyMatrix4(m).y); return y; }));
  const foot = low(/^hind_.*_R$/), rest = low(/^(?!hind_.*_R$)/);
  console.log(JSON.stringify({ kind: honest ? 'honest' : 'drawn', cost: +cost.toFixed(2), clearance: +(rest - foot).toFixed(3), off: Object.fromEntries(e.map((x) => [x[0], Math.round(x[1])])), problems: c.problems(pose).map((p) => (p.kind === 'apart' ? `${p.joint} apart` : `${p.a}/${p.b}`)), pose }));
}
