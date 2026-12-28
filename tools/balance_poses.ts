// Tips and rolls the plausible poses until the weight is over the feet, and saves them. Usage: npm run balance [pose ids]
// A lying pose may rest on any bone. Flat-footed poses may also bend the standing ankle, to keep the sole on the floor.
import { readFileSync, writeFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { overhang, weighUp } from '../src/balance';
import { Checker } from '../src/collide';
import { buildRig, withFeet, type Pose } from '../src/rig';
import { loadBones, loadHits } from '../tests/load';

type Entry = { id: string; name: string; on: string[]; lying?: boolean; balletic: Pose; plausible: Pose };
const FILE = 'src/poses.json', poses: Entry[] = JSON.parse(readFileSync(FILE, 'utf8'));
const bones = withFeet(loadBones()), rig = buildRig(bones), hits = loadHits(), c = new Checker(bones, rig, hits), up = new Vector3(0, 1, 0), v = new Vector3();
const tilt = (s: string) => (v.copy(up).transformDirection(c.sk.world[c.sk.index.get(`ankle_${s}`)!]).angleTo(up) * 180) / Math.PI;

for (const p of poses) {
  if ((!p.on.length && !p.lying) || (process.argv.length > 2 && !process.argv.includes(p.id))) continue;
  const base = p.plausible, get = (k: string) => base[k] ?? 0;
  c.sk.solve(base);
  const before = weighUp(c.sk, hits).far, flat = !p.lying && p.on.every((s) => tilt(s) < 12), pair = p.on.length > 1;
  const tries: { cost: number; pose: Pose; sole: number }[] = [];
  for (let tip = -40; tip <= 40; tip++) for (let roll = pair ? 0 : -20; roll <= (pair ? 0 : 20); roll++) for (let bend = flat ? -40 : 0; bend <= (flat ? 40 : 0); bend += 2) {
    if (flat && Math.abs(bend - tip) > 12) continue; // only bends that roughly undo the tip can help
    const pose: Pose = { ...base, 'body.pitch': get('body.pitch') + tip, 'body.roll': get('body.roll') + roll };
    if (bend) for (const s of p.on) pose[`ankle${s}.bend`] = get(`ankle${s}.bend`) + bend;
    c.sk.solve(pose);
    const sole = flat ? Math.max(...p.on.map(tilt)) : 0;
    tries.push({ cost: Math.hypot(tip, roll) + 0.2 * Math.abs(bend) + 3 * Math.max(0, sole - 3), pose, sole });
  }
  tries.sort((a, b) => a.cost - b.cost);
  const steady = (margin: number) => tries.find(({ pose }) => {
    c.sk.solve(pose);
    const { com, hull, touching, far } = weighUp(c.sk, hits);
    return !far && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([x, z]) => !overhang([com.x + x * margin, com.z + z * margin], hull).far)
      && (p.lying || [...touching].every((n) => n.startsWith('hind_') && p.on.some((s) => n.endsWith(`_${s}`)))) && !c.problems(pose).length;
  });
  const best = steady(0.01) ?? steady(0.004) ?? steady(0); // toe tips leave little room for a margin
  if (!best) { console.log(`${p.name}: no balanced version found`); continue; }
  console.log(`${p.name}: weight was ${(before * 100).toFixed(0)} cm out;`, Object.keys(best.pose).filter((k) => best.pose[k] !== get(k)).map((k) => `${k} ${get(k)} to ${best.pose[k]}`).join(', ') || 'no change', flat ? `(sole tilt ${best.sole.toFixed(0)}°)` : '');
  p.plausible = Object.fromEntries(Object.entries(best.pose).filter(([, x]) => x));
}
writeFileSync(FILE, `[\n${poses.map((p) => JSON.stringify(p)).join(',\n')}\n]\n`);
