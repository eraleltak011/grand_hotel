# Cycles unit calibration: DIFFUSE lighting-only bake value for (a) sun strength 1 at normal incidence,
# (b) point light power 1 W at 1 m, (c) uniform world radiance 1 (unoccluded upward plane).
import bpy, numpy as np
def scene_reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = 64; s.cycles.device = 'CPU'; s.render.bake.margin = 0
    s.world = bpy.data.worlds.new('w'); s.world.use_nodes = True
    s.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0
    return s
def plane():
    bpy.ops.mesh.primitive_plane_add(size=0.2, location=(0, 0, 0))
    o = bpy.context.object

    m = bpy.data.materials.new('m'); m.use_nodes = True; o.data.materials.append(m)
    img = bpy.data.images.new('b', 16, 16, float_buffer=True)
    n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img; m.node_tree.nodes.active = n
    return o, img
def bake(s, img, direct=True, indirect=True):
    for ob in bpy.context.view_layer.objects: ob.select_set(ob.type == 'MESH')
    bpy.context.view_layer.objects.active = [ob for ob in bpy.context.view_layer.objects if ob.type == 'MESH'][0]
    s.cycles.bake_type = 'DIFFUSE'
    bk = s.render.bake; bk.use_pass_direct = direct; bk.use_pass_indirect = indirect; bk.use_pass_color = False
    bpy.ops.object.bake(type='DIFFUSE')
    a = np.array(img.pixels[:]).reshape(-1, 4)[:, :3]
    return a.mean(0)
s = scene_reset(); o, img = plane()
bpy.ops.object.light_add(type='SUN', location=(0, 0, 5)); bpy.context.object.data.energy = 1.0; bpy.context.object.data.angle = 0
o.select_set(True); bpy.context.view_layer.objects.active = o
print('CAL sun1', bake(s, img))
s = scene_reset(); o, img = plane()
bpy.ops.object.light_add(type='POINT', location=(0, 0, 1)); bpy.context.object.data.energy = 1.0; bpy.context.object.data.shadow_soft_size = 0
o.select_set(True); bpy.context.view_layer.objects.active = o
print('CAL point1W@1m', bake(s, img))
s = scene_reset(); o, img = plane()
s.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
o.select_set(True); bpy.context.view_layer.objects.active = o
print('CAL world1', bake(s, img))
