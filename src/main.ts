import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { HitMesh, Problem } from './collide';
import { Skeleton } from './kinematics';
import { describeBone, describeSource } from './names';
import { Panel } from './panel';
import poses from './poses.json';
import { buildRig, withFeet, type BoneInfo, type Pose, type Rig, type V3 } from './rig';
import type { ToWorker } from './worker';

// World: +X is the hippo's forward, +Y up, +Z its right. Units are metres.
const BONE = new THREE.Color('#e6dcc4'), MODELLED = new THREE.Color('#6fa3c4'), CRASH = new THREE.Color('#d4513f');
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
const rim = new THREE.DirectionalLight('#cfe4f2', 0.9);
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

const VIEWS: Record<string, [number, number, number]> = { side: [0, 0.04, 1], front: [1, 0.04, 0], back: [-1, 0.04, 0], top: [0, 1, 0.001], quarter: [0.75, 0.32, 0.85], drawing: [0.62, 0.1, -0.85] };
const extent = new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.4), new THREE.Vector3(2.4, 1.25, 0.4));
function setView(name: string) {
  const size = extent.getSize(new THREE.Vector3()), across = Math.max(size.x, size.z), half = Math.tan((camera.fov * Math.PI) / 360);
  const lit = name === 'drawing' ? -1 : 1; // light the side the camera is on
  sun.position.z = 3.5 * lit; rim.position.z = -4 * lit;
  extent.getCenter(controls.target);
  const d = Math.max((across * 0.62) / (half * camera.aspect), (Math.max(size.y, name === 'top' ? size.z : 0) * (stage.clientHeight < 480 ? 1.05 : 0.72)) / half) + across * 0.2; // small screens lose height to the captions
  camera.position.copy(controls.target).addScaledVector(new THREE.Vector3(...VIEWS[name]).normalize(), d);
  controls.update();
  draw();
}
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view!)));
controls.addEventListener('change', draw);
new ResizeObserver(resize).observe(stage);
resize();
setView('quarter');

type BoneMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const triangles = (g: THREE.BufferGeometry): Pick<HitMesh, 'position' | 'index'> => ({ position: Float32Array.from(g.getAttribute('position').array), index: Uint32Array.from(g.index!.array) });

async function start() {
  const loader = new GLTFLoader();
  const [shown, solid] = await Promise.all(['hippo_skeleton', 'hippo_collision'].map((n) => loader.loadAsync(`./models/${n}.glb`)));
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

  // rib cartilage is flexible: stretch each piece between its rib and its place on the breastbone
  const cartilage = new Map(bones.filter((b) => b.name.startsWith('costal')).map((b) => {
    const p = b.geometry.getAttribute('position'), v = new THREE.Vector3(), tip = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) if (v.fromBufferAttribute(p, i).lengthSq() > tip.lengthSq()) tip.copy(v);
    return [b, { tip, anchor: tip.clone().setFromMatrixPosition(at(b.name)).add(tip).applyMatrix4(at('sternum').clone().invert()) }];
  }));
  const lows = hits.map((h) => ({ i: sk.index.get(h.name)!, p: h.position }));
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q = new THREE.Quaternion();
  function applyPose() {
    sk.solve(pose);
    for (const b of bones) {
      const c = cartilage.get(b);
      if (!c) { b.matrix.copy(at(b.name)); continue; }
      v1.setFromMatrixPosition(at(b.name)); v2.copy(c.anchor).applyMatrix4(at('sternum')).sub(v1);
      const s = v2.length() / c.tip.length();
      b.matrix.compose(v1, q.setFromUnitVectors(c.tip.clone().normalize(), v2.normalize()), new THREE.Vector3(s, s, s));
    }
    // measure the pose, then rest its lowest point on the floor
    extent.makeEmpty();
    for (const { i, p } of lows) for (let k = 0; k < p.length; k += 3) extent.expandByPoint(v1.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(sk.world[i]));
    hippo.position.y = -extent.min.y;
    extent.translate(hippo.position);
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
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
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
  function changed(first: string | null) {
    applyPose();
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
  readLink();
  const panel = new Panel(rig, pose, changed);
  addEventListener('hashchange', () => { readLink(); panel.show(); changed(null); });
  const take = (next: Pose, view: string) => { for (const k of Object.keys(pose)) delete pose[k]; Object.assign(pose, next); panel.show(); changed(null); setView(view); };
  $('#reset').addEventListener('click', () => take({}, 'quarter'));
  document.querySelectorAll<HTMLButtonElement>('[data-pose]').forEach((b) => b.addEventListener('click', () => take((poses as Record<string, Pose>)[b.dataset.pose!], 'drawing')));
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
  setView('quarter');
}
start().catch((e) => { console.error(e); label.textContent = 'The skeleton did not load. Reload the page to try again.'; });
