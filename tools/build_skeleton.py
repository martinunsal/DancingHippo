"""Assemble the hippo skeleton (run: blender -b --factory-startup -P tools/build_skeleton.py).

World frame, metres: +X forward, +Y hippo's left, +Z up (glTF export turns this into Y-up).
Scanned bones are placed by matching joint centres and hinge axes measured on the scans.
Bones with no scan are modelled procedurally and tagged source="modelled".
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
    add(name + '_R', vf, pivot, p('R'), source); add(name + '_L', mirror(vf), A(*pivot) * A(1, -1, 1), p('L'), source + (' (mirrored)' if source == 'scan' else ''))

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
ANKLE_Z, WRIST_Z = .185, .170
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
S1 = A(.215, 0, HIP[2] + .200); SAC_PITCH = 4
s1_scan = A(7.7508, 14.4272, -.2836); sr = unit(A(.5086, .8607, .0215)); s1_scan = s1_scan - sr * (np.dot(s1_scan, sr) - 16.3602)
sf = unit(A(math.cos(rad(SAC_PITCH)), 0, math.sin(rad(SAC_PITCH))))
T = rigid(s1_scan, sr, np.cross(Z, sr), S1, RIGHT, sf); v, f = load_scan('sacrum', 12000); add('sacrum', (T(v), f), S1, 'pelvis', 'scan'); SAC_TIP = T(A(8.0404, 14.2584, -.2963)) * A(1, 0, 1)

# ---------------------------------------------------------------- spine (modelled)
def vertebra(c, fwd, L, w, h, spine, lean, sw, tp, tp_dir, tp_w, arch=.034, zyg=.028, faces=1500):
    F = unit(fwd); U = np.cross(F, Y); U = U if U[2] > 0 else -U; at = lambda a, b, d: c + F * a + Y * b + U * d; P = []
    P.append(tube([at(L*x, 0, 0) for x in (-.47, -.42, -.2, 0, .2, .42, .5)], w/2*A(.9, 1, .86, .82, .86, 1, .8), h/2*A(.9, 1, .86, .82, .86, 1, .8), Y))
    top = h/2 + arch
    for s in (1, -1):
        P.append(tube([at(.05*L, s*w*.30, h*.30), at(0, s*w*.40, h/2+arch*.45), at(-.05*L, s*w*.22, top), at(-.05*L, 0, top+.006)], L*.30, .009, F))
        P.append(blob(at(.50*L, s*zyg, top-.006), (.018, .012, .008), np.c_[F, Y, U])); P.append(blob(at(-.52*L, s*zyg*.9, top+.002), (.018, .012, .008), np.c_[F, Y, U]))
        if tp:
            e = unit(Y*s*tp_dir[1] + F*tp_dir[0] + U*tp_dir[2]); b = at(0, s*w*.38, h*.28)
            P.append(tube([b, b + e*tp*.5, b + e*tp*.9, b + e*tp], tp_w*A(1, .85, 1, .6), A(.013, .010, .010, .008), F))
    if spine:
        e = unit(U*math.cos(rad(lean)) - F*math.sin(rad(lean))); b = at(-.08*L, 0, top-.004)
        P.append(tube([b, b+e*spine*.35, b+e*spine*.7, b+e*spine*.93, b+e*spine], sw*A(1.15, .95, .9, 1.05, .8), A(.010, .008, .008, .012, .009), F))
    return fuse(P, .004, 5, faces)

VERT = {}
def walk(start, items, heading, parent):
    """Lay vertebrae end to end moving forward; heading(i) gives pitch in degrees."""
    p = A(*start)
    for i, (name, L, kw) in enumerate(items):
        F = A(math.cos(rad(heading(i))), 0, math.sin(rad(heading(i)))); c = p + F * L / 2
        add(name, vertebra(c, F, L * .92, **kw), p, parent); VERT[name] = (c, F, L); p = p + F * L; parent = name
    return p, parent
items = [(f'L{n}', .066, dict(w=.078, h=.054, spine=.085, lean=2, sw=.026, tp=[.10, .13, .15, .15][n-1], tp_dir=(.12, 1, -.08), tp_w=.019)) for n in (4, 3, 2, 1)]
sp = np.interp(range(1, 16), [1, 3, 6, 10, 13, 15], [.17, .19, .16, .11, .085, .08]); ln = np.interp(range(1, 16), [1, 4, 10, 14, 15], [22, 32, 34, 12, 6])
items += [(f'T{n}', .061, dict(w=.070, h=.054, spine=sp[n-1], lean=ln[n-1], sw=.019 + .0004*n, tp=.040, tp_dir=(0, 1, .45), tp_w=.015)) for n in range(15, 0, -1)]
items += [(f'C{n}', .047, dict(w=.070, h=.056, spine=A(.04, .05, .06, .08, .12)[n-3], lean=-6, sw=.016, tp=.062, tp_dir=(-.15, .9, -.55), tp_w=.017, zyg=.036)) for n in range(7, 2, -1)]
pitch = lambda i: np.interp(i, [0, 4, 10, 15, 18, 20, 23], [3, 3, -1, -7, -6, 6, 14])
end, par = walk(S1 + sf * .004, items, pitch, 'sacrum')
# axis (C2): tooth-like dens and a tall keel; atlas (C1): ring with broad wings
ph = 14; F = A(math.cos(rad(ph)), 0, math.sin(rad(ph))); U = A(-F[2], 0, F[0]); at = lambda o, a, b, d: o + F*a + Y*b + U*d
c2 = end; P = [tube([at(c2, x, 0, 0) for x in (0, .01, .035, .065, .078)], A(.030, .036, .032, .052, .046), A(.026, .030, .026, .034, .028), Y), blob(at(c2, .090, 0, .004), (.028, .017, .014), np.c_[F, Y, U])]
P += [tube([at(c2, -.012, 0, .092), at(c2, .03, 0, .100), at(c2, .085, 0, .088)], .011, A(.036, .040, .026), Y)]
for s in (1, -1): P += [tube([at(c2, .035, s*.028, .015), at(c2, .035, s*.034, .042), at(c2, .035, s*.004, .068)], .026, .010, F), tube([at(c2, .03, s*.03, 0), at(c2, .012, s*.062, -.012)], .013, .009, F), blob(at(c2, -.008, s*.034, .055), (.017, .013, .009), np.c_[F, Y, U])]
add('C2_axis', fuse(P, .004, 5, 2200), c2, par)
c1 = at(c2, .080, 0, 0); a = np.linspace(0, 2*math.pi, 25); P = [tube([at(c1, .030, .046*math.sin(t), .024 + .046*math.cos(t)) for t in a], .026, .013, F)]
for s in (1, -1): P += [tube([at(c1, .028, s*.045, .012), at(c1, .024, s*.085, .006), at(c1, .018, s*.120, .000), at(c1, .014, s*.135, -.002)], A(.028, .036, .034, .020), A(.018, .011, .009, .007), F), blob(at(c1, .044, s*.036, .012), (.020, .020, .026), np.c_[F, Y, U])]
add('C1_atlas', fuse(P, .004, 5, 2200), c1, 'C2_axis'); OCC = at(c1, .072, 0, .012)
# tail
p, prev = SAC_TIP, 'sacrum'
for i in range(12):
    L = .046 * .955**i; h = -52 - 2.4*i; F = -A(math.cos(rad(h)), 0, -math.sin(rad(h))); w = .040 * .90**i; c = p + F*L/2
    P = [tube([c + F*L*x for x in (-.46, -.3, 0, .3, .46)], w/2*A(1, .85, .7, .85, 1), w/2*A(1, .85, .7, .85, 1)*.85, Y)]
    if i < 6: P += [tube([c + Y*s*w*.3, c + Y*s*w*(1.35 - .15*i)], L*.25, .005, F) for s in (1, -1)]
    add(f'Ca{i+1}', fuse(P, .003, 3, 350), p, prev); prev = f'Ca{i+1}'; p = p + F*L

# ---------------------------------------------------------------- ribs, sternum (modelled)
n = np.arange(1, 16); W = np.interp(n, [1, 2, 3, 5, 8, 11, 13, 15], [.095, .125, .155, .222, .325, .355, .340, .300]); D = np.interp(n, [1, 2, 4, 8, 12, 15], [.36, .43, .52, .61, .61, .56])
END = np.interp(n, [1, 7, 11, 15], [158, 150, 126, 100]); SW = np.interp(n, [1, 4, 9, 15], [.02, .08, .17, .20]); RIBEND = {}
for i in n:
    c, F, L = VERT[f'T{i}']; th = np.radians(np.linspace(7, END[i-1], 26)); q = th / math.pi; w, d = W[i-1], D[i-1]; top = c + F*L*.45 + Z*.030
    y = w * np.sign(np.sin(th)) * np.abs(np.sin(th))**.80; z = -d/2 * (1 - np.sign(np.cos(th)) * np.abs(np.cos(th))**.90)
    pts = np.c_[top[0] - SW[i-1]*np.sin(q*math.pi*.55)*1.25, -y, top[2] + z]; pts[0] = c + F*L*.45 + A(0, -.036, .010)
    t = np.linspace(0, 1, 26); wide = np.interp(t, [0, .06, .3, .7, 1], [.013, .012, .017, .022, .020]) * (1.12 if i in (4, 5, 6, 7, 8) else 1)
    out = np.c_[np.zeros(26), pts[:, 1], pts[:, 2] - (top[2] - d/2)]; along = np.cross(np.gradient(pts, axis=0), out)
    both(f'rib{i}', fuse([tube(pts, wide, .0085, along, 10), blob(pts[0], (.016, .014, .013)), blob(c + A(-.006, -.074, .046), (.014, .013, .012))], .004, 2, 900), pts[0], f'T{i}', 'modelled', False); RIBEND[i] = pts[-1]
sx = np.linspace(RIBEND[1][0] + .07, RIBEND[7][0] + .06, 7); sz = np.interp(sx, [sx[-1], sx[0]], [RIBEND[7][2] - .030, RIBEND[1][2] - .015])
P = [tube([A(sx[0]+.03, 0, sz[0]+.008), A(sx[0], 0, sz[0]), A(sx[1], 0, sz[1])], A(.008, .012, .018), A(.022, .034, .022), Y)]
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
SHOULDER = A(VERT['T1'][0][0] - .035, -.272, WRIST_Z + .015 - d_ra[2]*L_ra - d_hu[2]*L_hu); lat_a = unit(RIGHT + .06*X)
T = rigid(hum_head, hum_lat, hum_elb - hum_head, SHOULDER, lat_a, d_hu); v, f = load_scan('humerus', 12000); hum = (T(v), f); ELBOW = T(hum_elb)
v, f = load_scan('radulna', 12000); T = rigid(rad_elb, unit(A(-.31, -.934, -.03)), rad_wrist - rad_elb, ELBOW, lat_a, d_ra)
G = seat((T(v), f), hum, ELBOW, lat_a); r1 = (G(T(v)), f); K = settle(r1, hum, ELBOW, .11); rul = (K(r1[0]), f); WRIST = K(G(T(rad_wrist)))
T = rigid(A(-3.7093, 3.5756, -1.3693), scap_lat, glen - dors, SHOULDER, unit(RIGHT + .28*Z + .10*X), d_sc); v, f = load_scan('scapula', 12000)
G = settle((T(v), f), hum, SHOULDER, .12); both('scapula', (G(T(v)), f), G(T(A(-3.99, 3.55, -1.36))), 'T4', 'scan', False); both('humerus', hum, SHOULDER, 'scapula', 'scan'); both('radius_ulna', rul, ELBOW, 'humerus', 'scan')

# ---------------------------------------------------------------- skull (scan, jaw included)
sk_r = unit(A(.8641, -.4948, .0924)); sk_f = unit(np.cross(Z, sk_r)); sk_u = np.cross(sk_r, sk_f); v, f = load_scan('skull', 36000)
co = np.c_[v @ sk_f, v @ sk_r, v @ sk_u]; cond = sk_f*(-.343 + .012) + sk_r*(-.029) + sk_u*.118  # between the occipital condyles
SK_PITCH = -16; T = rigid(cond, sk_r, sk_f, OCC, RIGHT, A(math.cos(rad(SK_PITCH)), 0, math.sin(rad(SK_PITCH)))); skf = (T(v), f); G = settle(skf, (BONES['C1_atlas']['v'], BONES['C1_atlas']['f']), OCC, .16, cap=.03, turn=False); add('skull', (G(T(v)), f), OCC, 'C1_atlas', 'scan')

# ---------------------------------------------------------------- feet (modelled): four weight-bearing toes each
def foot(kind, J, parent, zdeg, Lm, Lp, carpals):
    splay = {2: 17, 3: 5, 4: -6, 5: -19}; off = {2: .049, 3: .018, 4: -.016, 5: -.049}   # toe 2 is the inner toe (+Y on the right foot)
    for blk, (c, r) in carpals.items(): both(f'{kind}_{blk}', fuse([blob(J + A(*c), r)], .0035, 3, 450), J, parent)
    base = J + A(*{'fore': (.012, 0, -.056), 'hind': (.052, 0, -.066)}[kind])
    for t in (2, 3, 4, 5):
        side = t in (2, 5); k = .84 if side else 1; yaw = rad(splay[t]); H = A(math.cos(yaw), math.sin(yaw), 0); hinge = np.cross(Z, H)
        p0 = base + A(-.012 if side else 0, off[t], 0); L = Lm*k; p1 = p0 + H*L*math.cos(rad(zdeg)) - Z*L*math.sin(rad(zdeg)); w = .0215 if side else .0245
        both(f'{kind}_metapodial{t}', longbone(p0, p1, hinge, w*1.05, w*.76, w*1.05), p0, f'{kind}_{list(carpals)[0]}')
        prev, rest = f'{kind}_metapodial{t}', p1[2] - .012; q = p1; drop = A(.55, .30, .15)*rest
        for j, l in enumerate(Lp):
            l = l*k; e = q + H*math.sqrt(max(l*l - drop[j]**2, (l*.5)**2)) - Z*drop[j]
            if j < 2: vf = longbone(q + (e-q)*.06, e, hinge, w*(1.02-.08*j), w*(.80-.05*j), w*(.90-.08*j), .72, 450)
            else: vf = fuse([tube([q + (e-q)*x for x in (.05, .3, .65, .92, 1.)], w*A(.80, .86, .92, .74, .4), w*A(.60, .52, .40, .28, .16), hinge)], .003, 3, 350)
            both(f'{kind}_toe{t}_phalanx{j+1}', vf, q, prev); prev = f'{kind}_toe{t}_phalanx{j+1}'; q = e
foot('fore', WRIST, 'radius_ulna', 58, .118, (.052, .034, .034), dict(
    carpal_radial=((.010, .024, -.018), (.028, .026, .018)), carpal_intermediate=((.012, -.004, -.018), (.028, .018, .018)), carpal_ulnar=((.004, -.031, -.016), (.026, .019, .019)),
    carpal_accessory=((-.036, -.036, -.012), (.026, .010, .015)), carpal_3=((.014, .016, -.044), (.027, .026, .014)), carpal_hamate=((.012, -.020, -.043), (.028, .027, .015))))
foot('hind', ANKLE, 'tibia_fibula', 47, .112, (.050, .033, .033), dict(
    astragalus=((.012, .006, -.012), (.034, .029, .032)), navicular=((.036, .016, -.042), (.024, .026, .014)), cuboid=((.030, -.021, -.040), (.028, .022, .021)), cuneiform=((.047, .018, -.056), (.020, .030, .011))))
heel = fuse([tube([ANKLE + A(*p) for p in ((.022, -.024, -.030), (-.015, -.026, -.016), (-.060, -.026, .006), (-.088, -.025, .022), (-.100, -.025, .028))], A(.015, .017, .013, .018, .013), A(.018, .025, .020, .024, .015), Y)], .004, 5, 1100)
both('calcaneus', heel, ANKLE, 'tibia_fibula'); both('patella', fuse([blob(KNEE + d_fem*.012 + unit(A(1, 0, .35))*.066, (.034, .026, .015), np.c_[unit(A(-.35, 0, 1)), Y, unit(A(1, 0, .35))])], .004, 3, 500), KNEE, 'femur')

# ---------------------------------------------------------------- export
col = {'scan': (.86, .80, .68, 1), 'modelled': (.50, .66, .80, 1)}; mats = {}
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
for a, b, c, r in (('skull', 'C1_atlas', OCC, .15), ('femur_R', 'pelvis', HIP, .06), ('tibia_fibula_R', 'femur_R', KNEE, .09), ('humerus_R', 'scapula_R', SHOULDER, .07), ('radius_ulna_R', 'humerus_R', ELBOW, .08), ('sacrum', 'pelvis', S1, .3)):
    print('CHECK joint', a, b, 'gap mm', round(1000*gap(a, b, c, r), 1), 'intersecting faces', len(bvh(a).overlap(bvh(b))))
scap_hits = sum(len(bvh('scapula_R').overlap(bvh(f'rib{i}_R'))) for i in range(1, 9)); print('CHECK scapula/rib intersections', scap_hits)
allv = np.concatenate([b['v'] for b in BONES.values()]); print('CHECK bones', len(BONES), 'tris', sum(len(q)-2 for b in BONES.values() for q in b['f']), 'size LWH', np.ptp(allv, axis=0).round(2), 'ground offset', round(low, 4), 'hip z', HIP[2].round(3), 'shoulder z', SHOULDER[2].round(3))
print('CHECK foot lows', {k: round(min(b['v'][:, 2].min() for n, b in BONES.items() if n.startswith(k)), 4) for k in ('fore', 'hind')})
bpy.ops.wm.save_as_mainfile(filepath=f'{ROOT}/data/skeleton.blend')
