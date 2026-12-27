"""Join and simplify one raw scan: blender -b --factory-startup -P tools/prepare_scan.py -- in.glb out.glb"""
import bpy, bmesh, sys
from mathutils import Matrix
src, out = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
ms = [o for o in bpy.data.objects if o.type == 'MESH']
for o in bpy.data.objects: o.select_set(False)
for o in ms:
    mw = o.matrix_world.copy(); o.parent = None; o.data.transform(mw); o.matrix_world = Matrix(); o.select_set(True)
bpy.context.view_layer.objects.active = ms[0]
if len(ms) > 1: bpy.ops.object.join()
o = bpy.context.view_layer.objects.active; n = len(o.data.polygons)
bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6 * max(o.dimensions)); bm.to_mesh(o.data); bm.free()
d = o.modifiers.new('d', 'DECIMATE'); d.ratio = min(1, 40000 / n); bpy.ops.object.modifier_apply(modifier='d')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_materials='NONE')
