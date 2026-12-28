import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { HitMesh, Problem } from './collide';
import type { ToBody } from './body-worker';
import { weighUp } from './balance';
import { EYES, type Surface, type Touches } from './body';
import { Skeleton } from './kinematics';
import { describeBone, describeSource } from './names';
import { Panel } from './panel';
import poses from './poses.json';
import { buildRig, withFeet, type BoneInfo, type Pose, type Rig, type V3 } from './rig';
import type { ToWorker } from './worker';
import BodyWorker from './body-worker.ts?worker&inline';
import LimitWorker from './worker.ts?worker&inline';

// World: +X is the hippo's forward, +Y up, +Z its right. Units are metres.
const BONE = new THREE.Color('#e6dcc4'), MODELLED = new THREE.Color('#6fa3c4'), CRASH = new THREE.Color('#d4513f');
/** Files packed into the page itself, when this is the single-file version (see tools/single_file.mjs). */
const packed = (path: string) => document.getElementById(`file:${path}`);
async function asset(path: string): Promise<ArrayBuffer> {
  const box = packed(path);
  if (!box) { const r = await fetch(`./${path}`); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.arrayBuffer(); }
  const bytes = Uint8Array.from(atob(box.textContent!), (c) => c.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const canvas = $<HTMLCanvasElement>('#view'), stage = $('main'), label = $('#bone'), tint = $<HTMLInputElement>('#tint');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#dfe5df');
const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 60);
const controls = new OrbitControls(camera, canvas);
controls.maxPolarAngle = Math.PI * 0.53;
controls.minDistance = 0.6;
controls.maxDistance = 16;

scene.add(new THREE.HemisphereLight('#ffffff', '#8b9689', 1.5));
const sun = new THREE.DirectionalLight('#fff4e0', 2.6);
sun.position.set(3, 6, 3.5);
sun.target.position.set(0.85, 0.6, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.006;
Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 14 });
const rim = new THREE.DirectionalLight('#e6eef2', 1.9); // bright enough that the far side reads well too
rim.position.set(-3, 2, -4);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.22 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(sun, sun.target, rim, floor);

let queued = false;
function draw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; renderer.render(scene, camera); });
}
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  draw();
}

const VIEWS: Record<string, [number, number, number]> = { side: [0, 0.04, 1], front: [1, 0.04, 0], back: [-1, 0.04, 0], top: [0, 1, 0.001], quarter: [0.75, 0.32, 0.85] };
const extent = new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.4), new THREE.Vector3(2.4, 1.25, 0.4));
function setView(name: string, room = extent) {
  const size = room.getSize(new THREE.Vector3()), across = Math.max(size.x, size.z), half = Math.tan((camera.fov * Math.PI) / 360);
  room.getCenter(controls.target);
  const d = Math.max((across * 0.62) / (half * camera.aspect), (Math.max(size.y, name === 'top' ? size.z : 0) * (stage.clientHeight < 480 ? 1.05 : 0.72)) / half) + across * 0.2; // small screens lose height to the captions
  camera.position.copy(controls.target).addScaledVector(new THREE.Vector3(...VIEWS[name]).normalize(), d);
  controls.update();
  draw();
}
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view!)));
controls.addEventListener('change', draw);
if (import.meta.env.DEV) Object.assign(window, { stage: { camera, controls } }); // lets test scripts aim the camera
new ResizeObserver(resize).observe(stage);
resize();
setView('quarter');

type BoneMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const triangles = (g: THREE.BufferGeometry): Pick<HitMesh, 'position' | 'index'> => ({ position: Float32Array.from(g.getAttribute('position').array), index: Uint32Array.from(g.index!.array) });

/** Give the skin fine creases. They are pinned to where the flesh sits when standing, so they stay put as it moves. */
function clothe(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 rest; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = rest;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRest;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float hide(vec3 p) { // wandering wrinkles that mostly run up and down, over a finer grain
        vec3 q = p + 0.02 * vec3(noise(p * 18.0), noise(p * 18.0 + 9.0), noise(p * 18.0 + 21.0));
        float a = abs(2.0 * noise(q * vec3(170.0, 60.0, 80.0)) - 1.0), b = abs(2.0 * noise(q * vec3(90.0, 210.0, 110.0) + 31.0) - 1.0), c = abs(2.0 * noise(q * 330.0) - 1.0);
        float patchy = 0.25 + 0.75 * smoothstep(0.35, 0.7, noise(p * 5.0));
        return -0.0005 * patchy * (1.0 - smoothstep(0.0, 0.28, a)) - 0.0003 * patchy * (1.0 - smoothstep(0.0, 0.3, b)) - 0.00012 * (1.0 - smoothstep(0.0, 0.4, c)); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition); float fade = 1.0 - smoothstep(0.002, 0.008, length(fwidth(vRest)));
        float h = hide(vRest), hx = dFdx(h), hy = dFdy(h); vec3 a = cross(py, normal), b = cross(normal, px); float det = dot(px, a);
        normal = normalize(abs(det) * normal + fade * sign(det) * (hx * a + hy * b)); }`);
  };
}

async function start() {
  const loader = new GLTFLoader();
  const [shown, solid] = await Promise.all(['hippo_skeleton', 'hippo_collision'].map((n) => asset(`models/${n}.glb`).then((data) => loader.parseAsync(data, ''))));
  const bones: BoneMesh[] = [], info: BoneInfo[] = [], hits: HitMesh[] = [];
  shown.scene.updateMatrixWorld(true);
  shown.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    info.push({ name: o.name, parent: o.parent instanceof THREE.Mesh ? o.parent.name : null, rest: new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).toArray() as V3 });
    bones.push(o as BoneMesh);
  });
  solid.scene.traverse((o) => { if (o instanceof THREE.Mesh) hits.push({ name: o.name.replace(/^hit_/, ''), ...triangles(o.geometry) }); });

  const all = withFeet(info), rig: Rig = buildRig(all), sk = new Skeleton(all, rig), pose: Pose = {};
  const hippo = new THREE.Group();
  for (const b of bones) {
    b.removeFromParent(); b.clear();
    b.material = new THREE.MeshStandardMaterial({ roughness: 0.72 });
    b.castShadow = b.receiveShadow = true;
    b.matrixAutoUpdate = false;
    hippo.add(b);
  }
  scene.add(hippo);
  const at = (n: string) => sk.world[sk.index.get(n)!];

  // the body: worked out in the background, drawn over the bones
  const flesh = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, transparent: true });
  const skin = new THREE.Mesh(new THREE.BufferGeometry(), flesh), mask = new THREE.Mesh(skin.geometry, new THREE.MeshBasicMaterial({ colorWrite: false }));
  mask.renderOrder = 1; skin.renderOrder = 2; // the mask hides the far side of the skin, so only the near side tints the bones
  skin.castShadow = true;
  hippo.add(mask, skin);
  if (import.meta.env.DEV) Object.assign((window as unknown as { stage: object }).stage, { wanted: () => bodyVersion });
  clothe(flesh);
  // eyes and toenails ride on the bones
  const extras: { mesh: THREE.Mesh; bone: string; offset: THREE.Matrix4 }[] = [];
  const attach = (mesh: THREE.Mesh, bone: string, offset: THREE.Matrix4) => { mesh.matrixAutoUpdate = false; mesh.castShadow = true; mesh.renderOrder = 2; hippo.add(mesh); extras.push({ mesh, bone, offset }); };
  const wet = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, transparent: true }), horn = new THREE.MeshStandardMaterial({ color: '#3a302c', roughness: 0.5, transparent: true });
  const resting = (n: string) => new THREE.Vector3(...all.find((b) => b.name === n)!.rest);
  const eyeball = (s: number) => { // coloured by angle from where the eye looks: pupil, amber iris, dark rim, off-white
    const g = new THREE.SphereGeometry(EYES.radius, 48, 90), p = g.getAttribute('position'), c = new THREE.Color(), tones: number[] = [];
    for (let i = 0; i < p.count; i++) { const a = 90 - Math.asin(p.getY(i) / EYES.radius) * 57.3; c.set(a < 11 ? '#0b0706' : a < 23 ? '#7a4a1e' : a < 27 ? '#1d110b' : '#a08c7e'); tones.push(c.r, c.g, c.b); }
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.75, 0.02, s).normalize()));
    g.setAttribute('color', new THREE.Float32BufferAttribute(tones, 3)); return g;
  };
  const lids = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.29, 0.175, 0.155), roughness: 0.55, transparent: true, side: THREE.DoubleSide });
  for (const s of [1, -1]) {
    const seat = new THREE.Matrix4().setPosition(new THREE.Vector3(EYES.at[0], EYES.at[1], s * EYES.at[2]).sub(resting('skull')));
    attach(new THREE.Mesh(eyeball(s), wet), 'skull', seat);
    for (const [up, cover, r] of [[1, 68, 1.12], [-1, 58, 1.09]]) { // an upper and a lower lid, each a cap over the eyeball
      const lid = new THREE.SphereGeometry(EYES.radius * r, 40, 20, 0, Math.PI * 2, 0, (cover * Math.PI) / 180).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(up > 0 ? -0.12 : 0.05, up, 0).normalize()));
      attach(new THREE.Mesh(lid, lids), 'skull', seat);
    }
  }
  const nail = new THREE.SphereGeometry(1, 20, 14).scale(0.02, 0.019, 0.021);
  for (const b of all) if (/toe\d_phalanx3_/.test(b.name)) attach(new THREE.Mesh(nail, horn), b.name, new THREE.Matrix4().setPosition(0.04, Math.max(b.rest[1], 0.026) - b.rest[1] + 0.001, 0));
  let look = 'see-through', bodyVersion = 0, ready = false;
  // the skeleton moves at once; the skin follows only when it is finished. Two workers share the job.
  const grown = new Map<string, Surface>(), growing = $('#growing'), touches: Touches = { bulge: false, rolls: false };
  const growers = (['body', 'detail'] as const).map((share) => {
    const w = new BodyWorker();
    w.postMessage({ type: 'init', bones: all, rig, share } satisfies ToBody);
    w.onmessage = ({ data }) => {
      if (data.version !== bodyVersion) return;
      grown.set(data.share, data);
      if (grown.size < 2) return;
      const a = grown.get('body')!, b = grown.get('detail')!, g = new THREE.BufferGeometry(), n = a.position.length / 3, index = new Uint32Array(a.index.length + b.index.length);
      for (const k of ['position', 'normal', 'color', 'rest'] as const) { const both = new Float32Array(a[k].length + b[k].length); both.set(a[k]); both.set(b[k], a[k].length); g.setAttribute(k, new THREE.BufferAttribute(both, 3)); }
      index.set(a.index); b.index.forEach((v, i) => (index[a.index.length + i] = v + n));
      g.setIndex(new THREE.BufferAttribute(index, 1));
      skin.geometry.dispose(); skin.geometry = mask.geometry = g;
      ready = true; document.body.dataset.skin = String(data.version);
      dress();
    };
    return w;
  });
  let sent: Extract<ToBody, { type: 'pose' }> | null = null;
  function grow(floor: number) {
    sent = { type: 'pose', pose: { ...pose }, floor, touches: { ...touches }, version: ++bodyVersion };
    ready = false; grown.clear(); dress();
    for (const w of growers) w.postMessage(sent);
  }
  for (const k of ['bulge', 'rolls'] as const) $<HTMLInputElement>(`#${k}`).addEventListener('change', (ev) => { touches[k] = (ev.currentTarget as HTMLInputElement).checked; if (sent) grow(sent.floor); });
  const looks = document.querySelectorAll<HTMLButtonElement>('[data-look]');
  function dress() {
    looks.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.look === look)));
    skin.visible = mask.visible = ready && look !== 'bones';
    growing.hidden = ready || look === 'bones';
    for (const b of bones) b.visible = !(ready && look === 'solid'); // a finished solid skin hides the bones completely
    for (const x of extras) x.mesh.visible = skin.visible;
    for (const x of [flesh, wet, horn, lids]) x.opacity = look === 'solid' ? 1 : 0.42;
    draw();
  }
  looks.forEach((b) => b.addEventListener('click', () => { look = b.dataset.look!; dress(); }));
  dress();

  // rib cartilage is flexible: stretch each piece between its rib and its place on the breastbone
  const cartilage = new Map(bones.filter((b) => b.name.startsWith('costal')).map((b) => {
    const p = b.geometry.getAttribute('position'), v = new THREE.Vector3(), tip = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) if (v.fromBufferAttribute(p, i).lengthSq() > tip.lengthSq()) tip.copy(v);
    return [b, { tip, anchor: tip.clone().setFromMatrixPosition(at(b.name)).add(tip).applyMatrix4(at('sternum').clone().invert()) }];
  }));
  const lows = hits.map((h) => ({ i: sk.index.get(h.name)!, p: h.position }));
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q = new THREE.Quaternion();
  // imbalance-o-meter: is the weight over the feet?
  const meter = $<HTMLInputElement>('#weigh'), needle = $('.gauge i'), verdict = $('#verdict');
  const plumb = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]), new THREE.LineDashedMaterial({ color: '#23302f', dashSize: 0.03, gapSize: 0.02 }));
  plumb.computeLineDistances();
  const spot = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.055, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial());
  spot.position.y = 0.004;
  scene.add(plumb, spot);
  function weigh(floorY: number, lift: number) {
    $('#meter').hidden = !meter.checked;
    plumb.visible = spot.visible = meter.checked;
    const { com, far, dir } = weighUp(sk, hits), cm = Math.round(far * 100), tilt = Math.abs(dir[0]) > Math.abs(dir[1]) ? (dir[0] > 0 ? 'forwards' : 'backwards') : dir[1] > 0 ? 'to its right' : 'to its left';
    plumb.position.set(com.x, 0, com.z); plumb.scale.y = com.y - floorY + lift;
    spot.position.x = com.x; spot.position.z = com.z;
    spot.material.color.set(lift || !far ? '#2f7fa8' : '#c23b2e');
    $('.gauge').classList.toggle('off', lift > 0);
    needle.style.left = `${Math.min(100, far * 100)}%`;
    const quip = cm < 10 ? 'Wobbly.' : cm < 25 ? 'Only cartoon physics can help.' : cm < 50 ? 'Clear the front row.' : 'Evacuate the theatre.';
    verdict.textContent = lift ? 'Airborne. Landing is a separate problem.' : !far ? 'Balanced. The weight is over the feet.' : `Weight is ${cm} cm past the feet, toppling ${tilt}. ${quip}`;
  }
  meter.addEventListener('change', () => applyPose());
  function applyPose() {
    sk.solve(pose);
    for (const b of bones) {
      const c = cartilage.get(b);
      if (!c) { b.matrix.copy(at(b.name)); continue; }
      v1.setFromMatrixPosition(at(b.name)); v2.copy(c.anchor).applyMatrix4(at('sternum')).sub(v1);
      const s = v2.length() / c.tip.length();
      b.matrix.compose(v1, q.setFromUnitVectors(c.tip.clone().normalize(), v2.normalize()), new THREE.Vector3(s, s, s));
    }
    for (const x of extras) x.mesh.matrix.multiplyMatrices(at(x.bone), x.offset);
    // measure the pose, then rest its lowest point on the floor
    extent.makeEmpty();
    for (const { i, p } of lows) for (let k = 0; k < p.length; k += 3) extent.expandByPoint(v1.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(sk.world[i]));
    const floorY = extent.min.y, lift = (pose['body.lift'] ?? 0) / 100;
    hippo.position.y = lift - floorY;
    extent.translate(hippo.position);
    weigh(floorY, lift);
    grow(lift ? -Infinity : floorY);
    draw();
  }

  let hovered: BoneMesh | null = null, crashed = new Set<string>();
  const isScan = (b: BoneMesh) => String(b.userData.source).startsWith('scan');
  function paint() {
    for (const b of bones) {
      b.material.color.copy(crashed.has(b.name) ? CRASH : tint.checked && !isScan(b) ? MODELLED : BONE);
      b.material.emissive.set(b === hovered ? '#7a4a10' : '#000000');
    }
    draw();
  }

  // collision work happens in the background, shared between a few workers
  let version = 0;
  const count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 2)), finished = new Set<number>();
  const workers = Array.from({ length: count }, (_, n) => {
    const w = new LimitWorker();
    w.onmessage = ({ data }) => {
      if (data.type === 'ready' || data.version !== version) return;
      if (data.type === 'band') panel.band(data.dof, data.red);
      if (data.type === 'done') { finished.add(n); if (finished.size === count) document.body.dataset.checked = String(version); }
      if (data.type === 'problems') {
        const list: Problem[] = data.problems;
        panel.problems(list);
        const socket = (id: string) => rig.joints.find((j) => j.id === id)!.socket!;
        crashed = new Set(list.flatMap((p) => (p.kind === 'touch' ? [p.a, p.b] : [socket(p.joint).on, socket(p.joint).ball])));
        paint();
      }
    };
    w.postMessage({ type: 'init', bones: all, rig, meshes: hits, share: [n, count] } satisfies ToWorker);
    return w;
  });

  let saving = 0;
  const link = () => { const p = rig.dofs.filter((d) => pose[d.id]).map((d) => `${d.id}=${pose[d.id]}`).join('&'); return location.pathname + location.search + (p ? `#${p}` : ''); };
  const same = (angles: Pose) => rig.dofs.every((d) => (pose[d.id] ?? 0) === (angles[d.id] ?? 0));
  function changed(first: string | null) {
    applyPose();
    for (const { button, angles } of picks) button.setAttribute('aria-pressed', String(same(angles)));
    finished.clear(); version++;
    panel.waiting();
    for (const w of workers) w.postMessage({ type: 'pose', pose: { ...pose }, version, first } satisfies ToWorker);
    clearTimeout(saving);
    saving = window.setTimeout(() => history.replaceState(null, '', link()), 300);
  }
  function readLink() {
    for (const k of Object.keys(pose)) delete pose[k];
    for (const [k, v] of new URLSearchParams(location.hash.slice(1))) {
      const d = rig.dofs.find((x) => x.id === k), n = Number(v);
      if (d && Number.isFinite(n)) pose[k] = Math.max(d.lo, Math.min(d.hi, n));
    }
  }
  // ready-made poses: a label and two versions each
  const picks: { button: HTMLButtonElement; entry: Entry; angles: Pose }[] = [], grid = document.createElement('div');
  grid.className = 'poses';
  interface Entry { id: string; name: string; means?: string; film?: string; balletic: Pose; plausible: Pose }
  // the frame a pose was read from, kept in view while its sliders are being changed
  const film = $('#film'), still = $<HTMLImageElement>('#film img'), enlarge = $('#film button');
  still.addEventListener('error', () => (film.hidden = true));
  enlarge.addEventListener('click', () => enlarge.setAttribute('aria-expanded', String(film.classList.toggle('big'))));
  function project(p?: Entry) {
    film.hidden = !p?.film;
    if (!p?.film) return;
    still.src = packed(`frames/${p.film}`)?.textContent ?? `./frames/${p.film}`; still.alt = `${p.name} as danced in Fantasia`;
    $('#film figcaption').replaceChildren(p.name, Object.assign(document.createElement('span'), { textContent: 'Fantasia (1940), © Disney' }));
  }
  let section = '';
  for (const p of poses as unknown as Entry[]) {
    const title = p.film ? 'From Fantasia' : 'From ballet class';
    if (title !== section) grid.append(Object.assign(document.createElement('h2'), { textContent: (section = title) }));
    grid.append(Object.assign(document.createElement('span'), { textContent: p.name, title: p.means ?? '' }));
    for (const kind of ['balletic', 'plausible'] as const) {
      const button = document.createElement('button');
      button.textContent = kind === 'balletic' ? 'Balletic' : 'Plausible';
      button.title = kind === 'balletic' ? 'What ballet asks for, even where bones collide' : 'The closest match found with no bones colliding, tipped until it balances';
      button.setAttribute('aria-label', `${p.name}, ${kind}`); button.dataset.pose = `${p.id}-${kind}`;
      button.addEventListener('click', () => { take(p[kind]); project(p); });
      grid.append(button); picks.push({ button, entry: p, angles: p[kind] });
    }
  }
  $('#poses').append(grid);
  readLink();
  const panel = new Panel(rig, pose, changed);
  addEventListener('hashchange', () => { readLink(); panel.show(); changed(null); project(picks.find((x) => same(x.angles))?.entry); });
  const take = (next: Pose) => { for (const k of Object.keys(pose)) delete pose[k]; Object.assign(pose, next); panel.show(); changed(null); };
  $('#reset').addEventListener('click', () => { take({}); project(); });
  $('#copy').addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    try { await navigator.clipboard.writeText(new URL(link(), location.href).href); b.textContent = 'Copied'; } catch { b.textContent = 'Copy failed'; }
    setTimeout(() => (b.textContent = 'Copy pose link'), 1500);
  });

  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2(), HINT = 'Point at a bone to name it, click to find its sliders';
  function identify(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(pointer, camera);
    const hit = (ray.intersectObjects(bones, false)[0]?.object as BoneMesh) ?? null;
    if (hit === hovered) return;
    hovered = hit;
    label.textContent = hit ? describeBone(hit.name) : HINT;
    if (hit) { const s = document.createElement('span'); s.textContent = `  ${describeSource(String(hit.userData.source))}`; label.append(s); }
    paint();
  }
  const jointOf = (name: string) => {
    for (let i = sk.index.get(name)!; i >= 0; i = sk.parent[i]) { const d = rig.dofs.find((x) => x.parts.some((p) => p.node === sk.names[i])); if (d) return d.joint; }
    return 'body';
  };
  let down = [0, 0];
  canvas.addEventListener('pointermove', (e) => { if (!e.buttons) identify(e); });
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; identify(e); });
  canvas.addEventListener('pointerup', (e) => { if (hovered && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) panel.reveal(jointOf(hovered.name)); });
  tint.addEventListener('change', paint);

  label.textContent = HINT;
  document.body.dataset.bones = String(bones.length);
  changed(null);
  project(picks.find((x) => same(x.angles))?.entry);
  setView('quarter', extent.clone().union(new THREE.Box3(new THREE.Vector3(-0.9, -0.15, -0.5), new THREE.Vector3(2, 3.05, 0.5)))); // leave headroom so upright poses fit without moving the camera
}
start().catch((e) => { console.error(e); label.textContent = 'The skeleton did not load. Reload the page to try again.'; });
