"""Assemble the hippo skeleton (run: blender -b --factory-startup -P tools/build_skeleton.py).

World frame, metres: +X forward, +Y hippo's left, +Z up (glTF export turns this into Y-up).
Scanned bones are placed by matching joint centres and hinge axes measured on the scans.
Each bone is tagged with its source:
  scan      Lapworth Museum juvenile hippo
  scan-foot University of Dundee forefoot (another hippo, scaled to fit this forearm)
  adapted   Dundee forefoot bones reused as stand-ins for the hind foot
  modelled  built procedurally; proportions judged by eye from photographs and renders of museum mounts
"""
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = lambda *x: np.array(x, float)
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)
rad = math.radians
X, Y, Z = np.eye(3)
bpy.ops.wm.read_factory_settings(use_empty=True)
BONES = {}  # name -> dict(v, f, pivot, parent, source)

# ---------------------------------------------------------------- helpers
def add(name, vf, pivot, parent, source='modelled'):
    BONES[name] = dict(v=vf[0], f=vf[1], pivot=A(*pivot), parent=parent, source=source)

def mesh_obj(v, f):
    m = bpy.data.meshes.new('t'); m.from_pydata([tuple(p) for p in v], [], [tuple(q) for q in f]); m.update()
    o = bpy.data.objects.new('t', m); bpy.context.collection.objects.link(o); return o

def finish(o, mods):
    for kind, kw in mods:
        m = o.modifiers.new(kind, kind)
        for k, x in kw.items(): setattr(m, k, x)
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = ev.to_mesh()
    v = np.array([p.co for p in m.vertices]).reshape(-1, 3); f = [tuple(p.vertices) for p in m.polygons]
    ev.to_mesh_clear(); bpy.data.objects.remove(o); return v, f

def load_scan(name, faces):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{ROOT}/data/low/{name}.glb')
    new = set(bpy.data.objects) - before; o = [o for o in new if o.type == 'MESH'][0]
    M = np.array(o.matrix_world)
    v = np.array([p.co for p in o.data.vertices]) @ M[:3, :3].T + M[:3, 3]; f = [tuple(p.vertices) for p in o.data.polygons]
    for n in new: bpy.data.objects.remove(n)
    c = v.mean(0); o = mesh_obj(v - c, f)
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5)  # weld texture seams, otherwise normals are unreliable
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
    v, f = finish(o, [('DECIMATE', dict(ratio=min(1, faces / len(f))))]); return v + c, f

def frame(lateral, long):
    """Columns: hinge axis, long axis (made square to it), third axis."""
    a = unit(lateral); b = unit(long - a * np.dot(a, long)); return np.c_[a, b, np.cross(a, b)]

def rigid(src_o, src_lat, src_long, dst_o, dst_lat, dst_long):
    R = frame(dst_lat, dst_long) @ frame(src_lat, src_long).T
    return lambda p: (np.asarray(p) - src_o) @ R.T + dst_o

def tube(pts, ra, rb, side, n=14):
    """Swept ellipse. ra = half-width along `side`, rb = half-width across it."""
    pts = np.array(pts, float); k = len(pts); ra = np.broadcast_to(ra, k); rb = np.broadcast_to(rb, k); v = []; f = []
    side = np.broadcast_to(np.array(side, float), (k, 3)); T = np.gradient(pts, axis=0)
    for i in range(k):
        t = unit(T[i]); s = unit(side[i] - t * np.dot(side[i], t)); u = np.cross(t, s)
        for j in range(n):
            a = 2 * math.pi * j / n; v.append(pts[i] + s * ra[i] * math.cos(a) + u * rb[i] * math.sin(a))
    for i in range(k - 1):
        for j in range(n): f.append((i*n+j, i*n+(j+1) % n, (i+1)*n+(j+1) % n, (i+1)*n+j))
    f += [tuple(range(n))[::-1], tuple(range((k-1)*n, k*n))]; return np.array(v), f

def blob(c, r, axes=None, n=12):
    """Ellipsoid with radii r along the columns of `axes`."""
    axes = np.eye(3) if axes is None else axes; t = np.linspace(-1, 1, n); s = np.sqrt(np.clip(1 - t**2, .02, 1))
    return tube([A(*c) + axes[:, 0] * r[0] * x for x in t], r[1] * s, r[2] * s, axes[:, 1])

def fuse(parts, voxel=.004, smooth=6, faces=1500):
    v = []; f = []; n = 0
    for pv, pf in parts: v.append(pv); f += [tuple(i + n for i in q) for q in pf]; n += len(pv)
    o = mesh_obj(np.concatenate(v), f)
    v, f = finish(o, [('REMESH', dict(mode='VOXEL', voxel_size=voxel)), ('SMOOTH', dict(factor=.5, iterations=smooth))])
    tri = sum(len(q) - 2 for q in f)
    return finish(mesh_obj(v, f), [('DECIMATE', dict(ratio=min(1, faces / tri)))])

def longbone(p0, p1, side, w0, wm, w1, flat=.75, faces=700, extra=()):
    """Limb-type bone: flared ends, narrow shaft; `side` is the hinge direction."""
    p0, p1 = A(*p0), A(*p1); t = np.linspace(0, 1, 11); d = p1 - p0
    e0 = np.exp(-(t / .17)**2); e1 = np.exp(-((1 - t) / .15)**2); w = wm + (w0 - wm) * e0 + (w1 - wm) * e1
    w[0] *= .8; w[-1] *= .8
    s = unit(A(*side) - unit(d) * np.dot(side, unit(d)))
    parts = [tube([p0 + d * x for x in t], w, w * flat, s)]
    r = w1 * flat * .95  # rolling surface at the far end
    parts.append(tube([p1 - unit(d) * r * .7 + s * w1 * x for x in (-.95, -.5, 0, .5, .95)], r * A(.95, .9, 1.02, .9, .95), r * A(.95, .9, 1.02, .9, .95), d))
    return fuse(parts + list(extra), .0035, 4, faces)

def mirror(vf): return vf[0] * A(1, -1, 1), [q[::-1] for q in vf[1]]
def both(name, vf, pivot, parent, source='modelled', parent_sided=True):
    p = (lambda s: f'{parent}_{s}') if parent_sided else (lambda s: parent)
    add(name + '_R', vf, pivot, p('R'), source); add(name + '_L', mirror(vf), A(*pivot) * A(1, -1, 1), p('L'), source + (' (mirrored)' if source.startswith('scan') else ''))

def direction(deg_below, toward=1, out=0):
    """Unit vector in the sagittal plane, `deg_below` the horizon, pointing forward (1) or back (-1)."""
    return unit(A(toward * math.cos(rad(deg_below)), -math.tan(rad(out)), -math.sin(rad(deg_below))))
RIGHT = -Y

def settle(mover, fixed, centre, reach, gap=.003, it=150, turn=True, cap=.015):
    """Nudge a bone (small shift + turn) until its joint surface clears its neighbour by a cartilage-like gap."""
    v = np.array(mover[0]); near = np.linalg.norm(v - centre, axis=1) < reach; q = v[near] - centre; tr = BVHTree.FromPolygons([tuple(p) for p in fixed[0]], fixed[1])
    R = np.eye(3); t = np.zeros(3)
    for _ in range(it):
        w = q @ R.T; push = []; arm = []; sd = []
        for p in w + centre + t:
            loc, nrm, _, dist = tr.find_nearest(tuple(p)); d = (Vector(p) - loc).dot(nrm); d = math.copysign(dist, d) if dist < .03 else .03; sd.append(d)
            if d < gap: push.append(np.array(nrm) * (gap - d)); arm.append(p - centre - t)
        if not push or min(sd) > gap * .5 or np.linalg.norm(t) > cap: break
        push = np.array(push); arm = np.array(arm); t = t + push.mean(0) * .6
        if not turn: continue
        om = np.cross(arm, push).sum(0) / (arm**2).sum() * .3; R = np.array(Matrix.Rotation(np.linalg.norm(om), 3, Vector(om) if np.linalg.norm(om) > 1e-9 else Vector((1, 0, 0)))) @ R
    ang = math.degrees(math.acos(np.clip((np.trace(R) - 1) / 2, -1, 1))); print(f'CHECK settle: shift {1000*np.linalg.norm(t):.1f} mm, turn {ang:.1f} deg, min gap {1000*min(sd):.1f} mm')
    return lambda p: (np.asarray(p) - centre) @ R.T + centre + t

def seat(mover, fixed, centre, axis, steps=700):
    """Find the shift/tilt that best wraps a hinge notch round its spool: no overlap, smallest even gap."""
    g = np.random.default_rng(3); v = np.asarray(mover[0]) - centre; tr = BVHTree.FromPolygons([tuple(p) for p in fixed[0]], fixed[1])
    ax = np.abs(v @ axis); rd = np.linalg.norm(v - np.outer(v @ axis, axis), axis=1)
    notch = v[(rd < .037) & (ax < .05)]; body = v[np.linalg.norm(v, axis=1) < .10]; notch = notch[g.choice(len(notch), min(300, len(notch)), False)]; body = body[g.choice(len(body), min(900, len(body)), False)]
    def sd(p):
        loc, nrm, _, dist = tr.find_nearest(tuple(p)); return math.copysign(dist, (Vector(p) - loc).dot(nrm))
    move = lambda q, x: q @ np.array(Matrix.Rotation(np.linalg.norm(x[3:]) or 1e-12, 3, Vector(x[3:]) if np.any(x[3:]) else Vector((1, 0, 0)))).T + x[:3]
    def cost(x):
        b = np.array([sd(p) for p in move(body, x) + centre]); n = np.array([sd(p) for p in move(notch, x) + centre])
        return 60*np.mean(np.maximum(.002 - b, 0)) + np.mean(np.clip(n - .002, 0, .02)) + .004*np.linalg.norm(x[3:]), b.min()
    x = np.zeros(6); c, m = cost(x)
    for i in range(steps):
        k = .5**(i / steps * 5); y = x + g.normal(size=6) * k * np.r_[[.010]*3, [.10]*3] * (g.random(6) < .5); d, e = cost(y)
        if d < c: x, c, m = y, d, e
    print(f'CHECK seat: shift {1000*np.linalg.norm(x[:3]):.1f} mm, turn {math.degrees(np.linalg.norm(x[3:])):.1f} deg, min gap {1000*m:.1f} mm, cost {c:.4f}')
    return lambda p: move(np.asarray(p) - centre, x) + centre

# ---------------------------------------------------------------- hind limb (scans)
def tree(m): return BVHTree.FromPolygons([tuple(p) for p in m[0]], m[1])
def back_off(mover, fixed, d, most=.014, extra=.001):
    """Slide a bone along d until the two surfaces no longer cross."""
    t = tree(fixed); d = unit(d)
    for k in np.arange(0, most, .0005):
        if not t.overlap(tree((mover[0] + d*k, mover[1]))): break
    x = t.overlap(tree((mover[0] + d*k, mover[1])))
    if x: print('   CHECK crossing near', np.mean([mover[0][mover[1][j][0]] for _, j in x], axis=0).round(3), 'rel', (np.mean([mover[0][mover[1][j][0]] for _, j in x], axis=0) - mover[0].mean(0)).round(3))
    print(f'CHECK back off {1000*(k + extra):.1f} mm, still crossing: {len(t.overlap(tree((mover[0] + d*k, mover[1]))))}'); return d*(k + extra)
def relieve(model, scan, gap=.0018, faces=4000):
    """Carve a modelled bone so it clears a scanned one: subtract the scan, swollen by the joint gap."""
    o = mesh_obj(*scan); o.data.update(); n = np.array([x.normal for x in o.data.vertices]); bpy.data.objects.remove(o)
    cutter = mesh_obj(np.asarray(scan[0]) + n*gap, scan[1]); o = mesh_obj(*model)
    v, f = finish(o, [('BOOLEAN', dict(operation='DIFFERENCE', solver='EXACT', object=cutter, use_self=True))]); bpy.data.objects.remove(cutter)
    bm = bmesh.new(); o = mesh_obj(v, f); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); seen = set(); parts = []
    for a in bm.verts:
        if a in seen: continue
        stack, part = [a], set()
        while stack:
            q = stack.pop()
            if q in part: continue
            part.add(q); stack += [e.other_vert(q) for e in q.link_edges if e.other_vert(q) not in part]
        seen |= part; parts.append(part)
    big = max(parts, key=len); bmesh.ops.delete(bm, geom=[a for a in bm.verts if a not in big], context='VERTS'); bm.to_mesh(o.data); bm.free()
    v, f = finish(o, [('TRIANGULATE', {}), ('DECIMATE', dict(ratio=min(1, faces / len(f))))])
    print('CHECK relieve: pieces', len(parts), 'still crossing', len(tree((v, f)).overlap(tree(scan)))); return v, f
def fit_facets(mover, fixed, centre, facets, reach=.10, steps=700):
    """Best small shift/turn that lays the mover's joint facets on the fixed bone without overlap."""
    g = np.random.default_rng(1); v = np.asarray(mover[0]); t = tree(fixed); near = v[np.linalg.norm(v - centre, axis=1) < reach]; near = near[g.choice(len(near), min(900, len(near)), False)]
    fc = np.concatenate([v[np.linalg.norm(v - q, axis=1) < .020] for q in facets]); fc = fc[g.choice(len(fc), min(250, len(fc)), False)]
    def sd(p): loc, nrm, _, dist = t.find_nearest(tuple(p)); return math.copysign(dist, (Vector(p) - loc).dot(nrm))
    def move(q, x): a = np.linalg.norm(x[3:]); return (np.asarray(q) - centre) @ (np.array(Matrix.Rotation(a, 3, Vector(x[3:]))).T if a > 1e-9 else np.eye(3)) + x[:3] + centre
    def cost(x):
        b = np.array([sd(p) for p in move(near, x)]); n = np.array([sd(p) for p in move(fc, x)])
        return 60*np.mean(np.maximum(.0015 - b, 0)) + np.mean(np.clip(n - .0015, 0, .03)) + .003*np.linalg.norm(x[3:]), np.median(n)
    x = np.zeros(6); c = cost(x)
    for i in range(steps):
        y = x + g.normal(size=6) * .5**(i / steps * 5) * np.r_[[.010]*3, [.03, .20, .03]] * (g.random(6) < .5); d = cost(y)
        if d[0] < c[0]: x, c = y, d
    print(f'CHECK facets: shift {1000*np.linalg.norm(x[:3]):.1f} mm, turn {math.degrees(np.linalg.norm(x[3:])):.1f} deg, median gap {1000*c[1]:.1f} mm'); return lambda q: move(q, x)

FOOT = {}
_before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{ROOT}/data/low/forefoot.glb')
for o in set(bpy.data.objects) - _before:
    if o.type == 'MESH':
        M = np.array(o.matrix_world); v = np.array([p.co for p in o.data.vertices]) @ M[:3, :3].T + M[:3, 3]
        o2 = mesh_obj(np.c_[-v[:, 1], v[:, 0], v[:, 2]] / 1000, [tuple(p.vertices) for p in o.data.polygons]); bm = bmesh.new(); bm.from_mesh(o2.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o2.data); bm.free(); FOOT[o.name] = finish(o2, [])
for o in list(bpy.data.objects): bpy.data.objects.remove(o)

def pose_foot(scale, pitches):
    """Stand the scanned foot up: set long-bone and toe pitch (degrees below horizontal), all toes meeting one ground plane."""
    V = {k: v * scale for k, (v, f) in FOOT.items()}; key = lambda q: q[:, 2] - .7*q[:, 0]
    def ends(q): k = key(q); lo, hi = np.quantile(k, [.18, .82]); return q[k > hi].mean(0), q[k < lo].mean(0)
    def pitch(q): a, b = ends(q); return math.degrees(math.atan2(a[2] - b[2], b[0] - a[0]))
    def turn(q, deg, c): a = rad(deg); d = q - c; return np.c_[d[:, 0]*math.cos(a) + d[:, 2]*math.sin(a), d[:, 1], -d[:, 0]*math.sin(a) + d[:, 2]*math.cos(a)] + c
    row = np.concatenate([V[k][V[k][:, 2] > V[k][:, 2].max() - .010] for k in ('carpal_radial', 'carpal_intermediate', 'carpal_ulnar')]); top = row.mean(0)
    a0 = pitches[0] - pitch(V['metapodial3']); V = {k: turn(q, a0, top) - top for k, q in V.items()}; piv = {}
    def toe(t, extra):
        q = {j: V[f'toe{t}_phalanx{j}'] for j in (1, 2, 3)}; c = ends(V[f'metapodial{t}'])[1]; pv = {}
        for j in (1, 2, 3):
            tip = ends(q[j])[1] if j < 3 else q[j].mean(0)  # hoof bones are too stubby to have a clear axis, so aim their centre
            d = pitches[j] + extra*(1, .8, .3)[j-1] - math.degrees(math.atan2(c[2] - tip[2], tip[0] - c[0])); pv[j] = c
            for k in range(j, 4): q[k] = turn(q[k], d, c)
            c = ends(q[j])[1]
        return q, pv, min(x[:, 2].min() for x in q.values())
    ground = min(toe(3, 0)[2], toe(4, 0)[2])
    for t in (2, 3, 4, 5):
        q, pv, _ = min((toe(t, e) for e in np.arange(-25, 46, 1.)), key=lambda z: abs(z[2] - ground))
        piv[f'metapodial{t}'] = ends(V[f'metapodial{t}'])[0]
        for j in (1, 2, 3): V[f'toe{t}_phalanx{j}'] = q[j]; piv[f'toe{t}_phalanx{j}'] = pv[j]
    return V, piv, ground
FORE, FORE_PIV, fg = pose_foot(.80, (72, 42, 30, 20)); HIND, HIND_PIV, hg = pose_foot(.72, (64, 40, 28, 20))
u_mt = A(math.cos(rad(64)), 0, -math.sin(rad(64))); n_mt = A(-u_mt[2], 0, u_mt[0])  # hind foot axis and its front-facing normal
MT_TOP = np.mean([HIND_PIV['metapodial3'], HIND_PIV['metapodial4']], axis=0); TARSUS = .096
ANKLE_Z, WRIST_Z = (MT_TOP[2] - hg) - u_mt[2]*TARSUS, -fg + .002
fem_head, fem_knee = A(-.0859, 2.0695, 3.7895), A(.0720, 1.7156, 3.8700); fem_lat = A(.895, .045, -.44)
tib_knee = A(-.0909, 1.1238, .0391) + A(-.050, 0, 0); tib_ankle = A(.1705, 1.0791, -.0074) + A(.022, 0, 0); tib_lat = A(-.35, -.90, -.18)
d_fem, d_tib = direction(62, 1, 8), direction(68, -1, -1)
sag = lambda a, b, lat: np.linalg.norm((b - a) - unit(lat) * np.dot(b - a, unit(lat)))
L_fem, L_tib = sag(fem_head, fem_knee, fem_lat), sag(tib_knee, tib_ankle, tib_lat)
ACET = (A(-.1980, -1.8352, .5143), A(-.5315, -1.8458, .5200)); acet_c = (ACET[0] + ACET[1]) / 2; hip_half = np.linalg.norm(ACET[0] - ACET[1]) / 2
HIP = A(0, -hip_half, ANKLE_Z - d_tib[2] * L_tib - d_fem[2] * L_fem + .004)
lat_f = unit(RIGHT - .10 * X); TILT = 22
pf = unit(A(math.cos(rad(TILT)), 0, math.sin(rad(TILT))))
T = rigid(acet_c, A(.9998, .0191, -.0074), Y, HIP * A(1, 0, 1), RIGHT, pf); v, f = load_scan('pelvis', 18000); pel = (T(v), f); add('pelvis', pel, HIP * A(1, 0, 1), None, 'scan')
T = rigid(fem_head, fem_lat, fem_knee - fem_head, HIP, lat_f, d_fem); v, f = load_scan('femur', 12000); G = settle((T(v), f), pel, HIP, .06, turn=False); fem = (G(T(v)), f)
HIP = G(HIP); KNEE = G(T(fem_knee)); both('femur', fem, HIP, 'pelvis', 'scan', False)
T = rigid(tib_knee, tib_lat, tib_ankle - tib_knee, KNEE, lat_f, d_tib); v, f = load_scan('tibfib', 12000); G = settle((T(v), f), fem, KNEE, .10); both('tibia_fibula', (G(T(v)), f), KNEE, 'femur', 'scan'); ANKLE = G(T(tib_ankle))

# ---------------------------------------------------------------- sacrum (scan)
S1 = A(.215, 0, HIP[2] + .200); SAC_PITCH = 12
s1_scan = A(7.7508, 14.4272, -.2836); sr = unit(A(.5086, .8607, .0215)); s1_scan = s1_scan - sr * (np.dot(s1_scan, sr) - 16.3602)
sf = unit(A(math.cos(rad(SAC_PITCH)), 0, math.sin(rad(SAC_PITCH))))
T = rigid(s1_scan, sr, np.cross(Z, sr), S1, RIGHT, sf); v, f = load_scan('sacrum', 12000); add('sacrum', (T(v), f), S1, 'pelvis', 'scan'); SAC_TIP = T(A(8.0404, 14.2584, -.2963)) * A(1, 0, 1)

# ---------------------------------------------------------------- spine (modelled)
def vertebra(c, fwd, L, w, h, spine, lean, sw, tp, tp_dir, tp_w, arch=.034, zyg=.028, faces=1500, leaf=False, front=True):
    F = unit(fwd); U = np.cross(F, Y); U = U if U[2] > 0 else -U; at = lambda a, b, d: c + F * a + Y * b + U * d; P = []
    P.append(tube([at(L*x, 0, 0) for x in (-.47, -.42, -.2, 0, .2, .42, .5)], w/2*A(.9, 1, .86, .82, .86, 1, .8), h/2*A(.9, 1, .86, .82, .86, 1, .8), Y))
    top = h/2 + arch
    for s in (1, -1):
        P.append(tube([at(.05*L, s*w*.30, h*.30), at(0, s*w*.40, h/2+arch*.45), at(-.05*L, s*w*.22, top), at(-.05*L, 0, top+.006)], L*.30, .009, F))
        if front: P.append(blob(at(.47*L, s*zyg, top-.014), (.016, .012, .006), np.c_[F, Y, U])); P.append(blob(at(-.52*L, s*zyg*.9, top+.006), (.015, .011, .006), np.c_[F, Y, U]))
        if tp:
            e = unit(Y*s*tp_dir[1] + F*tp_dir[0] + U*tp_dir[2]); b = at(0, s*w*.38, h*.28)
            if leaf: P.append(tube([b + e*tp*x for x in (0, .2, .45, .7, .9, 1)], tp_w*A(.72, .80, 1, 1.02, .72, .35), A(.012, .008, .0065, .006, .006, .005), F))
            else: P.append(tube([b, b + e*tp*.5, b + e*tp*.9, b + e*tp], tp_w*A(1, .85, 1, .6), A(.013, .010, .011, .009), F))
    if spine:
        e = unit(U*math.cos(rad(lean)) - F*math.sin(rad(lean))); b = at(-.08*L, 0, top-.004)
        P.append(tube([b, b+e*spine*.35, b+e*spine*.7, b+e*spine*.93, b+e*spine], sw*A(1.12, .95, .92, 1.08, .86), A(.010, .0075, .0085, .0155, .012), F))
    return fuse(P, .004, 5, faces)

VERT = {}
def walk(start, items, heading, parent):
    """Lay vertebrae end to end moving forward; heading(i) gives pitch in degrees."""
    p = A(*start)
    for i, (name, L, kw) in enumerate(items):
        F = A(math.cos(rad(heading(i))), 0, math.sin(rad(heading(i)))); c = p + F * L / 2
        add(name, vertebra(c, F, L * .92, **kw), p, parent); VERT[name] = (c, F, L); p = p + F * L; parent = name
    return p, parent
items = [(f'L{n}', .066, dict(w=.078, h=.054, spine=.078, lean=2, sw=.027, tp=[.13, .165, .18, .15][n-1], tp_dir=(.22, 1, -.10), tp_w=.027, leaf=True)) for n in (4, 3, 2, 1)]
sp = np.interp(range(1, 16), [1, 3, 6, 10, 13, 15], [.135, .155, .135, .100, .085, .080]); ln = np.interp(range(1, 16), [1, 4, 10, 13, 15], [18, 30, 34, 20, 8])
items += [(f'T{n}', .061, dict(w=.070, h=.054, spine=sp[n-1], lean=ln[n-1], sw=np.interp(n, [1, 5, 12, 15], [.019, .021, .025, .026]), tp=.040, tp_dir=(0, 1, .45), tp_w=.015)) for n in range(15, 0, -1)]
items += [(f'C{n}', .047, dict(w=.070, h=.056, front=n > 3, faces=12000 if n == 3 else 1500, arch=.026 if n == 3 else .034, spine=A(.012, .05, .06, .08, .12)[n-3], lean=-6, sw=.013 if n == 3 else .016, tp=.044 if n == 3 else .068, tp_dir=(-.12, .85, -.60), tp_w=.0205 if n == 6 else .018, zyg=.036)) for n in range(7, 2, -1)]
pitch = lambda i: np.interp(i, [0, 4, 9, 14, 18, 20, 23], [12, 9, 2, -9, -14, -12, -6])
end, par = walk(S1 + sf * .004, items, pitch, 'sacrum')
# axis (C2) and atlas (C1): scans. Their files were rescaled on export; these factors restore the size recorded in the original OBJ files (mm).
KA, KX = .7609, 1.0691; ph = -4; F = A(math.cos(rad(ph)), 0, math.sin(rad(ph)))
v, f = load_scan('axis', 12000); T = rigid(A(.0075, .0125, -.040)*KX, -X, -Y, end + F*.004, RIGHT, F); C3 = (BONES['C3']['v'], BONES['C3']['f']); axv = (T(v*KX), f); sh = back_off(axv, C3, F, .008); axv = (axv[0] + sh, f); BONES['C3']['v'], BONES['C3']['f'] = relieve(C3, axv)
add('C2_axis', axv, end, par, 'scan'); AF = [T(A(-.0411, -.0481, -.0298)*KX) + sh, T(A(.0600, -.0462, -.0313)*KX) + sh]; J12 = (AF[0] + AF[1])/2
v, f = load_scan('atlas', 12000); F = A(math.cos(rad(ph - 4)), 0, math.sin(rad(ph - 4)))
T = rigid((A(-.0390, .0665, .0072) + A(-.0458, -.0635, .0089))/2*KA, -Y, X, J12 + F*.003, RIGHT, F); G = fit_facets((T(v*KA), f), axv, J12, [T(A(-.0390, .0665, .0072)*KA), T(A(-.0458, -.0635, .0089)*KA)]); atl = (G(T(v*KA)), f)
sh = back_off(atl, axv, F); atl = (atl[0] + sh, f); add('C1_atlas', atl, J12, 'C2_axis', 'scan'); OCC = G(T((A(.0425, -.0661, .0111) + A(.0442, .0750, .0074))/2*KA)) + sh
# tail
p, prev = SAC_TIP, 'sacrum'
for i in range(14):
    L = .052 * .965**i; h = -np.interp(i, [0, 3, 8, 13], [24, 30, 58, 80]); F = -A(math.cos(rad(h)), 0, -math.sin(rad(h))); w = .046 * .915**i; c = p + F*L/2
    P = [tube([c + F*L*x for x in (-.46, -.3, 0, .3, .46)], w/2*A(1, .85, .7, .85, 1), w/2*A(1, .85, .7, .85, 1)*.85, Y)]; up = np.cross(F, Y); up = up if up[2] > 0 or up[0] < 0 else -up
    if i < 8: P += [tube([c + Y*s*w*.3, c + Y*s*w*(1.35 - .12*i)], L*.27, .005, F) for s in (1, -1)] + [tube([c + up*w*.3, c + up*w*(.95 - .07*i)], L*.22, .005, F)]
    add(f'Ca{i+1}', fuse(P, .003, 3, 400), p, prev); prev = f'Ca{i+1}'; p = p + F*L

# ---------------------------------------------------------------- ribs, sternum (modelled)
n = np.arange(1, 16); W = np.interp(n, [1, 2, 3, 5, 8, 11, 13, 15], [.095, .125, .155, .222, .325, .355, .340, .300]); D = np.interp(n, [1, 2, 4, 8, 12, 15], [.36, .43, .52, .61, .61, .56])
END = np.interp(n, [1, 7, 11, 15], [156, 148, 122, 92]); SW = np.interp(n, [1, 4, 9, 15], [.03, .12, .24, .27]); RIBEND = {}
for i in n:
    c, F, L = VERT[f'T{i}']; th = np.radians(np.linspace(7, END[i-1], 26)); q = th / math.pi; w, d = W[i-1], D[i-1]; top = c + F*L*.45 + Z*.030
    y = w * np.sign(np.sin(th)) * np.abs(np.sin(th))**.80; z = -d/2 * (1 - np.sign(np.cos(th)) * np.abs(np.cos(th))**.90)
    pts = np.c_[top[0] - SW[i-1]*np.sin(q*math.pi*.55)*1.25, -y, top[2] + z]; pts[0] = c + F*L*.45 + A(0, -.036, .010)
    t = np.linspace(0, 1, 26); wide = np.interp(t, [0, .06, .25, .6, .85, 1], [.013, .013, .0205, .0215, .017, .013]) * np.interp(i, [1, 4, 8, 13, 15], [.95, 1, 1.08, 1.05, .8])
    out = np.c_[np.zeros(26), pts[:, 1], pts[:, 2] - (top[2] - d/2)]; along = np.cross(np.gradient(pts, axis=0), out)
    both(f'rib{i}', fuse([tube(pts, wide, .0070, along, 10), blob(pts[0], (.016, .014, .013)), blob(c + A(-.006, -.074, .046), (.014, .013, .012))], .004, 2, 900), pts[0], f'T{i}', 'modelled', False); RIBEND[i] = pts[-1]
sx = np.linspace(RIBEND[1][0] + .07, RIBEND[7][0] + .06, 7); sz = np.interp(sx, [sx[-1], sx[0]], [RIBEND[7][2] - .030, RIBEND[1][2] - .015])
P = [tube([A(sx[0]+dx, 0, sz[0]+dz) for dx, dz in ((.135, .062), (.115, .052), (.060, .024), (0, 0), (sx[1]-sx[0], sz[1]-sz[0]))], A(.007, .010, .010, .013, .020), A(.030, .040, .040, .034, .018), Y)]  # keeled prow
for a, b, za, zb in zip(sx[1:-1], sx[2:], sz[1:-1], sz[2:]): P.append(tube([A(a + (b-a)*k, 0, za + (zb-za)*k) for k in (0, .12, .5, .9, 1)], A(.026, .034, .027, .036, .030), A(.012, .015, .012, .015, .012), Y))
add('sternum', fuse(P, .004, 5, 2500), A(sx[0], 0, sz[0]), 'T1')
for i in range(1, 8):
    a, b = RIBEND[i], A(sx[i-1], -.018, sz[i-1]); m = (a + b)/2 + A(0, 0, -.012); both(f'costal_cartilage{i}', fuse([tube([a, m, b], .010, .007, X)], .0035, 2, 250), a, f'rib{i}', 'modelled')

# ---------------------------------------------------------------- fore limb (scans)
glen, dors = A(-3.7547, 3.5683, -1.3524), A(-4.095, 3.545, -1.375); scap_lat = A(-.1007, -.6496, .7536)
hum_head, hum_elb = A(2.2793, 11.8499, -.1341), A(2.1945, 11.6158, -.2490); hum_lat = A(-.862, -.224, .448)
rad_elb, rad_wrist = A(-.1000, -.0704, .1216), A(.1890, -.0482, .0600); rad_lat = A(-.392, -.918, .024)
d_sc, d_hu, d_ra = unit(A(math.cos(rad(63)), -.20, -math.sin(rad(63)))), direction(56, -1, 3), direction(84, 1, -2)
L_hu, L_ra = sag(hum_head, hum_elb, hum_lat), sag(rad_elb, rad_wrist, rad_lat)
WRIST_FIX = .0145; SHOULDER = A(VERT['T1'][0][0] - .035, -.258, WRIST_Z + WRIST_FIX - d_ra[2]*L_ra - d_hu[2]*L_hu); lat_a = unit(RIGHT + .06*X)
T = rigid(hum_head, hum_lat, hum_elb - hum_head, SHOULDER, lat_a, d_hu); v, f = load_scan('humerus', 12000); hum = (T(v), f); ELBOW = T(hum_elb)
v, f = load_scan('radulna', 12000); T = rigid(rad_elb, unit(A(-.31, -.934, -.03)), rad_wrist - rad_elb, ELBOW, lat_a, d_ra)
G = seat((T(v), f), hum, ELBOW, lat_a); r1 = (G(T(v)), f); K = settle(r1, hum, ELBOW, .11); rul = (K(r1[0]), f); WRIST = K(G(T(A(.1900, -.0340, .0480))))
T = rigid(A(-3.7093, 3.5756, -1.3693), scap_lat, glen - dors, SHOULDER, unit(RIGHT + .28*Z + .10*X), d_sc); v, f = load_scan('scapula', 12000)
G = settle((T(v), f), hum, SHOULDER, .12); both('scapula', (G(T(v)), f), G(T(A(-3.99, 3.55, -1.36))), 'T4', 'scan', False); both('humerus', hum, SHOULDER, 'scapula', 'scan'); both('radius_ulna', rul, ELBOW, 'humerus', 'scan')

# ---------------------------------------------------------------- skull (scan, jaw included)
sk_r = unit(A(.8641, -.4948, .0924)); sk_f = unit(np.cross(Z, sk_r)); sk_u = np.cross(sk_r, sk_f); v, f = load_scan('skull', 36000)
co = np.c_[v @ sk_f, v @ sk_r, v @ sk_u]; cond = sk_f*(-.343 + .012) + sk_r*(-.029) + sk_u*.118  # between the occipital condyles
SK_PITCH = -16; T = rigid(cond, sk_r, sk_f, OCC, RIGHT, A(math.cos(rad(SK_PITCH)), 0, math.sin(rad(SK_PITCH)))); skf = (T(v), f); G = settle(skf, (BONES['C1_atlas']['v'], BONES['C1_atlas']['f']), OCC, .16, cap=.03, turn=False); sk = (G(T(v)), f); at1 = tree((BONES['C1_atlas']['v'], BONES['C1_atlas']['f']))
def nod_range(c):
    n = 0
    for sgn in (1, -1):
        for a in range(4, 61, 4):
            R = np.array(Matrix.Rotation(rad(a*sgn), 3, 'Y')); sh = F * .003
            if at1.overlap(tree(((sk[0] - c) @ R.T + c + sh, f))): break
            n += 4
    return n
F = A(math.cos(rad(-8)), 0, math.sin(rad(-8))); U = A(-F[2], 0, F[0])
rng, NOD = max(((nod_range(OCC + F*a + U*b), tuple(OCC + F*a + U*b)) for a in np.arange(0, .061, .015) for b in (-.012, 0, .012)), key=lambda q: q[0]); print('CHECK nod range', rng, 'pivot offset', (A(*NOD) - OCC).round(3)); add('skull', sk, NOD, 'C1_atlas', 'scan')

# ---------------------------------------------------------------- front feet (Dundee scan)
PROX = np.concatenate([FORE[k] for k in ('carpal_radial', 'carpal_intermediate', 'carpal_ulnar')]); low_end = rul[0][rul[0][:, 2] < rul[0][:, 2].min() + .035]
mid2 = lambda q: (q.max(0) + q.min(0))[:2] / 2
WRIST = np.r_[mid2(low_end) - mid2(PROX), WRIST[2]]  # centre the wrist bones under the forearm
row = [FORE[k] + WRIST for k in ('carpal_radial', 'carpal_intermediate', 'carpal_ulnar')]; m, fs = 0, []
for q, k in zip(row, ('carpal_radial', 'carpal_intermediate', 'carpal_ulnar')): fs += [tuple(i + m for i in t) for t in FOOT[k][1]]; m += len(q)
RT = tree(rul); UP3 = ('carpal_radial', 'carpal_intermediate', 'carpal_ulnar')
def rise(q, f, step, most=.045):
    """How far a bone starting 25 mm low can rise before it touches the forearm."""
    z = 0
    while z < most and not RT.overlap(tree((q + Z*(z + step - .025), f))): z += step
    return z - .025
best = (1e9,)
for dx in np.arange(-.015, .0151, .005):      # slide the row to where all three bones nest best
    for dy in np.arange(-.015, .0151, .005):
        h = [rise(q + A(dx, dy, 0), FOOT[k][1], .003) for q, k in zip(row, UP3)]; score = max(h) - min(h) + .25*math.hypot(dx, dy)
        if score < best[0]: best = (score, dx, dy)
FS = A(best[1], best[2], 0); h = [rise(q + FS, FOOT[k][1], .0005) - .001 for q, k in zip(row, UP3)]; print('CHECK wrist slide mm', (1000*FS).round(1), 'rises', (1000*np.array(h)).round(1))
cross = lambda a, b: bool(tree((FORE[a], FOOT[a][1])).overlap(tree((FORE[b], FOOT[b][1]))))
base = dict(FORE)                             # the museum laid these out slightly apart: close each onto the forearm,
for ref in np.arange(np.median(h), min(h) - .003, -.001):   # keeping the rest of the foot as high as the middle bone allows
    for k, z in zip(UP3, h): FORE[k] = base[k] + Z*(z - ref)
    if not any(cross('carpal_intermediate', b) for b in ('carpal_hamate', 'carpal_capitate', 'carpal_trapezoid')): break
for k, side in (('carpal_ulnar', -Y), ('carpal_radial', Y)):
    for _ in range(12):
        if not cross(k, 'carpal_intermediate'): break
        FORE[k] = FORE[k] + side*.0005
FORE['carpal_accessory'] = FORE['carpal_accessory'] + FORE['carpal_ulnar'].mean(0) - base['carpal_ulnar'].mean(0); FS = FS + Z*ref
G2 = lambda q: np.asarray(q) + FS
def attach(kind, V, piv, shift, base_parent, base_pivot, source):
    for k, v in V.items():
        if kind == 'hind' and k.startswith('carpal'): continue
        t = k[8] if k.startswith('sesamoid') else None
        parent = f'{kind}_metapodial{t}' if t else base_parent if k.startswith(('carpal', 'metapodial')) else f'{kind}_{k[:-1]}{int(k[-1]) - 1}' if k[-1] != '1' else f'{kind}_metapodial{k[3]}'
        both(f'{kind}_{k}', (v + shift, FOOT[k][1]), base_pivot - Z*.016 if k.startswith('carpal') else (piv[k] if k in piv else v.mean(0)) + shift, parent, source)
FORE = {k: G2(q + WRIST) for k, q in FORE.items()}; FORE_PIV = {k: G2(q + WRIST) for k, q in FORE_PIV.items()}; WRIST = G2(WRIST); attach('fore', FORE, FORE_PIV, A(0, 0, 0), 'radius_ulna', WRIST, 'scan-foot')
print('CHECK fore foot shift', FS.round(4), 'toe lows', [round(min(FORE[f'toe{t}_phalanx{j}'][:, 2].min() for j in (1, 2, 3)), 4) for t in (2, 3, 4, 5)])

# ---------------------------------------------------------------- hind feet: modelled ankle, front-foot scans as stand-ins below it
ax = np.c_[n_mt, Y, u_mt]; at = lambda u, y, n: ANKLE + u_mt*(u + .008) + Y*y + n_mt*n
spool = lambda c, w, r: tube([c + Y*x*w for x in (-1, -.8, -.45, 0, .45, .8, 1)], r*A(.88, 1.04, .98, .84, .98, 1.04, .88), r*A(.88, 1.04, .98, .84, .98, 1.04, .88), X)
ast = (fuse([spool(at(.012, 0, .004), .030, .023), spool(at(.046, .004, .004), .027, .019), blob(at(.030, .002, .004), (.018, .025, .020), ax)], .002, 5, 12000)); tib = (BONES['tibia_fibula_R']['v'], BONES['tibia_fibula_R']['f']); ast = (ast[0] + u_mt*.004, ast[1])
for a in (0, -15, 15, -30, 30, 45): R = np.array(Matrix.Rotation(rad(a), 3, 'Y')); ast = relieve(ast, ((tib[0] - ANKLE) @ R.T + ANKLE, tib[1]), faces=9000 if a != 45 else 3000)  # clear through the joint's swing
 
both('astragalus', ast, ANKLE, 'tibia_fibula')
heel = [at(.062, -.026, -.002), at(.030, -.027, -.012), at(-.010, -.027, -.030), at(-.050, -.026, -.040), at(-.078, -.025, -.045), at(-.090, -.025, -.046)]
both('calcaneus', fuse([tube(heel, A(.016, .019, .015, .014, .020, .015), A(.018, .024, .022, .019, .023, .016), Y), blob(at(.024, -.012, -.016), (.012, .014, .014), ax)], .0035, 5, 1600), ANKLE, 'tibia_fibula')
both('hind_navicular', fuse([blob(at(.069, .017, .002), (.025, .023, .012), ax)], .003, 2, 500), ANKLE, 'tibia_fibula'); both('hind_cuneiform', fuse([blob(at(.081, .020, .002), (.024, .024, .011), ax)], .003, 2, 500), ANKLE, 'tibia_fibula')
both('hind_cuboid', fuse([blob(at(.074, -.020, .002), (.026, .018, .019), ax)], .003, 2, 600), ANKLE, 'tibia_fibula')
attach('hind', HIND, HIND_PIV, at(TARSUS - .008, 0, 0) - MT_TOP, 'tibia_fibula', ANKLE, 'adapted')
both('patella', fuse([blob(KNEE + d_fem*.012 + unit(A(1, 0, .35))*.066, (.037, .030, .018), np.c_[unit(A(-.35, 0, 1)), Y, unit(A(1, 0, .35))])], .004, 3, 500), KNEE, 'femur')

# ---------------------------------------------------------------- export
col = {'scan': (.86, .80, .68, 1), 'scan-foot': (.84, .70, .56, 1), 'adapted': (.62, .74, .62, 1), 'modelled': (.50, .66, .80, 1)}; mats = {}
for k, c in col.items():
    m = bpy.data.materials.new(k); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = c; b.inputs['Roughness'].default_value = .7; m.diffuse_color = c; mats[k] = m
low = min(b['v'][:, 2].min() for b in BONES.values()); objs = {}
for name, b in BONES.items():
    o = mesh_obj(b['v'] - b['pivot'], b['f']); o.name = name; o.data.name = name; o.data.materials.append(mats[b['source'].split()[0]]); o['source'] = b['source']
    for p in o.data.polygons: p.use_smooth = True
    objs[name] = o
for name, b in BONES.items():
    par = b['parent']; o = objs[name]; o.location = b['pivot'] - (BONES[par]['pivot'] if par else A(0, 0, low)); o.parent = objs[par] if par else None
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=f'{ROOT}/public/models/hippo_skeleton.glb', export_format='GLB', export_extras=True, export_yup=True)

# ---------------------------------------------------------------- checks
def bvh(n): b = BONES[n]; return BVHTree.FromPolygons([tuple(p) for p in b['v']], b['f'])
def gap(a, b, c, r):
    """Closest distance between two bones, sampling a's surface within r of the joint."""
    t = bvh(b); v = BONES[a]['v']; v = v[np.linalg.norm(v - c, axis=1) < r]; return min(t.find_nearest(tuple(p))[3] for p in v)
for a, b, c, r in (('skull', 'C1_atlas', OCC, .15), ('C1_atlas', 'C2_axis', J12, .15), ('C2_axis', 'C3', end, .15), ('fore_carpal_intermediate_R', 'radius_ulna_R', WRIST, .15), ('astragalus_R', 'tibia_fibula_R', ANKLE, .15), ('calcaneus_R', 'tibia_fibula_R', ANKLE, .2), ('sacrum', 'L4', S1, .15), ('L4', 'pelvis', S1, .3), ('femur_R', 'pelvis', HIP, .06), ('tibia_fibula_R', 'femur_R', KNEE, .09), ('humerus_R', 'scapula_R', SHOULDER, .07), ('radius_ulna_R', 'humerus_R', ELBOW, .08), ('sacrum', 'pelvis', S1, .3), ('Ca1', 'pelvis', SAC_TIP, .3)):
    print('CHECK joint', a, b, 'gap mm', round(1000*gap(a, b, c, r), 1), 'intersecting faces', len(bvh(a).overlap(bvh(b))))
scap_hits = sum(len(bvh('scapula_R').overlap(bvh(f'rib{i}_R'))) for i in range(1, 9)); print('CHECK scapula/rib intersections', scap_hits)
print('CHECK rib/rib', sum(len(bvh(f'rib{i}_R').overlap(bvh(f'rib{i+1}_R'))) for i in range(1, 15)), 'rib/pelvis', len(bvh('rib15_R').overlap(bvh('pelvis'))), 'humerus/ribs', sum(len(bvh('humerus_R').overlap(bvh(f'rib{i}_R'))) for i in range(1, 9)), 'femur/ribs', sum(len(bvh('femur_R').overlap(bvh(f'rib{i}_R'))) for i in range(9, 16)))
allv = np.concatenate([b['v'] for b in BONES.values()]); print('CHECK bones', len(BONES), 'tris', sum(len(q)-2 for b in BONES.values() for q in b['f']), 'size LWH', np.ptp(allv, axis=0).round(2), 'ground offset', round(low, 4), 'hip z', HIP[2].round(3), 'shoulder z', SHOULDER[2].round(3))
car = [k for k in FOOT if k.startswith('carpal')]; print('CHECK wrist bones crossing', [(a, b) for i, a in enumerate(car) for b in car[i+1:] if bvh(f'fore_{a}_R').overlap(bvh(f'fore_{b}_R'))])
print('CHECK foot lows', {k: round(min(b['v'][:, 2].min() for n, b in BONES.items() if n.startswith(k)), 4) for k in ('fore', 'hind')})
bpy.ops.wm.save_as_mainfile(filepath=f'{ROOT}/data/skeleton.blend')

# ---------------------------------------------------------------- collision copies: simplified, shrunk 2 mm to stand in for cartilage give
import json
for o in objs.values(): o.select_set(False)
HIT = {}; SCANNED = {n for n, b in BONES.items() if b['source'].split()[0] == 'scan'}
for name, b in BONES.items():
    if 'cartilage' in name or 'sesamoid' in name: continue
    n = {'skull': 5000, 'pelvis': 5000}.get(name, 2600 if name in SCANNED else 420)
    v, f = finish(mesh_obj(b['v'] - b['pivot'], b['f']), [('TRIANGULATE', {}), ('DECIMATE', dict(ratio=min(1, n / sum(len(q) - 2 for q in b['f']))))])
    if name.endswith('_L') and name[:-1] + 'R' in HIT: v, f = mirror(HIT[name[:-1] + 'R'])
    else:
        o = mesh_obj(v, f); o.data.update(); nr = np.array([x.normal for x in o.data.vertices]); bpy.data.objects.remove(o); v = v - nr * .002; HIT[name] = (v, f)
    o = mesh_obj(v, f); o.name = 'hit_' + name; o.location = b['pivot'] - A(0, 0, low); o.select_set(True)
bpy.ops.export_scene.gltf(filepath=f'{ROOT}/public/models/hippo_collision.glb', export_format='GLB', use_selection=True, export_materials='NONE', export_normals=False, export_texcoords=False)
yup = lambda a: [round(float(x), 5) for x in (a[0], a[2], -a[1])]
json.dump(dict(knee=yup(lat_f), elbow=yup(lat_a)), open(f'{ROOT}/src/hinges.json', 'w'))  # right-leg hinge axes, glTF frame, pointing right
print('CHECK collision tris', sum(len(o.data.polygons) for o in bpy.data.objects if o.name.startswith('hit_')))
