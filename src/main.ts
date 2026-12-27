import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describeBone } from './names';

// World: +X is the hippo's forward, +Y up, +Z its right. Units are metres.
const BONE = new THREE.Color('#e6dcc4'), MODELLED = new THREE.Color('#6fa3c4');
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const label = document.querySelector<HTMLElement>('#bone')!;
const tint = document.querySelector<HTMLInputElement>('#tint')!;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#dfe5df');
const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 60);
const controls = new OrbitControls(camera, canvas);
controls.maxPolarAngle = Math.PI * 0.53;
controls.minDistance = 0.6;
controls.maxDistance = 14;

scene.add(new THREE.HemisphereLight('#ffffff', '#8b9689', 1.5));
const sun = new THREE.DirectionalLight('#fff4e0', 2.6);
sun.position.set(3, 5, 3.5);
sun.target.position.set(0.85, 0.4, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.006;
Object.assign(sun.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 1, far: 12 });
const rim = new THREE.DirectionalLight('#cfe4f2', 0.9);
rim.position.set(-3, 2, -4);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.22 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(sun, sun.target, rim, floor);

const target = new THREE.Vector3(0.98, 0.62, 0);
const VIEWS: Record<string, [number, number, number]> = {
  side: [0, 0.04, 1], front: [1, 0.04, 0], back: [-1, 0.04, 0], top: [0, 1, 0.001], quarter: [0.75, 0.32, 0.85],
};
function setView(name: string) {
  const fit = Math.max(1, 1.45 / camera.aspect); // stand further back on narrow screens
  controls.target.copy(target);
  camera.position.copy(target).addScaledVector(new THREE.Vector3(...VIEWS[name]).normalize(), 5 * fit);
  controls.update();
  draw();
}

let queued = false;
function draw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; renderer.render(scene, camera); });
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  draw();
}

type BoneMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const bones: BoneMesh[] = [];
let hovered: BoneMesh | null = null;
const isScan = (b: BoneMesh) => String(b.userData.source).startsWith('scan');
function paint() {
  for (const b of bones) {
    b.material.color.copy(tint.checked && !isScan(b) ? MODELLED : BONE);
    b.material.emissive.set(b === hovered ? '#7a4a10' : '#000000');
  }
  draw();
}

const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
const HINT = 'Point at a bone to name it';
function identify(e: PointerEvent) {
  if (!bones.length) return;
  pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  ray.setFromCamera(pointer, camera);
  const hit = (ray.intersectObjects(bones, false)[0]?.object as BoneMesh) ?? null;
  if (hit === hovered) return;
  hovered = hit;
  label.textContent = hit ? describeBone(hit.name) : HINT;
  if (hit) {
    const note = document.createElement('span');
    const s = String(hit.userData.source);
    note.textContent = s === 'scan' ? '  real scan' : s.startsWith('scan') ? '  real scan, mirrored' : '  modelled';
    label.append(note);
  }
  paint();
}
canvas.addEventListener('pointermove', (e) => { if (!e.buttons) identify(e); });
canvas.addEventListener('pointerdown', identify); // taps on touch screens

document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view!)));
tint.addEventListener('change', paint);
controls.addEventListener('change', draw);
addEventListener('resize', resize);
resize();
setView('quarter');

new GLTFLoader().load('./models/hippo_skeleton.glb', (gltf) => {
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = new THREE.MeshStandardMaterial({ roughness: 0.72 });
    o.castShadow = o.receiveShadow = true;
    bones.push(o as BoneMesh);
  });
  scene.add(gltf.scene);
  label.textContent = HINT;
  document.body.dataset.bones = String(bones.length);
  paint();
}, undefined, () => { label.textContent = 'The skeleton did not load. Reload the page to try again.'; });
