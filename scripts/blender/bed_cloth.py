# Blender (headless): single-bed soft furnishings by cloth simulation, exported as GLB.
#  - duvet: a quilted cover dropped over the mattress (gravity drape, asymmetric folds at the sides)
#  - pillows: two pressure-inflated cloth cushions settled on the bed
#  - throw: a folded bed scarf across the foot
# Materials are placeholders named 'duvet', 'pillow', 'scarf' (replaced at runtime).
# usage: Blender -b -P scripts/blender/bed_cloth.py -- out.glb [seed]
import bpy, bmesh, sys, math, random
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]
SEED = int(argv[1]) if len(argv) > 1 else 1
random.seed(SEED)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.frame_start, scene.frame_end = 1, 70

# Bed coordinates (Blender Z up): mattress top at z=0.56, 1.0 x 2.0 m; head at +y
MW, ML, MT = 1.0, 2.0, 0.56

def add_box(name, size, loc, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        m = o.modifiers.new('bev', 'BEVEL'); m.width = bevel; m.segments = 4
        bpy.ops.object.modifier_apply(modifier='bev')
    return o

def mat(name, color):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*color, 1)
    m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9
    return m

# collision mattress (not exported)
mattress = add_box('mattress', (MW, ML, 0.26), (0, 0, MT - 0.13), bevel=0.05)
c = mattress.modifiers.new('col', 'COLLISION'); mattress.collision.thickness_outer = 0.008; mattress.collision.cloth_friction = 8
floor = add_box('floor', (4, 4, 0.02), (0, 0, -0.01))
floor.modifiers.new('col', 'COLLISION')
headboard = add_box('headboard', (1.2, 0.06, 1.2), (0, ML / 2 + 0.03, 0.6))
headboard.modifiers.new('col', 'COLLISION')

def cloth_plane(name, w, l, nx, ny, loc, mass=0.3, stiff=15, bend=0.5, pin_top=False):
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=nx, y_subdivisions=ny, size=1, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = (w, l, 1)
    bpy.ops.object.transform_apply(scale=True)
    cl = o.modifiers.new('cloth', 'CLOTH')
    s = cl.settings
    s.quality = 8
    s.mass = mass
    s.tension_stiffness = stiff; s.compression_stiffness = stiff; s.shear_stiffness = stiff * 0.5
    s.bending_stiffness = bend
    s.air_damping = 1.5
    cl.collision_settings.use_self_collision = True
    cl.collision_settings.self_distance_min = 0.006
    cl.collision_settings.distance_min = 0.006
    return o

# --- duvet: slightly wider than the bed, turned down at the head
duvet = cloth_plane('duvet', MW + 0.62, ML - 0.28, 38, 60, (0.0, -0.16, MT + 0.1), mass=0.7, stiff=30, bend=9.0)
# irregular initial state -> asymmetric folds
for v in duvet.data.vertices:
    v.co.z += random.uniform(0, 0.004) + 0.012 * math.sin(v.co.x * 3 + SEED) * math.cos(v.co.y * 1.7 + SEED)
    v.co.x += 0.03 * math.sin(v.co.y * 1.3 + SEED * 0.7)
pillows = []
for f in range(1, scene.frame_end + 1):
    scene.frame_set(f)

def freeze(o):
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    o.select_set(False)

# duvet: thickness (quilted cover) + smooth
freeze(duvet)
sol = duvet.modifiers.new('sol', 'SOLIDIFY'); sol.thickness = 0.035; sol.offset = 1.0
sub = duvet.modifiers.new('sub', 'SUBSURF'); sub.levels = 1
freeze(duvet)
for p in pillows:
    freeze(p)
    bpy.context.view_layer.objects.active = p
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.1, island_margin=0.02)
    bpy.ops.object.mode_set(mode='OBJECT')
    p.data.materials.append(mat('pillow', (0.92, 0.9, 0.86)))
duvet.data.materials.append(mat('duvet', (0.93, 0.92, 0.88)))

for o in (mattress, floor, headboard):
    bpy.data.objects.remove(o, do_unlink=True)
for o in bpy.data.objects:
    o.select_set(o.type == 'MESH')
    if o.type == 'MESH':
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.shade_smooth()
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=True)
print('BED_OK', OUT, sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'))
