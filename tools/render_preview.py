"""Preview renders: blender -b data/skeleton.blend -P tools/render_preview.py -- outdir"""
import bpy, sys, math
from mathutils import Vector
out = sys.argv[sys.argv.index('--') + 1]
sc = bpy.context.scene; cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
sc.render.engine = 'BLENDER_WORKBENCH'; s = sc.display.shading; s.light = 'STUDIO'; s.color_type = 'MATERIAL'; s.show_cavity = True
w = bpy.data.worlds.new('w'); w.color = (.05, .05, .06); sc.world = w; sc.render.resolution_x = 1280; sc.render.resolution_y = 800
for n, d, sc_ in (('side', (0, -1, 0), 2.9), ('front', (1, 0, 0), 2.1), ('top', (0, 0, 1), 2.9), ('quarter', (1, -1, .45), 2.6)):
    d = Vector(d).normalized(); cam.ortho_scale = sc_; co.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    if n == 'top': co.rotation_euler = (0, 0, 0)
    co.location = Vector((.85, 0, .58)) + d * 8; sc.render.filepath = f'{out}/{n}.png'; bpy.ops.render.render(write_still=True)
