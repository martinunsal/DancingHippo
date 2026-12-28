import { Vector3 } from 'three';
import { Checker, type Problem } from '../src/collide';
import { centreOfMass, outline, overhang, weighUp } from '../src/balance';
import { growSkin, skinGauge } from '../src/body';
import { buildRig, withFeet, type Pose } from '../src/rig';
import poses from '../src/poses.json';
import { loadBones, loadHits } from './load';

const bones = withFeet(loadBones()), rig = buildRig(bones), hits = loadHits(), c = new Checker(bones, rig, hits);
let failed = 0;
const check = (what: string, ok: boolean, info = '') => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', what, info); };
const where = (pose: Pose, bone: string) => { c.sk.solve(pose); return new Vector3().setFromMatrixPosition(c.sk.world[c.sk.index.get(bone)!]); };
const say = (p: Problem[]) => p.map((x) => (x.kind === 'apart' ? `${x.joint} apart` : `${x.a}/${x.b}`)).join(', ');

check('standing has no problems', c.problems({}).length === 0, say(c.problems({})));
console.log('     touching when standing (ignored):', c.ignored.length, c.ignored.join(' '));
console.log('     contact points:', c.contacts.join(' '));

// each slider moves the right bone the way its label says
const moves = (id: string, bone: string, axis: 'x' | 'y' | 'z', sign: number) => { const d = where({ [id]: 20 }, bone)[axis] - where({}, bone)[axis]; check(`${id} + moves ${bone} ${sign > 0 ? '+' : '-'}${axis}`, d * sign > 0.01, d.toFixed(3)); };
moves('hipR.swing', 'tibia_fibula_R', 'x', 1); moves('hipR.spread', 'tibia_fibula_R', 'z', 1); moves('hipL.spread', 'tibia_fibula_L', 'z', -1);
for (const [s, sign] of [['R', 1], ['L', -1]] as const) for (const [j, f] of [['hip', 'hind'], ['shoulder', 'fore']]) { // turning out points the toes outward
  const aim = (p: Pose) => where(p, `${f}_toe3_phalanx3_${s}`).z - where(p, `${f}_metapodial3_${s}`).z, d = aim({ [`${j}${s}.twist`]: 20 }) - aim({});
  check(`${j}${s}.twist + points toes outward`, d * sign > 0.01, d.toFixed(3));
}
moves('kneeR.bend', 'hind_metapodial3_R', 'x', -1); moves('shoulderR.swing', 'radius_ulna_R', 'x', 1); moves('shoulderL.spread', 'radius_ulna_L', 'z', -1);
moves('elbowR.bend', 'fore_metapodial3_R', 'x', 1); moves('wristR.bend', 'fore_toe3_phalanx3_R', 'x', 1); moves('ankleR.bend', 'hind_toe3_phalanx3_R', 'y', -1); moves('ftoesR.bend', 'fore_toe3_phalanx3_R', 'y', -1);
moves('loin.bend', 'skull', 'y', 1); moves('chest.side', 'skull', 'z', 1); moves('neck.bend', 'skull', 'y', 1); moves('tail.bend', 'Ca14', 'y', 1); moves('tail.side', 'Ca14', 'z', 1); moves('body.pitch', 'skull', 'y', 1);

// bands, one-slider-at-a-time from standing
const t0 = performance.now(), bands: Record<string, [number, number][]> = {};
for (const d of rig.dofs) {
  if (d.joint === 'body') continue;
  const vals: number[] = []; for (let v = d.lo; v <= d.hi; v += 5) vals.push(v);
  const b = c.sweep({}, d.id, vals), red: [number, number][] = [];
  b.forEach((x, i) => { if (!x) return; const l = red.at(-1); if (l && l[1] === vals[i] - 5) l[1] = vals[i]; else red.push([vals[i], vals[i]]); });
  bands[d.id] = red;
  const up = vals.findIndex((v, i) => v > 0 && b[i]), down = vals.findLastIndex((v, i) => v < 0 && b[i]);
  const why = (i: number) => (i < 0 ? 'free' : `${vals[i]} ${say(c.problems({ [d.id]: vals[i] })).slice(0, 90)}`);
  if (!d.id.match(/L\./)) console.log(`     ${d.id.padEnd(16)} down: ${why(down)}  |  up: ${why(up)}`);
}
console.log(`     all bands in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
for (const id of ['hip', 'knee', 'shoulder', 'elbow']) for (const d of rig.dofs.filter((d) => d.joint === `${id}R`)) {
  const l = d.id.replace('R.', 'L.'), near = JSON.stringify(bands[d.id]) === JSON.stringify(bands[l]) || (bands[d.id].length === bands[l].length && bands[d.id].every((r, i) => Math.abs(r[0] - bands[l][i][0]) <= 10 && Math.abs(r[1] - bands[l][i][1]) <= 10));
  check(`${d.id} mirrors ${l}`, near, near ? '' : `${JSON.stringify(bands[d.id])} vs ${JSON.stringify(bands[l])}`);
}
// the ready-made poses
for (const set of poses as unknown as { name: string; on: string[]; lying?: boolean; balletic: Pose; plausible: Pose }[]) for (const kind of ['balletic', 'plausible'] as const) {
  const name = `${set.name} (${kind})`, pose = set[kind], p = c.problems(pose);
  if (kind === 'plausible') check(`${name} has no problems`, p.length === 0, say(p)); else console.log(`     ${name}:`, say(p));
  check(`${name}: every slider value exists and is in range`, Object.entries(pose).every(([k, v]) => { const d = rig.dofs.find((x) => x.id === k); return d && v >= d.lo && v <= d.hi; }));
  if (set.lying) { c.sk.solve(pose); const { far, touching } = weighUp(c.sk, hits); check(`${name} lies on the floor${kind === 'plausible' ? ', balanced' : ''}`, !pose['body.lift'] && (kind === 'balletic' || far === 0), [...touching].join(', ')); continue; }
  if (!set.on.length) { check(`${name} is in the air`, pose['body.lift'] > 0); continue; }
  c.sk.solve(pose);
  if (kind === 'plausible') check(`${name} is balanced`, weighUp(c.sk, hits).far === 0);
  const low = new Map<string, number>(), v = new Vector3();
  for (const h of hits) { const m = c.sk.world[c.sk.index.get(h.name)!]; let y = Infinity; for (let i = 0; i < h.position.length; i += 3) y = Math.min(y, v.set(h.position[i], h.position[i + 1], h.position[i + 2]).applyMatrix4(m).y); low.set(h.name, y); }
  const stands = (n: string) => set.on.some((x) => n.startsWith('hind_') && n.endsWith(`_${x}`)), foot = Math.max(...set.on.map((x) => Math.min(...[...low].filter(([n]) => n.startsWith('hind_') && n.endsWith(`_${x}`)).map((y) => y[1])))), rest = Math.min(...[...low].filter(([n]) => !stands(n)).map((x) => x[1]));
  check(`${name}: only the standing feet are on the floor`, rest - foot > 0.05, (rest - foot).toFixed(3));
}
// the body
c.sk.solve({});
{
  const t = performance.now(), { position, index } = growSkin(c.sk, 0, 0.0125, false), ms = performance.now() - t, edges = new Map<number, number>(), n = position.length / 3;
  for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) { const a = index[i + k], b = index[i + ((k + 1) % 3)]; edges.set(a * n + b, (edges.get(a * n + b) ?? 0) + 1); }
  let volume = 0; const p = (i: number) => new Vector3().fromArray(position, 3 * i);
  for (let i = 0; i < index.length; i += 3) volume += p(index[i]).dot(p(index[i + 1]).cross(p(index[i + 2]))) / 6;
  check('the skin is closed', [...edges.keys()].every((e) => edges.has((e % n) * n + Math.floor(e / n))));
  check('the skin faces outwards', volume > 0, `${(volume * 1000).toFixed(0)} litres, grown in ${ms.toFixed(0)} ms`);
}
for (const [name, pose] of [['standing', {}], ...(poses as unknown as { name: string; plausible: Pose }[]).map((p) => [p.name, p.plausible])] as [string, Pose][]) {
  c.sk.solve(pose);
  const gauge = skinGauge(c.sk), out: string[] = [], v = new Vector3();
  for (const h of hits) { const m = c.sk.world[c.sk.index.get(h.name)!]; let worst = 0; for (let i = 0; i < h.position.length; i += 9) worst = Math.max(worst, gauge(...(v.set(h.position[i], h.position[i + 1], h.position[i + 2]).applyMatrix4(m).toArray()))); if (worst > 0.005) out.push(`${h.name} ${(worst * 1000).toFixed(0)} mm`); }
  check(`${name}: no bones poke through the skin`, out.length === 0, out.join(', '));
}

// imbalance-o-meter
const square: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]], hull = outline(square);
check('outline drops inner points', hull.length === 4);
check('a point inside is balanced', overhang([0.5, 0.2], hull).far === 0);
check('a point outside is measured', Math.abs(overhang([1.3, 0.5], hull).far - 0.3) < 1e-9);
c.sk.solve({});
const com = centreOfMass(c.sk), toe = (s: string) => where({}, `${s}_toe3_phalanx3_R`).x;
const front = (com.x - toe('hind')) / (toe('fore') - toe('hind'));
check('standing: front legs carry a bit over half the weight', front > 0.5 && front < 0.7, front.toFixed(2));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
