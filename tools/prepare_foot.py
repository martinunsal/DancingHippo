"""Split the Dundee forefoot scan into named, simplified bones.
blender -b --factory-startup -P tools/prepare_foot.py -- data/raw/forefoot.glb data/low/forefoot.glb
Scan frame (mm): -Y front of the foot, +Z up the leg, -X outer side, so it is a right foot."""
import bpy, sys
import numpy as np
src, out = sys.argv[sys.argv.index('--') + 1:]
CENTRES = dict(  # approximate centre of every bone in the scan, used to name the pieces
    metapodial2=(33, 56, 62), metapodial3=(6, 22, 46), metapodial4=(-38, 23, 40), metapodial5=(-76, 40, 48),
    toe2_phalanx1=(42, 45, -18), toe2_phalanx2=(54, 20, -70), toe2_phalanx3=(66, 6, -100), toe3_phalanx1=(16, -8, -49), toe3_phalanx2=(20, -34, -102), toe3_phalanx3=(21, -68, -121),
    toe4_phalanx1=(-36, -8, -55), toe4_phalanx2=(-34, -39, -105), toe4_phalanx3=(-34, -76, -119), toe5_phalanx1=(-86, 21, -31), toe5_phalanx2=(-93, 1, -81), toe5_phalanx3=(-96, -22, -109),
    carpal_radial=(8, 65, 170), carpal_intermediate=(-48, 66, 172), carpal_ulnar=(-91, 64, 153), carpal_accessory=(-94, 103, 122), carpal_trapezium=(34, 91, 114), carpal_trapezoid=(22, 68, 133), carpal_capitate=(-4, 55, 123), carpal_hamate=(-52, 53, 120),
    sesamoid2a=(11, 42, 14), sesamoid3a=(-11, 32, -27), sesamoid3b=(22, 38, -27), sesamoid4a=(-53, 37, -30), sesamoid4b=(-29, 38, -30), sesamoid5a=(-54, 48, -2), sesamoid5b=(-70, 58, -2))
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
V, F, n = [], [], 0
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    M = np.array(o.matrix_world); k = len(o.data.vertices); v = np.empty(k * 3, np.float32); o.data.vertices.foreach_get('co', v)
    o.data.calc_loop_triangles(); f = np.empty(len(o.data.loop_triangles) * 3, np.int32); o.data.loop_triangles.foreach_get('vertices', f)
    V.append(v.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]); F.append(f.reshape(-1, 3) + n); n += k
V = np.concatenate(V); F = np.concatenate(F)
_, first, inv = np.unique(np.round(V / 3e-4).astype(np.int64), axis=0, return_index=True, return_inverse=True); V = V[first]; F = inv.ravel()[F]  # weld seams
lab = np.arange(len(V))
while True:  # flood-fill connected pieces
    m = lab[F].min(1); new = lab.copy()
    for i in range(3): np.minimum.at(new, F[:, i], m)
    new = new[new]
    if (new == lab).all(): break
    lab = new
ids, count = np.unique(lab[F[:, 0]], return_counts=True); used = set()
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
for i in ids[count > 1000]:
    f = F[lab[F[:, 0]] == i]; idx, f = np.unique(f, return_inverse=True); f = f.reshape(-1, 3); v = V[idx]; c = v.mean(0)
    name = min(CENTRES, key=lambda k: np.linalg.norm(c - CENTRES[k])); assert np.linalg.norm(c - CENTRES[name]) < 4 and name not in used, (name, c); used.add(name)
    me = bpy.data.meshes.new(name); me.vertices.add(len(v)); me.vertices.foreach_set('co', v.ravel()); me.loops.add(len(f) * 3); me.loops.foreach_set('vertex_index', f.ravel().astype(np.int32))
    me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(0, len(f) * 3, 3, dtype=np.int32)); me.update(); me.validate()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); d = o.modifiers.new('d', 'DECIMATE')
    d.ratio = min(1, (600 if name[0] == 's' else 2400 if name[0] == 'm' else 1500) / len(f)); bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='d')
assert used == set(CENTRES), set(CENTRES) - used
print('FOOT bones', len(used)); bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_materials='NONE')
