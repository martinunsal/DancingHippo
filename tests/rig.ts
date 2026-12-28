import { Vector3 } from 'three';
import { Checker, type Problem } from '../src/collide';
import { buildRig, withFeet, type Pose } from '../src/rig';
import { loadBones, loadHits } from './load';

const bones = withFeet(loadBones()), rig = buildRig(bones), c = new Checker(bones, rig, loadHits());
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
if (failed) { console.log(`${failed} failed`); process.exit(1); }
