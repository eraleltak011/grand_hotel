# Cycles GI bake for the interior zones.
#   Blender -b -P scripts/bake/bake.py -- scene.bin public/bake [zone ...] [--samples=N] [--stats]
#
# Input: the scene export from scripts/bake/export.mjs (three.js world space, three light units).
# Output per zone (public/bake/<zone>/):
#   lightmap.exr   irradiance E (three units, linear) of the static architecture's large surfaces
#   uv.bin         uint16 lightmap UVs of those triangles   } matched to runtime meshes via
#   manifest.json  meshes, triangle ranges, probe grid      } key = name|materials|tris|centre
#   probes.bin     float32 L1 irradiance probes (E(n) = a + b.n per colour) for everything else
#
# What is baked = everything the runtime does NOT draw as direct light:
#   indirect (bounce) light of the sun, the practical lamps and the glow spots
#   + direct AND indirect light of the sky (through the windows).
# The runtime keeps the sun, the pooled lamps and the glow spots as direct lights; it drops the
# window RectArea portals, the hemisphere fill and the diffuse part of the env probes (they were
# approximations of exactly this baked term), so nothing is counted twice.
import bpy, bmesh, numpy as np, json, sys, os, time, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
flags = {a.split('=')[0][2:]: (a.split('=')[1] if '=' in a else True) for a in argv if a.startswith('--')}
pos = [a for a in argv if not a.startswith('--')]
SRC, OUT = pos[0], pos[1]
ZONES = pos[2:] or None
SAMPLES = int(flags.get('samples', 512))
T0 = time.time()
def log(*a): print('[bake %6.1fs]' % (time.time() - T0), *a, flush=True)

# ------------------------------------------------------------------ load
raw = open(SRC, 'rb').read()
hl = int.from_bytes(raw[:4], 'little')
H = json.loads(raw[4:4 + hl].decode())
off = 4 + hl + ((4 - ((4 + hl) % 4)) % 4)
F = np.frombuffer(raw, dtype=np.float32, offset=off)
ZONES = ZONES or H['targets']
MATS = H['materials']
log('meshes', len(H['meshes']), 'materials', len(MATS), 'zones', ZONES)

def tb(p):  # three (x, y, z) -> blender (x, -z, y)
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)

# ------------------------------------------------------------------ scene
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
S.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'; prefs.get_devices()
for d in prefs.devices: d.use = d.type != 'CPU'
S.cycles.device = 'GPU'
S.cycles.max_bounces = int(flags.get('bounces', 4)); S.cycles.diffuse_bounces = int(flags.get('bounces', 4)); S.cycles.glossy_bounces = 1
S.cycles.transparent_max_bounces = 4; S.cycles.transmission_bounces = 1
S.cycles.use_light_tree = True
log('cycles devices', [(d.name, d.type, d.use) for d in prefs.devices])
S.cycles.sample_clamp_indirect = 8.0
S.render.bake.margin = 3; S.render.bake.margin_type = 'EXTEND'
S.render.bake.use_clear = True; S.render.bake.target = 'IMAGE_TEXTURES'

# materials
bmats = []
for i, m in enumerate(MATS):
    bm = bpy.data.materials.new('m%03d_%s' % (i, m['name'][:40]))
    nt = bm.node_tree
    p = nt.nodes['Principled BSDF']
    a = [min(0.95, max(0.0, c)) for c in m['albedo']]
    p.inputs['Base Color'].default_value = (a[0], a[1], a[2], 1)
    p.inputs['Metallic'].default_value = min(1, max(0, m['metal']))
    p.inputs['Roughness'].default_value = min(1, max(0.05, m['rough']))
    if m['alpha'] < 0.98: p.inputs['Alpha'].default_value = max(0.0, m['alpha'])
    bmats.append(bm)

def tri_area(P):  # P (n,3,3)
    return 0.5 * np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1)

def build_object(name, P, mi, merge=1e-4, collection=None):
    """P (n,3,3) blender coords, mi (n,) material index. Vertices welded at `merge` metres."""
    n = len(P)
    flat = P.reshape(-1, 3)
    q = np.round(flat / merge).astype(np.int64)
    _, first, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    verts = flat[first]
    faces = inv.reshape(n, 3)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts)); me.vertices.foreach_set('co', verts.astype(np.float32).ravel())
    me.loops.add(n * 3); me.loops.foreach_set('vertex_index', faces.ravel().astype(np.int32))
    me.polygons.add(n)
    me.polygons.foreach_set('loop_start', (np.arange(n) * 3).astype(np.int32))
    used = np.unique(mi)
    for u in used: me.materials.append(bmats[int(u)])
    remap = np.zeros(len(MATS), np.int32); remap[used] = np.arange(len(used))
    me.polygons.foreach_set('material_index', remap[mi.astype(np.int64)])
    me.update(calc_edges=True)
    ob = bpy.data.objects.new(name, me)
    (collection or S.collection).objects.link(ob)
    return ob, faces

# ------------------------------------------------------------------ classify
# A triangle goes to the lightmap when it belongs to a connected surface piece that is large and
# coarsely tessellated (walls, floors, ceilings, panels, table tops); dense small pieces (mouldings,
# carvings, balusters, fabrics) are lit by the probe grid instead.
LM_MIN_AREA = float(flags.get('lmarea', 0.5))
LM_MIN_TRI = float(flags.get('lmtri', 0.01))
def components(faces, nv):
    lab = np.arange(nv)
    while True:
        m = np.minimum(np.minimum(lab[faces[:, 0]], lab[faces[:, 1]]), lab[faces[:, 2]])
        new = lab.copy()
        for c in range(3): np.minimum.at(new, faces[:, c], m)
        new = new[new]
        if np.array_equal(new, lab): break
        lab = new
    return lab[faces[:, 0]]

mesh_data = []
for k, mm in enumerate(H['meshes']):
    P = tb(F[mm['offset']:mm['offset'] + mm['tris'] * 9].reshape(-1, 3, 3))
    mi = F[mm['matOffset']:mm['matOffset'] + mm['tris']].astype(np.int64)
    mesh_data.append((P, mi))

lm_sel = {}
stats = {}
for k, mm in enumerate(H['meshes']):
    if mm['zone'] not in ZONES or mm['context'] or mm['instanced'] or mm['dynamic']: continue
    P, mi = mesh_data[k]
    A = tri_area(P)
    ok_mat = np.array([MATS[i]['alpha'] > 0.98 and MATS[i]['metal'] < 0.5 for i in range(len(MATS))])[mi] & (A > 1e-7)
    flat = P.reshape(-1, 3)
    q = np.round(flat / 2e-4).astype(np.int64)
    _, inv = np.unique(q, axis=0, return_inverse=True)
    faces = inv.reshape(-1, 3)
    nondeg = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
    comp = components(faces, inv.max() + 1)
    ca = np.bincount(comp, weights=A); cn = np.bincount(comp)
    # only faces whose front side looks into the zone volume (drops slab undersides, wall interiors,
    # outer faces of the shell: those stay on the probe / outdoor path)
    nrm = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
    zb = H['zones'][mm['zone']]['bounds']
    b0 = tb(np.array(zb[0])); b1 = tb(np.array(zb[1])); lo = np.minimum(b0, b1) - 0.02; hi = np.maximum(b0, b1) + 0.02
    probe_pt = P.mean(1) + nrm * 0.05
    inside = np.all((probe_pt > lo) & (probe_pt < hi), axis=1)
    sel = ok_mat & nondeg & inside & (ca[comp] >= LM_MIN_AREA) & (ca[comp] / np.maximum(cn[comp], 1) >= LM_MIN_TRI)
    if sel.any(): lm_sel[k] = sel
    z = stats.setdefault(mm['zone'], [0, 0.0, 0, 0.0])
    z[0] += int(sel.sum()); z[1] += float(A[sel].sum()); z[2] += int((~sel).sum()); z[3] += float(A[~sel].sum())
# drop candidates hidden under a coplanar cover (slab tops under carpets, bases under floors)
from mathutils.bvhtree import BVHTree
cand = [(k, np.nonzero(sel)[0]) for k, sel in lm_sel.items()]
allP = np.concatenate([mesh_data[k][0][ix] for k, ix in cand])
flat = allP.reshape(-1, 3)
cover_tree = BVHTree.FromPolygons(flat.tolist(), np.arange(len(flat)).reshape(-1, 3).tolist(), epsilon=0.0)
ncov = 0
for k, ix in cand:
    P = mesh_data[k][0][ix]
    nrm = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
    cen = P.mean(1)
    sel = lm_sel[k]
    for j, t in enumerate(ix):
        o = Vector((cen[j] + nrm[j] * 0.0005).tolist())
        hit = cover_tree.ray_cast(o, Vector(nrm[j].tolist()), 0.03)
        if hit[0] is not None:
            sel[t] = False; ncov += 1
    if not sel.any(): del lm_sel[k]
log('covered candidates dropped', ncov)
stats = {}
for k, sel in lm_sel.items():
    mm = H['meshes'][k]; A = tri_area(mesh_data[k][0])
    z = stats.setdefault(mm['zone'], [0, 0.0, 0, 0.0])
    z[0] += int(sel.sum()); z[1] += float(A[sel].sum()); z[2] += int((~sel).sum()); z[3] += float(A[~sel].sum())
for z, s in stats.items(): log('zone %-10s lightmap %7d tris %8.1f m2 | probe %8d tris %8.1f m2' % (z, *s))
if flags.get('stats'):
    rows = []
    for k, sel in lm_sel.items():
        P = mesh_data[k][0]; A = tri_area(P); mm = H['meshes'][k]
        b0, b1 = P[sel].reshape(-1, 3).min(0), P[sel].reshape(-1, 3).max(0)
        rows.append((A[sel].sum(), mm['key'][:55], sel.sum(), mm['tris'], b0.round(1).tolist(), b1.round(1).tolist()))
    for r in sorted(rows, reverse=True)[:25]: log('  %8.1f m2  %-55s lm %6d / %7d  %s %s' % r)
    sys.exit(0)

# ------------------------------------------------------------------ build geometry
occ_col = bpy.data.collections.new('occ'); S.collection.children.link(occ_col)
lm_objs = {z: [] for z in ZONES}
for k, mm in enumerate(H['meshes']):
    P, mi = mesh_data[k]
    keep = np.array([MATS[i]['alpha'] > 0.05 for i in range(len(MATS))])[mi]
    sel = lm_sel.get(k)
    rest = keep & ~sel if sel is not None else keep
    if rest.any(): build_object('o%04d' % k, P[rest], mi[rest], 1e-4, occ_col)
    if sel is not None:
        ob, faces = build_object('L%04d' % k, P[sel], mi[sel], 2e-4)
        ob['src'] = k
        lm_objs[mm['zone']].append((ob, k, np.nonzero(sel)[0]))
log('geometry built', len(bpy.data.objects), 'objects')

# ------------------------------------------------------------------ lights & world
L = H['lights']
sd = Vector(tb(np.array(L['sun']['dir'])).tolist())
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = L['sun']['intensity']; sun.color = L['sun']['color']; sun.angle = math.radians(0.53)
so = bpy.data.objects.new('sun', sun); S.collection.objects.link(so)
so.rotation_euler = sd.to_track_quat('Z', 'Y').to_euler()
lamps = [(sun, L['sun']['intensity'])]
for p in L['points'] + L['glow']:
    l = bpy.data.lights.new('pt', 'POINT')
    l.energy = 4 * math.pi * p['intensity']; l.color = p['color']; l.shadow_soft_size = 0.04
    o = bpy.data.objects.new('pt', l); S.collection.objects.link(o)
    o.location = tb(np.array(p['pos'])).tolist()
    lamps.append((l, l.energy))
sk = H['sky']
skypx = F[sk['offset']:sk['offset'] + sk['w'] * sk['h'] * 3].reshape(sk['h'], sk['w'], 3)
simg = bpy.data.images.new('sky', sk['w'], sk['h'], float_buffer=True)
rgba = np.concatenate([skypx, np.ones((sk['h'], sk['w'], 1), np.float32)], -1)
simg.pixels.foreach_set(rgba.ravel())
W_ = bpy.data.worlds.new('sky'); S.world = W_
nt = W_.node_tree
env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = simg
nt.links.new(env.outputs['Color'], nt.nodes['Background'].inputs['Color'])
nt.nodes['Background'].inputs['Strength'].default_value = 1.0
log('lights', len(lamps), 'sky mean', skypx.reshape(-1, 3).mean(0).round(3).tolist())

# ------------------------------------------------------------------ probes (octahedral spheres)
TILE = 8
def oct_sphere(r):
    n = TILE
    g = np.linspace(-1, 1, n + 1)
    U, V = np.meshgrid(g, g)
    uv = np.stack([U.ravel(), V.ravel()], -1)
    d = np.stack([uv[:, 0], uv[:, 1], 1 - np.abs(uv[:, 0]) - np.abs(uv[:, 1])], -1)
    neg = d[:, 2] < 0
    x, y = d[neg, 0].copy(), d[neg, 1].copy()
    d[neg, 0] = (1 - np.abs(y)) * np.sign(x + 1e-12)
    d[neg, 1] = (1 - np.abs(x)) * np.sign(y + 1e-12)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    tris = []
    for j in range(n):
        for i in range(n):
            a, b, c, e = j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i, (j + 1) * (n + 1) + i + 1
            cu, cv = (g[i] + g[i + 1]) / 2, (g[j] + g[j + 1]) / 2
            if cu * cv > 0: tris += [(a, b, c), (b, e, c)]
            else: tris += [(a, b, e), (a, e, c)]
    return d * r, (uv + 1) / 2, np.array(tris)
def oct_decode(uv):
    p = uv * 2 - 1
    d = np.stack([p[..., 0], p[..., 1], 1 - np.abs(p[..., 0]) - np.abs(p[..., 1])], -1)
    neg = d[..., 2] < 0
    x, y = d[..., 0].copy(), d[..., 1].copy()
    d[..., 0] = np.where(neg, (1 - np.abs(y)) * np.sign(x + 1e-12), x)
    d[..., 1] = np.where(neg, (1 - np.abs(x)) * np.sign(y + 1e-12), y)
    return d / np.linalg.norm(d, axis=-1, keepdims=True)

SPACING = {'lobby': (1.5, 1.5, 1.5), 'corridor2f': (0.8, 0.6, 1.0), 'room201': (0.5, 0.5, 0.5)}
def probe_grid(zone):
    b0, b1 = np.array(H['zones'][zone]['bounds'][0]), np.array(H['zones'][zone]['bounds'][1])
    sp = np.array(SPACING.get(zone, (1.0, 1.0, 1.0)))
    dims = np.maximum(2, np.ceil((b1 - b0) / sp).astype(int))
    step = (b1 - b0) / dims
    origin = b0 + step / 2  # cell centres, inset half a cell from the walls
    ii = np.stack(np.meshgrid(*[np.arange(d) for d in dims], indexing='ij'), -1).reshape(-1, 3)
    # order: x fastest, then y, then z (matches the runtime 3D texture layout)
    ii = ii[np.lexsort((ii[:, 0], ii[:, 1], ii[:, 2]))]
    return origin, step, dims, origin + ii * step

def build_probes(zone, pts_three):
    v0, uv0, t0 = oct_sphere(0.06)
    n = len(pts_three)
    cols = int(math.ceil(math.sqrt(n)))
    res = cols * TILE
    pts = tb(pts_three)
    V = (v0[None] + pts[:, None]).reshape(-1, 3)
    Fc = (t0[None] + (np.arange(n) * len(v0))[:, None, None]).reshape(-1, 3)
    tile = np.stack([np.arange(n) % cols, np.arange(n) // cols], -1)
    UV = ((uv0[None] * TILE + tile[:, None] * TILE) / res)
    me = bpy.data.meshes.new('probes_' + zone)
    me.vertices.add(len(V)); me.vertices.foreach_set('co', V.astype(np.float32).ravel())
    me.loops.add(Fc.size); me.loops.foreach_set('vertex_index', Fc.ravel().astype(np.int32))
    me.polygons.add(len(Fc)); me.polygons.foreach_set('loop_start', (np.arange(len(Fc)) * 3).astype(np.int32))
    me.update(calc_edges=True)
    uvl = me.uv_layers.new(name='UVMap')
    loopuv = UV.reshape(-1, 2)[Fc.ravel()]
    uvl.data.foreach_set('uv', loopuv.astype(np.float32).ravel())
    ob = bpy.data.objects.new('probes_' + zone, me); S.collection.objects.link(ob)
    for a in ('visible_camera', 'visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_volume_scatter', 'visible_shadow'):
        setattr(ob, a, False)
    m = bpy.data.materials.new('probe_' + zone)
    ob.data.materials.append(m)
    return ob, m, res, cols

# ------------------------------------------------------------------ validity (probes inside walls)
def probe_validity(points_b, tri_sets):
    from mathutils.bvhtree import BVHTree
    P = np.concatenate(tri_sets)
    flat = P.reshape(-1, 3)
    tree = BVHTree.FromPolygons([tuple(v) for v in flat], [tuple(range(3 * i, 3 * i + 3)) for i in range(len(P))], epsilon=0.0)
    dirs = np.random.default_rng(1).normal(size=(48, 3)); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
    valid = np.ones(len(points_b), bool)
    for i, p in enumerate(points_b):
        back = 0; hits = 0
        for d in dirs:
            loc, nrm, idx, dist = tree.ray_cast(Vector(p), Vector(d), 4.0)
            if loc is not None:
                hits += 1
                if nrm.dot(Vector(d)) > 0: back += 1
        valid[i] = back < 0.15 * len(dirs)
    return valid

# ------------------------------------------------------------------ bake one zone
def set_bake_image(objs, img):
    mats = set()
    for ob in objs:
        for m in ob.data.materials: mats.add(m)
    for m in mats:
        nt = m.node_tree
        n = nt.nodes.get('__bake') or nt.nodes.new('ShaderNodeTexImage')
        n.name = '__bake'; n.image = img
        nt.nodes.active = n
    return mats

def do_bake(objs, direct, indirect, lamps_on):
    for l, e in lamps: l.energy = e if lamps_on else 0.0
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objs: ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    S.render.bake.use_pass_direct = direct; S.render.bake.use_pass_indirect = indirect; S.render.bake.use_pass_color = False
    bpy.ops.object.bake(type='DIFFUSE')

def img_np(img):
    a = np.empty(img.size[0] * img.size[1] * 4, np.float32); img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)

def bake_zone(zone):
    tz = time.time()
    lms = lm_objs.get(zone) or []
    out = os.path.join(OUT, zone); os.makedirs(out, exist_ok=True)
    # --- lightmap UVs
    area = sum(float(tri_area(mesh_data[k][0][sel]).sum()) for ob, k, sel in lms)
    # ~4-5 cm texels: next power of two that fits the area at ~55 % packing
    need = math.sqrt(area / 0.55) / float(flags.get('texel', 0.045))
    res = int(flags.get('res_' + zone, 0)) or int(min(2048, max(256, 2 ** round(math.log2(max(need, 1))))))
    texel = 0.05
    if lms:
        bpy.ops.object.select_all(action='DESELECT')
        for ob, k, sel in lms: ob.select_set(True); ob.data.uv_layers.new(name='LM')
        bpy.context.view_layer.objects.active = lms[0][0]
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
        bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=4.0 / res, shape_method='CONCAVE')
        bpy.ops.object.mode_set(mode='OBJECT')
        uvarea = 0.0
        for ob, k, sel in lms:
            uv = np.empty(len(ob.data.loops) * 2, np.float32); ob.data.uv_layers['LM'].data.foreach_get('uv', uv)
            uv = uv.reshape(-1, 3, 2)
            uvarea += float(np.abs(np.cross(uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0])).sum() / 2)
        texel = math.sqrt(area / (uvarea * res * res))
        log(zone, 'lightmap %d^2, %.0f m2, uv fill %.0f%%, texel %.1f cm' % (res, area, uvarea * 100, texel * 100))
    # --- probes
    origin, step, dims, pts = probe_grid(zone)
    pob, pmat, pres, pcols = build_probes(zone, pts)
    sets = [mesh_data[k][0][sel] for ob, k, sel in lms]
    # walls & slabs of all interior zones near this one (lightmap pieces are the architecture)
    for z2, l2 in lm_objs.items():
        if z2 != zone: sets += [mesh_data[k][0][sel] for ob, k, sel in l2]
    valid = probe_validity(tb(pts), sets) if sets else np.ones(len(pts), bool)
    log(zone, 'probes', dims.tolist(), len(pts), 'valid %d' % valid.sum())
    # --- images & bake (pass 1: indirect of everything; pass 2: direct of the sky only)
    lm_img = bpy.data.images.new('lm_' + zone, res, res, float_buffer=True)
    pr_img = bpy.data.images.new('pr_' + zone, pres, pres, float_buffer=True)
    lm_list = [ob for ob, k, sel in lms]
    for ob in lm_list: ob.data.uv_layers.active = ob.data.uv_layers['LM']
    set_bake_image(lm_list, lm_img)
    set_bake_image([pob], pr_img)
    objs = lm_list + [pob]
    S.cycles.samples = SAMPLES
    tb0 = time.time(); do_bake(objs, False, True, True); log(zone, 'pass indirect %.1fs' % (time.time() - tb0))
    A_lm, A_pr = img_np(lm_img).copy(), img_np(pr_img).copy()
    S.cycles.samples = max(64, SAMPLES // 2)
    tb0 = time.time(); do_bake(objs, True, False, False); log(zone, 'pass sky-direct %.1fs' % (time.time() - tb0))
    B_lm, B_pr = img_np(lm_img), img_np(pr_img)
    E_lm = (A_lm[..., :3] + B_lm[..., :3]) * math.pi
    E_pr = (A_pr[..., :3] + B_pr[..., :3]) * math.pi
    for l, e in lamps: l.energy = e
    # --- denoise the lightmap: a-trous filter guided by the baked world position and normal
    if lms:
        tg = time.time()
        Pg, Ng = bake_guides(lm_list, res)
        E_lm = atrous(E_lm, Pg, Ng, texel)
        log(zone, 'denoise %.1fs' % (time.time() - tg))
    # --- write lightmap
    if lms:
        rgba = np.concatenate([E_lm, np.ones(E_lm.shape[:2] + (1,), np.float32)], -1)
        lm_img.pixels.foreach_set(rgba.astype(np.float32).ravel())
        lm_img.filepath_raw = os.path.join(out, 'lightmap.exr'); lm_img.file_format = 'OPEN_EXR'
        S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_depth = '16'
        S.render.image_settings.exr_codec = 'ZIP'; S.render.image_settings.color_mode = 'RGB'
        lm_img.save_render(os.path.join(out, 'lightmap.exr'), scene=S)
    # --- probes: fit E(n) = a + b.n per colour on each tile (normals in three space)
    tiles = E_pr.reshape(pres // TILE, TILE, pres // TILE, TILE, 3).transpose(0, 2, 1, 3, 4).reshape(-1, TILE * TILE, 3)
    c = (np.arange(TILE) + 0.5) / TILE
    U, Vv = np.meshgrid(c, c)
    nb = oct_decode(np.stack([U.ravel(), Vv.ravel()], -1))   # blender dirs, row-major (v rows)
    n3 = np.stack([nb[:, 0], nb[:, 2], -nb[:, 1]], -1)          # -> three
    X = np.concatenate([np.ones((len(n3), 1)), n3], 1)
    coef = np.linalg.lstsq(X, tiles[:len(pts)].transpose(1, 0, 2).reshape(TILE * TILE, -1), rcond=None)[0]
    coef = coef.reshape(4, len(pts), 3).transpose(1, 2, 0)   # (probe, colour, [a, bx, by, bz])
    # invalid probes (inside walls): average of valid neighbours, repeated
    grid = coef.reshape(dims[2], dims[1], dims[0], 3, 4)
    vg = valid.reshape(dims[2], dims[1], dims[0]).astype(np.float32)
    for it in range(8):
        if vg.min() > 0: break
        acc = np.zeros_like(grid); w = np.zeros(vg.shape, np.float32)
        for ax in range(3):
            for sh in (-1, 1):
                acc += np.roll(grid * vg[..., None, None], sh, axis=ax); w += np.roll(vg, sh, axis=ax)
        fill = (vg == 0) & (w > 0)
        grid[fill] = acc[fill] / w[fill][:, None, None]
        vg[fill] = 1
    grid.astype(np.float32).tofile(os.path.join(out, 'probes.bin'))
    # --- uv + manifest
    meshes = []
    uvchunks = []
    nuv = 0
    for ob, k, sel in lms:
        uv = np.empty(len(ob.data.loops) * 2, np.float32); ob.data.uv_layers['LM'].data.foreach_get('uv', uv)
        q = np.clip(np.round(uv * 65535), 0, 65535).astype(np.uint16)
        uvchunks.append(q)
        # triangle list as runs [start, count] in the source mesh's triangle order
        runs = []
        s0 = sel[0]; prev = sel[0]
        for t in sel[1:]:
            if t != prev + 1: runs.append([int(s0), int(prev - s0 + 1)]); s0 = t
            prev = t
        runs.append([int(s0), int(prev - s0 + 1)])
        mm = H['meshes'][k]
        meshes.append({'key': mm['key'], 'srcTris': mm['srcTris'], 'indexed': mm['indexed'], 'runs': runs, 'tris': int(len(sel)), 'uvOffset': nuv})
        nuv += len(q)
    if uvchunks: np.concatenate(uvchunks).tofile(os.path.join(out, 'uv.bin'))
    man = {'zone': zone, 'tod': H['tod'], 'lightmap': 'lightmap.exr' if lms else None, 'res': res, 'meshes': meshes,
           'probes': {'origin': origin.tolist(), 'step': step.tolist(), 'dims': dims.tolist(), 'file': 'probes.bin', 'layout': 'z,y,x,rgb,[a,bx,by,bz] float32'},
           'samples': SAMPLES, 'bakeSeconds': round(time.time() - tz, 1)}
    json.dump(man, open(os.path.join(out, 'manifest.json'), 'w'), indent=1)
    s = E_lm[E_lm.sum(-1) > 0]
    log(zone, 'done in %.1fs; lightmap E mean %s; probe a mean %s' % (time.time() - tz, s.mean(0).round(3).tolist() if len(s) else '-', grid[..., 0].reshape(-1, 3).mean(0).round(3).tolist()))
    pob.hide_render = True

def bake_guides(objs, res):
    pm = bpy.data.materials.get('__guide') or bpy.data.materials.new('__guide')
    nt = pm.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    geo = nt.nodes.new('ShaderNodeNewGeometry'); add = nt.nodes.new('ShaderNodeVectorMath'); add.operation = 'MULTIPLY_ADD'
    em = nt.nodes.new('ShaderNodeEmission'); out = nt.nodes.new('ShaderNodeOutputMaterial'); im = nt.nodes.new('ShaderNodeTexImage')
    nt.links.new(add.outputs['Vector'], em.inputs['Color']); nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    nt.nodes.active = im
    saved = [(ob, [sl.material for sl in ob.material_slots]) for ob in objs]
    for ob in objs:
        for sl in ob.material_slots: sl.material = pm
    res_imgs = []
    for socket, scale, offs in (('Position', 0.001, 0.5), ('True Normal', 0.5, 0.5)):
        img = bpy.data.images.new('guide', res, res, float_buffer=True)
        im.image = img
        for l in list(add.inputs[0].links): nt.links.remove(l)
        nt.links.new(geo.outputs[socket], add.inputs[0])
        add.inputs[1].default_value = (scale, scale, scale); add.inputs[2].default_value = (offs, offs, offs)
        bpy.ops.object.select_all(action='DESELECT')
        for ob in objs: ob.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        S.cycles.samples = 1
        bpy.ops.object.bake(type='EMIT')
        a = img_np(img)[..., :3]
        res_imgs.append((a - offs) / scale)
        bpy.data.images.remove(img)
    for ob, mats in saved:
        for sl, m in zip(ob.material_slots, mats): sl.material = m
    return res_imgs

def atrous(E, P, N, texel, levels=5):
    # edge-stopping on position (metres) and normal; the luminance term only rejects outliers
    h = np.array([1 / 16, 1 / 4, 3 / 8, 1 / 4, 1 / 16], np.float32)
    sp = float(flags.get('sigp', 0.12))
    cur = E.astype(np.float32)
    covered = (np.abs(N).sum(-1) > 0.5)
    for lv in range(levels):
        st = 2 ** lv
        acc = np.zeros_like(cur); wsum = np.zeros(cur.shape[:2], np.float32)
        lum = cur.sum(-1) + 1e-3
        for j, dy in enumerate(range(-2, 3)):
            for i, dx in enumerate(range(-2, 3)):
                sh = lambda a: np.roll(np.roll(a, dy * st, 0), dx * st, 1)
                Ps, Ns, Cs = sh(P), sh(N), sh(cur)
                dp = ((Ps - P) ** 2).sum(-1)
                dn = np.maximum(0.0, (Ns * N).sum(-1))
                w = h[j] * h[i] * np.exp(-dp / (sp * sp)) * dn ** 8 * sh(covered)
                if lv > 0:
                    w *= np.exp(-np.abs(np.log((Cs.sum(-1) + 1e-3) / lum)) / 1.5)
                acc += Cs * w[..., None]; wsum += w
        cur = np.where(wsum[..., None] > 1e-6, acc / np.maximum(wsum, 1e-6)[..., None], cur)
    return cur

for z in ZONES:
    bake_zone(z)
log('all done')
