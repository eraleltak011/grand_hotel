# Blender (headless) — decimate heavy Poly Haven scans to real-time budgets and export GLB.
# usage: Blender -b -P scripts/blender/decimate_models.py -- <src_dir> <out_dir>
import bpy, sys, os
argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = argv[0], argv[1]
os.makedirs(OUT, exist_ok=True)
# id -> target triangle count
BUDGET = {
    'coastal_cliff_01': 40000, 'coastal_cliff_02': 40000, 'coastal_cliff_04': 50000,
    'coast_rocks_01': 30000, 'coast_land_rocks_02': 30000, 'rock_moss_set_01': 12000,
    'potted_plant_01': 30000, 'potted_plant_02': 20000, 'brass_vase_01': 6000, 'tea_set_01': 12000,
    'mantel_clock_01': 9000,
}
for mid, target in BUDGET.items():
    path = os.path.join(SRC, mid, mid + '.gltf')
    if not os.path.exists(path):
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    total = sum(len(o.data.polygons) for o in meshes)
    for o in meshes:
        # triangulated face count
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        share = target * tris / max(1, sum(sum(len(p.vertices) - 2 for p in m.data.polygons) for m in meshes))
        ratio = min(1.0, share / max(1, tris))
        if ratio < 0.98:
            mod = o.modifiers.new('dec', 'DECIMATE')
            mod.ratio = ratio
            mod.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            bpy.ops.object.modifier_apply(modifier='dec')
    # downscale textures to <= 2048 (1024 for small props)
    lim = 2048 if mid.startswith('coast') else 1024
    for img in bpy.data.images:
        if img.size[0] > lim:
            img.scale(lim, lim * img.size[1] // img.size[0])
    out = os.path.join(OUT, mid + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=88, export_draco_mesh_compression_enable=False)
    after = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == 'MESH')
    print('DECIMATED', mid, total, '->', after, flush=True)
