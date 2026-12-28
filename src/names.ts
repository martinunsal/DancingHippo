const FIXED: Record<string, string> = {
  pelvis: 'Pelvis', sacrum: 'Sacrum', skull: 'Skull and jaw', sternum: 'Breastbone (sternum)', C1_atlas: 'Atlas (1st neck vertebra)', C2_axis: 'Axis (2nd neck vertebra)',
  scapula: 'Shoulder blade (scapula)', humerus: 'Upper arm (humerus)', radius_ulna: 'Forearm (radius and ulna)', femur: 'Thigh (femur)',
  tibia_fibula: 'Shin (tibia and fibula)', patella: 'Kneecap (patella)', calcaneus: 'Heel (calcaneus)', astragalus: 'Ankle (astragalus)',
  carpal_radial: 'Wrist (scaphoid)', carpal_intermediate: 'Wrist (lunate)', carpal_ulnar: 'Wrist (triquetrum)', carpal_accessory: 'Wrist (pisiform)',
  carpal_trapezium: 'Wrist (trapezium)', carpal_trapezoid: 'Wrist (trapezoid)', carpal_capitate: 'Wrist (capitate)', carpal_hamate: 'Wrist (hamate)',
};
const SPINE: Record<string, string> = { C: 'Neck vertebra', T: 'Thoracic vertebra', L: 'Lumbar vertebra', Ca: 'Tail vertebra' };

/** Turn a model node name such as "fore_toe3_phalanx1_L" into plain English. */
export function describeBone(node: string): string {
  const side = /_([LR])$/.exec(node)?.[1];
  const id = node.replace(/_[LR]$/, '');
  const prefix = side === 'L' ? 'Left ' : side === 'R' ? 'Right ' : '';
  const say = (s: string) => (prefix ? prefix + s[0].toLowerCase() + s.slice(1) : s);
  const key = id.replace(/^(fore|hind)_/, '');
  const limb = id.startsWith('fore_') ? 'front' : 'hind';
  let m: RegExpExecArray | null;
  if (FIXED[key]) return say(FIXED[key]);
  if ((m = /^(Ca|C|T|L)(\d+)$/.exec(id))) return `${SPINE[m[1]]} ${m[2]}`;
  if ((m = /^rib(\d+)$/.exec(id))) return say(`Rib ${m[1]}`);
  if ((m = /^costal_cartilage(\d+)$/.exec(id))) return say(`Rib cartilage ${m[1]}`);
  if ((m = /^metapodial(\d)$/.exec(key))) return say(`${limb} foot, long bone of toe ${m[1]}`);
  if ((m = /^toe(\d)_phalanx(\d)$/.exec(key))) return say(`${limb} toe ${m[1]}, segment ${m[2]}`);
  if ((m = /^sesamoid(\d)[ab]$/.exec(key))) return say(`${limb} foot, sesamoid of toe ${m[1]}`);
  return say(`Ankle (${key})`);
}

/** Say where a bone came from, using the source tag written by tools/build_skeleton.py. */
export function describeSource(source: string): string {
  const mirrored = source.endsWith('(mirrored)') ? ', mirrored' : '';
  if (source.startsWith('scan-foot')) return `real scan, University of Dundee${mirrored}`;
  if (source.startsWith('scan')) return `real scan, Lapworth Museum${mirrored}`;
  return source === 'adapted' ? 'stand-in, adapted from the front foot scan' : 'modelled';
}
