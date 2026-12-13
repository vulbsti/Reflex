"""
Blender 5.2.2 LTS Headless 3D Asset Pipeline for Game of Thrones: Beyond the Wall.
Run on uxserver:
  blender --background --python blender_build_got_assets.py -- /tmp/got_models

Exports optimized, smooth-shaded, sculpted GLB 2.0 models with clean named pivots
for Three.js GLTFLoader animation (export_yup=True maps Blender +Y -> Three.js -Z forward,
Blender +Z -> Three.js +Y up).
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix


def get_out_dir():
    argv = sys.argv
    if "--" in argv:
        idx = argv.index("--")
        if idx + 1 < len(argv):
            return argv[idx + 1]
    return "/tmp/got_models"


OUT_DIR = get_out_dir()
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.65, metallic=0.0, emission=None, emission_strength=0.0, alpha=1.0, use_vcol=False):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = 'BLEND' if hasattr(mat, 'blend_method') else 'HASHED'
    if use_vcol:
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Col"
        nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def set_smooth(obj):
    if obj.type != 'MESH':
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True


def apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception as e:
            print(f"Warn: could not apply {mod.name} on {obj.name}: {e}")


def add_displace(obj, tex_type='CLOUDS', noise_scale=0.35, strength=0.06, name="Disp"):
    tex = bpy.data.textures.new(name=f"{obj.name}_{name}_tex", type=tex_type)
    if hasattr(tex, "noise_scale"):
        tex.noise_scale = noise_scale
    mod = obj.modifiers.new(name=name, type='DISPLACE')
    mod.texture = tex
    mod.strength = strength
    return mod


def join_objects(objs, name, pivot=(0.0, 0.0, 0.0)):
    bpy.ops.object.select_all(action='DESELECT')
    valid = [o for o in objs if o is not None and o.type == 'MESH']
    if not valid:
        return None
    for o in valid:
        apply_modifiers(o)
    for o in valid:
        o.select_set(True)
    bpy.context.view_layer.objects.active = valid[0]
    if len(valid) > 1:
        bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    # Set origin to desired pivot point in world space
    bpy.context.scene.cursor.location = Vector(pivot)
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    return obj


def export_glb(filename):
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
        export_normals=True,
        export_texcoords=True,
    )
    size_kb = os.path.getsize(path) / 1024.0
    print(f"[EXPORTED] {filename} ({size_kb:.1f} KB)")


def create_metaball_mesh(name, elements, resolution=0.055, threshold=0.6, mat=None, decimate_ratio=0.45):
    """
    Creates an organic, anatomically smooth sculpted mesh using Blender Metaballs!
    Each element is (type, (x,y,z), radius, (sx,sy,sz), rot_euler_or_None)
    """
    mball = bpy.data.metaballs.new(name + "_mb")
    mball.resolution = resolution
    mball.render_resolution = resolution
    mball.threshold = threshold
    mb_obj = bpy.data.objects.new(name + "_mb_obj", mball)
    bpy.context.collection.objects.link(mb_obj)

    for el in elements:
        etype, loc, rad, scale, rot = el
        e = mball.elements.new(type=etype)
        e.co = Vector(loc)
        e.radius = rad
        e.size_x, e.size_y, e.size_z = scale
        if rot is not None:
            e.rotation = Euler(rot).to_quaternion()

    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT')
    mb_obj.select_set(True)
    bpy.context.view_layer.objects.active = mb_obj
    bpy.ops.object.convert(target='MESH')
    mesh_obj = bpy.context.active_object
    mesh_obj.name = name
    set_smooth(mesh_obj)

    if decimate_ratio < 0.99:
        dec = mesh_obj.modifiers.new("Decimate", 'DECIMATE')
        dec.ratio = decimate_ratio
        apply_modifiers(mesh_obj)

    if mat is not None:
        mesh_obj.data.materials.append(mat)
    return mesh_obj


def add_cylinder(loc, radius1, radius2, depth, verts=12, rot=(0, 0, 0), scale=(1, 1, 1), mat=None):
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts, radius1=radius1, radius2=radius2, depth=depth,
        location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    set_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_sphere(loc, radius, segs=14, rings=10, scale=(1, 1, 1), rot=(0, 0, 0), mat=None):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segs, ring_count=rings, radius=radius, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    set_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_box(loc, size=(1, 1, 1), rot=(0, 0, 0), bevel=0.0, mat=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        b = obj.modifiers.new("Bevel", 'BEVEL')
        b.width = bevel
        b.segments = 2
        apply_modifiers(obj)
    set_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def paint_slope_snow(obj, rock_rgb, snow_rgb, snow_min_z_normal=0.45, noise_amt=0.14):
    """Vertex paints realistic snow settled on upward-facing surfaces + dark stone on cliffs."""
    mesh = obj.data
    vcol = mesh.color_attributes.new(name="Col", type='BYTE_COLOR', domain='CORNER')
    rng = random.Random(42)
    # Build per-vertex snow factor from vertex normal + height
    v_colors = []
    for v in mesh.vertices:
        nz = v.normal.z + (rng.random() - 0.5) * noise_amt
        t = max(0.0, min(1.0, (nz - snow_min_z_normal) / (1.0 - snow_min_z_normal)))
        t = t * t * (3.0 - 2.0 * t)
        # Extra snow dust near ground base
        base_dust = max(0.0, min(0.55, (0.6 - v.co.z) * 0.45))
        f = max(t, base_dust)
        r = rock_rgb[0] * (1 - f) + snow_rgb[0] * f
        g = rock_rgb[1] * (1 - f) + snow_rgb[1] * f
        b = rock_rgb[2] * (1 - f) + snow_rgb[2] * f
        v_colors.append((r, g, b, 1.0))

    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            vi = mesh.loops[loop_idx].vertex_index
            vcol.data[loop_idx].color = v_colors[vi]


# ==============================================================================
# 1. GHOST — REALISTIC SCULPTED ALBINO DIREWOLF (Forward = +Y, Up = +Z)
# ==============================================================================
def build_ghost_direwolf():
    clear_scene()
    fur_mat = make_mat("GhostFur", (0.91, 0.94, 0.98), roughness=0.88, use_vcol=True)
    nose_mat = make_mat("GhostNose", (0.05, 0.05, 0.06), roughness=0.22, metallic=0.05)
    eye_mat = make_mat("GhostEye", (0.85, 0.06, 0.06), roughness=0.12, emission=(0.95, 0.08, 0.08), emission_strength=2.2)
    claw_mat = make_mat("GhostClaw", (0.14, 0.14, 0.16), roughness=0.45)

    # Organic sculpted wolf body + arched neck + thick mane ruff + wolf skull via Metaballs!
    body_els = [
        # Deep muscular ribcage & shoulders
        ('ELLIPSOID', (0.0, 0.24, 0.72), 0.26, (0.85, 1.35, 1.05), None),
        ('BALL', (0.0, 0.34, 0.77), 0.24, (1, 1, 1), None),
        # Thick shaggy northern winter neck ruff / mane
        ('ELLIPSOID', (0.0, 0.44, 0.85), 0.25, (0.95, 1.15, 1.1), (-0.45, 0, 0)),
        ('BALL', (-0.09, 0.40, 0.82), 0.17, (1, 1, 1), None),
        ('BALL', (0.09, 0.40, 0.82), 0.17, (1, 1, 1), None),
        # Tapered athletic waist & tucked belly
        ('ELLIPSOID', (0.0, -0.08, 0.72), 0.21, (0.72, 1.3, 0.85), None),
        # Powerful hindquarters / haunches
        ('ELLIPSOID', (0.0, -0.36, 0.73), 0.23, (0.82, 1.2, 0.96), None),
        ('BALL', (-0.11, -0.38, 0.67), 0.15, (1, 1, 1), None),
        ('BALL', (0.11, -0.38, 0.67), 0.15, (1, 1, 1), None),
        # Upper neck curving into head
        ('CAPSULE', (0.0, 0.56, 0.96), 0.14, (0.12, 0.22, 0.12), (-0.7, 0, 0)),
        # Wolf Cranium + Cheek fur tufts + Brow
        ('ELLIPSOID', (0.0, 0.68, 1.04), 0.155, (0.92, 1.12, 0.94), None),
        ('BALL', (-0.10, 0.63, 1.00), 0.095, (1, 1, 1), None),
        ('BALL', (0.10, 0.63, 1.00), 0.095, (1, 1, 1), None),
        # Tapered Wolf Snout & Lower Jaw
        ('ELLIPSOID', (0.0, 0.85, 0.99), 0.088, (0.72, 1.45, 0.72), None),
        ('ELLIPSOID', (0.0, 0.82, 0.93), 0.065, (0.65, 1.25, 0.55), None),
    ]
    body = create_metaball_mesh("GhostBodyCore", body_els, resolution=0.036, mat=fur_mat, decimate_ratio=0.38)
    add_displace(body, 'CLOUDS', noise_scale=0.18, strength=0.022, name="FurClump")
    apply_modifiers(body)
    paint_slope_snow(body, (0.74, 0.80, 0.88), (0.96, 0.98, 1.0), snow_min_z_normal=-0.1, noise_amt=0.1)

    # Pointed sculpted furry wolf ears, glossy wet nose, crimson eyes
    parts = [body]
    for side in (-1, 1):
        ear = add_cylinder((side * 0.095, 0.65, 1.18), 0.055, 0.012, 0.19, verts=8,
                           rot=(-0.18, side * 0.22, 0), scale=(0.8, 0.55, 1.0), mat=fur_mat)
        paint_slope_snow(ear, (0.82, 0.85, 0.9), (0.97, 0.98, 1.0), snow_min_z_normal=-0.2)
        parts.append(ear)

        eye = add_sphere((side * 0.072, 0.77, 1.06), 0.024, segs=10, rings=8, mat=eye_mat)
        parts.append(eye)

    nose = add_sphere((0.0, 0.97, 1.00), 0.035, segs=10, rings=8, scale=(1.15, 0.85, 0.9), mat=nose_mat)
    parts.append(nose)

    body_joined = join_objects(parts, "Body", pivot=(0.0, 0.0, 0.65))

    # Sculpted articulated canine legs (anatomical bend + paws!)
    def build_wolf_leg(name, side, y_hip, is_front):
        hip_z = 0.64
        x_hip = side * 0.165
        if is_front:
            els = [
                ('CAPSULE', (x_hip, y_hip, 0.50), 0.068, (0.14, 0.14, 0.14), (0.15, 0, 0)),
                ('CAPSULE', (x_hip, y_hip - 0.02, 0.28), 0.052, (0.15, 0.15, 0.15), (-0.12, 0, 0)),
                ('ELLIPSOID', (x_hip, y_hip + 0.04, 0.06), 0.062, (0.9, 1.35, 0.62), None),
            ]
        else:
            els = [
                ('ELLIPSOID', (x_hip, y_hip, 0.52), 0.088, (0.82, 1.15, 1.35), (0.28, 0, 0)),
                ('CAPSULE', (x_hip, y_hip - 0.07, 0.30), 0.052, (0.15, 0.15, 0.15), (-0.28, 0, 0)),
                ('ELLIPSOID', (x_hip, y_hip + 0.02, 0.06), 0.062, (0.9, 1.35, 0.62), None),
            ]
        leg = create_metaball_mesh(name + "_raw", els, resolution=0.028, mat=fur_mat, decimate_ratio=0.45)
        paint_slope_snow(leg, (0.76, 0.82, 0.9), (0.95, 0.97, 1.0), snow_min_z_normal=-0.1)
        leg_parts = [leg]
        for c in (-0.028, 0.0, 0.028):
            claw = add_cylinder((x_hip + c, y_hip + 0.10, 0.04), 0.012, 0.002, 0.05, verts=5,
                                rot=(1.35, 0, 0), mat=claw_mat)
            leg_parts.append(claw)
        return join_objects(leg_parts, name, pivot=(x_hip, y_hip, hip_z))

    build_wolf_leg("Leg_FL", -1, 0.32, True)
    build_wolf_leg("Leg_FR", 1, 0.32, True)
    build_wolf_leg("Leg_BL", -1, -0.38, False)
    build_wolf_leg("Leg_BR", 1, -0.38, False)

    # Thick Bushy Wolf Tail pivoted at rump
    tail_els = [
        ('ELLIPSOID', (0.0, -0.60, 0.72), 0.085, (0.85, 1.45, 0.9), (0.15, 0, 0)),
        ('ELLIPSOID', (0.0, -0.82, 0.67), 0.105, (0.85, 1.55, 0.95), (0.28, 0, 0)),
        ('ELLIPSOID', (0.0, -1.04, 0.62), 0.072, (0.8, 1.35, 0.85), (0.2, 0, 0)),
    ]
    tail = create_metaball_mesh("Tail_raw", tail_els, resolution=0.032, mat=fur_mat, decimate_ratio=0.45)
    add_displace(tail, 'CLOUDS', noise_scale=0.14, strength=0.024, name="TailFur")
    apply_modifiers(tail)
    paint_slope_snow(tail, (0.76, 0.82, 0.9), (0.96, 0.98, 1.0), snow_min_z_normal=-0.1)
    join_objects([tail], "Tail", pivot=(0.0, -0.48, 0.74))

    export_glb("ghost_direwolf.glb")


# ==============================================================================
# 2. JON SNOW — SCULPTED NIGHT'S WATCH LORD COMMANDER (Forward = +Y, Up = +Z)
# ==============================================================================
def build_jon_snow():
    clear_scene()
    leather_mat = make_mat("NWLeather", (0.09, 0.10, 0.13), roughness=0.62, metallic=0.12)
    quilted_mat = make_mat("NWQuilted", (0.06, 0.07, 0.09), roughness=0.78, metallic=0.08)
    fur_mat = make_mat("WolfFur", (0.12, 0.13, 0.16), roughness=0.95)
    steel_mat = make_mat("ValyrianSteel", (0.72, 0.77, 0.84), roughness=0.22, metallic=0.92)
    bronze_mat = make_mat("StarkBronze", (0.68, 0.48, 0.22), roughness=0.32, metallic=0.82)
    skin_mat = make_mat("Skin", (0.76, 0.58, 0.48), roughness=0.58)
    hair_mat = make_mat("JonHair", (0.05, 0.045, 0.05), roughness=0.82)
    pommel_mat = make_mat("GhostPommel", (0.92, 0.94, 0.97), roughness=0.28)
    wood_mat = make_mat("TorchWood", (0.18, 0.11, 0.06), roughness=0.88)
    iron_mat = make_mat("DarkIron", (0.14, 0.16, 0.20), roughness=0.45, metallic=0.78)
    ember_mat = make_mat("DragonglassCore", (0.98, 0.42, 0.06), roughness=0.2, emission=(1.0, 0.45, 0.08), emission_strength=3.5)

    # --- TORSO (Sculpted northern leather armor, fur mantle, belts, Longclaw!) ---
    torso_els = [
        ('ELLIPSOID', (0.0, 0.0, 1.32), 0.24, (1.18, 0.76, 1.05), None),
        ('ELLIPSOID', (0.0, 0.0, 1.08), 0.20, (1.06, 0.72, 0.95), None),
        ('ELLIPSOID', (0.0, 0.0, 0.92), 0.22, (1.08, 0.78, 0.82), None),
    ]
    torso_core = create_metaball_mesh("JonTorsoCore", torso_els, resolution=0.032, mat=leather_mat, decimate_ratio=0.45)

    torso_parts = [torso_core]

    # Flared quilted northern surcoat skirt with sculpted folds
    skirt = add_cylinder((0.0, 0.0, 0.74), 0.34, 0.23, 0.42, verts=16, scale=(1.06, 0.82, 1.0), mat=quilted_mat)
    add_displace(skirt, 'WOOD', noise_scale=0.35, strength=0.018, name="Folds")
    apply_modifiers(skirt)
    torso_parts.append(skirt)

    # Heavy leather waist belt + brass Stark medallion buckle
    belt = add_cylinder((0.0, 0.0, 0.92), 0.255, 0.245, 0.10, verts=16, scale=(1.1, 0.82, 1.0), mat=wood_mat)
    torso_parts.append(belt)
    buckle = add_box((0.0, 0.21, 0.92), (0.12, 0.04, 0.11), bevel=0.015, mat=bronze_mat)
    torso_parts.append(buckle)

    # Fluted steel neck gorget
    bpy.ops.mesh.primitive_torus_add(major_radius=0.17, minor_radius=0.038, location=(0, 0, 1.50))
    gorget = bpy.context.active_object
    set_smooth(gorget)
    gorget.data.materials.append(steel_mat)
    torso_parts.append(gorget)

    # Sculpted Shaggy Wolf-Fur Night's Watch Mantle across shoulders!
    fur_els = [
        ('ELLIPSOID', (0.0, -0.10, 1.48), 0.19, (1.55, 0.85, 0.75), None),
        ('ELLIPSOID', (-0.28, -0.04, 1.46), 0.17, (1.1, 0.95, 0.78), None),
        ('ELLIPSOID', (0.28, -0.04, 1.46), 0.17, (1.1, 0.95, 0.78), None),
        ('BALL', (-0.40, 0.0, 1.42), 0.14, (1, 1, 1), None),
        ('BALL', (0.40, 0.0, 1.42), 0.14, (1, 1, 1), None),
        ('ELLIPSOID', (0.0, 0.11, 1.49), 0.13, (1.45, 0.65, 0.62), None),
    ]
    mantle = create_metaball_mesh("WolfMantle", fur_els, resolution=0.032, mat=fur_mat, decimate_ratio=0.4)
    add_displace(mantle, 'CLOUDS', noise_scale=0.12, strength=0.038, name="ShagFur")
    apply_modifiers(mantle)
    torso_parts.append(mantle)

    # Flared metallic steel pauldrons beneath fur
    for side in (-1, 1):
        pauldron = add_sphere((side * 0.40, 0.0, 1.38), 0.17, segs=12, rings=10,
                              scale=(1.1, 1.0, 0.72), rot=(0, side * 0.45, 0), mat=steel_mat)
        torso_parts.append(pauldron)

    # LONGCLAW — Ornate Valyrian Steel Sword slung diagonally across his back (-Y face)!
    sword_parts = []
    scab = add_box((0, 0, -0.16), (0.085, 0.035, 1.06), bevel=0.008, mat=wood_mat)
    sword_parts.append(scab)
    chape = add_cylinder((0, 0, -0.71), 0.006, 0.04, 0.12, verts=8, mat=steel_mat)
    sword_parts.append(chape)
    blade = add_box((0, 0, 0.30), (0.06, 0.018, 0.24), bevel=0.005, mat=steel_mat)
    sword_parts.append(blade)
    guard = add_box((0, 0, 0.40), (0.34, 0.04, 0.042), bevel=0.012, mat=steel_mat)
    sword_parts.append(guard)
    hilt = add_cylinder((0, 0, 0.54), 0.025, 0.021, 0.26, verts=10, mat=quilted_mat)
    sword_parts.append(hilt)
    # Sculpted White Direwolf Pommel!
    pommel = add_sphere((0, 0.01, 0.70), 0.056, segs=10, rings=8, scale=(0.85, 1.25, 1.05), mat=pommel_mat)
    sword_parts.append(pommel)
    for side in (-1, 1):
        pe = add_cylinder((side * 0.028, -0.01, 0.76), 0.018, 0.003, 0.055, verts=5, mat=pommel_mat)
        sword_parts.append(pe)

    sword = join_objects(sword_parts, "Longclaw", pivot=(0, 0, 0))
    sword.location = Vector((0.08, -0.24, 1.22))
    sword.rotation_euler = Euler((0.08, -0.58, 0.0))
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT')
    sword.select_set(True)
    bpy.context.view_layer.objects.active = sword
    bpy.ops.object.transform_apply(location=True, rotation=True)
    torso_parts.append(sword)

    join_objects(torso_parts, "Torso", pivot=(0.0, 0.0, 1.15))

    # --- HEAD & SCULPTED WAVY DARK NORTHERN HAIR ---
    head_parts = []
    neck = add_cylinder((0, 0, 1.57), 0.092, 0.085, 0.16, verts=10, mat=skin_mat)
    head_parts.append(neck)
    skull = add_sphere((0, 0, 1.74), 0.158, segs=16, rings=12, scale=(0.90, 0.96, 1.10), mat=skin_mat)
    head_parts.append(skull)
    nose = add_cylinder((0, 0.155, 1.73), 0.022, 0.008, 0.06, verts=6, rot=(1.35, 0, 0), mat=skin_mat)
    head_parts.append(nose)

    # Sculpted wavy Jon Snow curls (metaball cluster + wave displacement!)
    hair_els = [
        ('ELLIPSOID', (0.0, -0.03, 1.81), 0.165, (1.02, 1.08, 0.85), None),
        ('ELLIPSOID', (0.0, -0.13, 1.71), 0.135, (1.12, 0.72, 1.15), None),
        ('ELLIPSOID', (-0.12, -0.08, 1.66), 0.095, (0.8, 0.9, 1.25), None),
        ('ELLIPSOID', (0.12, -0.08, 1.66), 0.095, (0.8, 0.9, 1.25), None),
        ('BALL', (0.0, -0.15, 1.59), 0.09, (1, 1, 1), None),
    ]
    hair = create_metaball_mesh("JonHairRaw", hair_els, resolution=0.026, mat=hair_mat, decimate_ratio=0.45)
    add_displace(hair, 'CLOUDS', noise_scale=0.09, strength=0.022, name="Curls")
    apply_modifiers(hair)
    head_parts.append(hair)

    join_objects(head_parts, "Head", pivot=(0.0, 0.0, 1.64))

    # --- ARTICULATED ARMS + DRAGONGLASS TORCH IN LEFT HAND ---
    def build_arm(name, side, has_torch=False):
        x = side * 0.43
        els = [
            ('CAPSULE', (x, 0.0, 1.26), 0.078, (0.15, 0.15, 0.15), None),
            ('CAPSULE', (x, 0.03, 0.98), 0.065, (0.15, 0.15, 0.15), (0.18, 0, 0)),
            ('BALL', (x, 0.06, 0.82), 0.064, (1, 1, 1), None),
        ]
        arm = create_metaball_mesh(name + "_raw", els, resolution=0.026, mat=leather_mat, decimate_ratio=0.45)
        aparts = [arm]
        # Armored leather vambrace gauntlet cuff
        vambrace = add_cylinder((x, 0.03, 0.97), 0.072, 0.082, 0.24, verts=10, rot=(0.18, 0, 0), mat=quilted_mat)
        aparts.append(vambrace)

        if has_torch:
            # Wrought-iron Dragonglass Torch angled forward in Jon's left hand!
            t_parts = []
            shaft = add_cylinder((0, 0, 0.12), 0.024, 0.030, 0.62, verts=8, mat=wood_mat)
            t_parts.append(shaft)
            cage = add_cylinder((0, 0, 0.44), 0.045, 0.095, 0.18, verts=8, mat=iron_mat)
            t_parts.append(cage)
            coals = add_sphere((0, 0, 0.50), 0.075, segs=10, rings=8, mat=ember_mat)
            t_parts.append(coals)
            torch = join_objects(t_parts, "TorchMesh", pivot=(0, 0, 0))
            torch.location = Vector((x - 0.02, 0.14, 0.84))
            torch.rotation_euler = Euler((-0.58, 0, 0))
            bpy.context.view_layer.update()
            bpy.ops.object.select_all(action='DESELECT')
            torch.select_set(True)
            bpy.context.view_layer.objects.active = torch
            bpy.ops.object.transform_apply(location=True, rotation=True)
            aparts.append(torch)

        return join_objects(aparts, name, pivot=(x, 0.0, 1.44))

    build_arm("Arm_L", -1, has_torch=True)
    build_arm("Arm_R", 1, has_torch=False)

    # --- ARTICULATED LEGS WITH FUR-TRIMMED HEAVY BOOTS ---
    def build_leg(name, side):
        x = side * 0.18
        els = [
            ('CAPSULE', (x, 0.0, 0.58), 0.098, (0.18, 0.18, 0.18), None),
            ('CAPSULE', (x, -0.01, 0.25), 0.082, (0.18, 0.18, 0.18), None),
            ('ELLIPSOID', (x, 0.05, 0.065), 0.082, (0.95, 1.48, 0.72), None),
        ]
        leg = create_metaball_mesh(name + "_raw", els, resolution=0.028, mat=leather_mat, decimate_ratio=0.45)
        lparts = [leg]
        fur_cuff = add_cylinder((x, 0.0, 0.36), 0.105, 0.118, 0.12, verts=12, mat=fur_mat)
        add_displace(fur_cuff, 'CLOUDS', noise_scale=0.12, strength=0.018, name="BootFur")
        apply_modifiers(fur_cuff)
        lparts.append(fur_cuff)
        return join_objects(lparts, name, pivot=(x, 0.0, 0.78))

    build_leg("Leg_L", -1)
    build_leg("Leg_R", 1)

    export_glb("jon_snow.glb")


# ==============================================================================
# 3. VISERION — SCULPTED UNDEAD ICE DRAGON (Forward = +Y, Up = +Z)
# ==============================================================================
def build_viserion_dragon():
    clear_scene()
    scale_mat = make_mat("DragonScales", (0.11, 0.16, 0.23), roughness=0.42, metallic=0.35)
    wing_mat = make_mat("DragonMembrane", (0.05, 0.12, 0.20), roughness=0.48, metallic=0.1,
                        emission=(0.04, 0.35, 0.65), emission_strength=0.45, alpha=0.9)
    bone_mat = make_mat("DragonBone", (0.20, 0.26, 0.34), roughness=0.55, metallic=0.25)
    ice_fire_mat = make_mat("BlueFireCore", (0.25, 0.90, 1.0), roughness=0.1,
                            emission=(0.25, 0.90, 1.0), emission_strength=5.0)

    # Sculpted muscular dragon body + curving serpentine neck + roaring horned skull!
    body_els = [
        # Muscular chest & ribcage
        ('ELLIPSOID', (0.0, 0.6, 0.0), 1.15, (0.95, 1.55, 0.88), None),
        ('ELLIPSOID', (0.0, -1.2, -0.05), 0.82, (0.85, 1.55, 0.78), None),
        # Sinuous arched neck
        ('ELLIPSOID', (0.0, 2.2, 0.35), 0.56, (0.78, 1.45, 0.78), (0.35, 0, 0)),
        ('ELLIPSOID', (0.0, 3.4, 0.85), 0.45, (0.78, 1.35, 0.78), (0.25, 0, 0)),
        # Draconic skull & jaws
        ('ELLIPSOID', (0.0, 4.4, 1.05), 0.50, (0.82, 1.45, 0.75), None),
        ('ELLIPSOID', (0.0, 5.2, 1.08), 0.32, (0.75, 1.55, 0.58), None),
        ('ELLIPSOID', (0.0, 5.05, 0.72), 0.24, (0.70, 1.40, 0.45), (-0.28, 0, 0)),
        # Tapered whip tail built smoothly into body
        ('ELLIPSOID', (0.0, -2.8, -0.15), 0.52, (0.82, 1.75, 0.78), None),
        ('ELLIPSOID', (0.0, -4.6, -0.22), 0.35, (0.80, 1.85, 0.76), None),
        ('ELLIPSOID', (0.0, -6.5, -0.18), 0.22, (0.78, 1.95, 0.74), None),
        ('ELLIPSOID', (0.0, -8.3, -0.05), 0.13, (0.75, 1.95, 0.75), None),
    ]
    body = create_metaball_mesh("ViserionBodyRaw", body_els, resolution=0.14, mat=scale_mat, decimate_ratio=0.45)
    add_displace(body, 'VORONOI', noise_scale=0.35, strength=0.075, name="Scales")
    apply_modifiers(body)

    bparts = [body]
    # Glowing torn ice-fire chest & throat core
    core = add_sphere((0, 1.0, -0.45), 0.65, segs=12, rings=8, scale=(0.8, 1.4, 0.6), mat=ice_fire_mat)
    bparts.append(core)
    throat_glow = add_sphere((0, 4.95, 0.92), 0.24, segs=10, rings=8, mat=ice_fire_mat)
    bparts.append(throat_glow)

    # Swept curved dragon horns & glowing ice-blue eyes
    for side in (-1, 1):
        horn = add_cylinder((side * 0.36, 3.85, 1.52), 0.14, 0.015, 1.65, verts=7,
                            rot=(-0.95, side * -0.28, 0), mat=bone_mat)
        bparts.append(horn)
        eye = add_sphere((side * 0.28, 4.78, 1.20), 0.09, segs=8, rings=6, mat=ice_fire_mat)
        bparts.append(eye)

    # Dorsal spine ridge spikes running neck -> tail
    for i in range(11):
        y = 3.2 - i * 1.05
        z = 1.25 - i * 0.12 if i < 3 else 0.92 - abs(i - 3) * 0.11
        h = 0.72 if i < 6 else 0.45
        sp = add_cylinder((0, y, z), 0.12, 0.012, h, verts=5, rot=(-0.45, 0, 0), mat=bone_mat)
        bparts.append(sp)

    join_objects(bparts, "Body", pivot=(0, 0, 0))

    # Sculpted Curved Bat-Wings (Inner & Outer articulated sections!)
    def build_wing(side):
        # Inner wing panel + skeletal leading bone + fingers
        in_parts = []
        spar = add_cylinder((side * 2.4, 0.85, 0.22), 0.16, 0.11, 4.6, verts=8,
                            rot=(0, math.pi / 2, side * 0.06), mat=bone_mat)
        in_parts.append(spar)

        bm = bmesh.new()
        pts = [
            (side * 0.5, 0.8, 0.18),
            (side * 4.7, 1.05, 0.22),
            (side * 4.5, -2.4, -0.05),
            (side * 2.9, -1.6, -0.15),
            (side * 1.9, -2.7, -0.08),
            (side * 0.6, -2.1, -0.12),
        ]
        verts = [bm.verts.new(p) for p in pts]
        bm.faces.new(verts)
        bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=2, use_grid_fill=True)
        m = bpy.data.meshes.new(f"WingIn_{side}")
        bm.to_mesh(m)
        bm.free()
        wmesh = bpy.data.objects.new(f"WingInObj_{side}", m)
        bpy.context.collection.objects.link(wmesh)
        wmesh.data.materials.append(wing_mat)
        set_smooth(wmesh)
        in_parts.append(wmesh)

        in_name = "Wing_L_Inner" if side < 0 else "Wing_R_Inner"
        join_objects(in_parts, in_name, pivot=(side * 0.85, 0.75, 0.22))

        # Outer sweeping wingtip + finger spars
        out_parts = []
        ospar = add_cylinder((side * 7.2, 0.65, 0.20), 0.11, 0.03, 5.2, verts=8,
                             rot=(0, math.pi / 2, side * -0.16), mat=bone_mat)
        out_parts.append(ospar)
        for fi, fy in enumerate((-0.8, -2.3)):
            fspar = add_cylinder((side * (5.9 + fi * 0.5), fy * 0.5, 0.1), 0.06, 0.015, 3.6, verts=6,
                                 rot=(0.85, math.pi / 2, side * (-0.35 - fi * 0.25)), mat=bone_mat)
            out_parts.append(fspar)

        bm2 = bmesh.new()
        pts2 = [
            (side * 4.7, 1.05, 0.22),
            (side * 9.8, 0.15, 0.18),
            (side * 8.1, -2.3, -0.12),
            (side * 6.5, -1.7, -0.18),
            (side * 4.5, -2.4, -0.05),
        ]
        verts2 = [bm2.verts.new(p) for p in pts2]
        bm2.faces.new(verts2)
        bmesh.ops.subdivide_edges(bm2, edges=bm2.edges, cuts=2, use_grid_fill=True)
        m2 = bpy.data.meshes.new(f"WingOut_{side}")
        bm2.to_mesh(m2)
        bm2.free()
        wmesh2 = bpy.data.objects.new(f"WingOutObj_{side}", m2)
        bpy.context.collection.objects.link(wmesh2)
        wmesh2.data.materials.append(wing_mat)
        set_smooth(wmesh2)
        out_parts.append(wmesh2)

        out_name = "Wing_L_Outer" if side < 0 else "Wing_R_Outer"
        join_objects(out_parts, out_name, pivot=(side * 4.7, 1.05, 0.22))

    build_wing(-1)
    build_wing(1)
    export_glb("viserion_dragon.glb")


# ==============================================================================
# 4. NIGHT KING — SCULPTED FROST-HORNED MONARCH (Forward = +Y, Up = +Z)
# ==============================================================================
def build_night_king():
    clear_scene()
    skin_mat = make_mat("NKSkin", (0.52, 0.68, 0.80), roughness=0.42, metallic=0.1)
    armor_mat = make_mat("NKArmor", (0.07, 0.11, 0.16), roughness=0.35, metallic=0.78)
    spear_mat = make_mat("IceSpear", (0.65, 0.90, 1.0), roughness=0.08, metallic=0.2,
                         emission=(0.08, 0.55, 0.95), emission_strength=1.4, alpha=0.92)
    eye_mat = make_mat("NKEye", (0.20, 0.92, 1.0), roughness=0.05,
                       emission=(0.20, 0.92, 1.0), emission_strength=6.0)

    # Tall regal gothic-ice armored torso + horned skull
    t_els = [
        ('ELLIPSOID', (0, 0, 1.38), 0.25, (1.12, 0.72, 1.15), None),
        ('ELLIPSOID', (0, 0, 1.08), 0.19, (0.95, 0.68, 1.05), None),
    ]
    torso = create_metaball_mesh("NKTorsoRaw", t_els, resolution=0.032, mat=armor_mat, decimate_ratio=0.45)
    tparts = [torso]

    # Ribbed chest plates + spiked shoulder armor + armored tassets
    for rz in (1.42, 1.28, 1.14):
        rib = add_cylinder((0, 0.04, rz), 0.26, 0.24, 0.06, verts=12, scale=(1.1, 0.78, 1.0), mat=armor_mat)
        tparts.append(rib)
    tasset = add_cylinder((0, 0, 0.78), 0.32, 0.21, 0.44, verts=10, scale=(1.05, 0.78, 1.0), mat=armor_mat)
    tparts.append(tasset)
    for side in (-1, 1):
        sh = add_cylinder((side * 0.42, 0, 1.56), 0.16, 0.02, 0.44, verts=6, rot=(0, side * 0.55, 0), mat=armor_mat)
        tparts.append(sh)

    # Gaunt sculpted skull + iconic 7-horn Frost Crown
    neck = add_cylinder((0, 0, 1.66), 0.085, 0.078, 0.18, verts=10, mat=skin_mat)
    tparts.append(neck)
    skull = add_sphere((0, 0, 1.84), 0.155, segs=14, rings=10, scale=(0.86, 0.92, 1.14), mat=skin_mat)
    add_displace(skull, 'MUSGRAVE' if False else 'CLOUDS', noise_scale=0.12, strength=0.012, name="FrostCrease")
    apply_modifiers(skull)
    tparts.append(skull)

    for a in (-0.85, -0.56, -0.28, 0.0, 0.28, 0.56, 0.85):
        hlen = 0.30 - abs(a) * 0.11
        horn = add_cylinder(
            (math.sin(a) * 0.14, math.cos(a) * 0.04, 1.98 + (0.30 - hlen) * 0.18),
            0.034, 0.004, hlen, verts=6, rot=(-0.12, a * 0.52, 0), mat=skin_mat
        )
        tparts.append(horn)

    for side in (-1, 1):
        eye = add_sphere((side * 0.062, 0.14, 1.85), 0.026, segs=8, rings=6, mat=eye_mat)
        tparts.append(eye)

    join_objects(tparts, "Torso", pivot=(0, 0, 1.25))

    # Articulated Arms + Translucent Crystalline Ice Spear in Right Hand!
    def build_nk_arm(name, side, has_spear=False):
        x = side * 0.44
        arm = add_cylinder((x, 0, 1.16), 0.062, 0.082, 0.68, verts=10, mat=armor_mat)
        aparts = [arm]
        if has_spear:
            spear = add_cylinder((x + 0.05, 0.38, 1.02), 0.042, 0.004, 2.65, verts=6, rot=(1.35, 0, 0), mat=spear_mat)
            aparts.append(spear)
        return join_objects(aparts, name, pivot=(x, 0, 1.54))

    build_nk_arm("Arm_L", -1, False)
    build_nk_arm("Arm_R", 1, True)

    for name, side in (("Leg_L", -1), ("Leg_R", 1)):
        x = side * 0.18
        leg = add_cylinder((x, 0, 0.42), 0.075, 0.098, 0.82, verts=10, mat=armor_mat)
        join_objects([leg], name, pivot=(x, 0, 0.82))

    export_glb("night_king.glb")


# ==============================================================================
# 5. WEIRWOOD TREE — ORGANIC GNARLED BONE-WHITE TREE + CRIMSON CANOPY!
# ==============================================================================
def build_weirwood_tree():
    clear_scene()
    bark_mat = make_mat("WeirwoodBark", (0.86, 0.88, 0.91), roughness=0.78, use_vcol=True)
    leaf_mat = make_mat("WeirwoodLeaf", (0.58, 0.05, 0.06), roughness=0.68,
                        emission=(0.24, 0.02, 0.02), emission_strength=0.35, use_vcol=True)

    # Build real branching tree skeleton with Blender SKIN + SUBSURF modifiers!
    mesh = bpy.data.meshes.new("WeirwoodSkel")
    obj = bpy.data.objects.new("WeirwoodTrunk", mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    rng = random.Random(101)

    # Main twisted trunk
    trunk_pts = [
        (0.0, 0.0, -0.2),
        (0.08, -0.05, 1.2),
        (-0.12, 0.08, 2.5),
        (-0.22, 0.05, 3.8),
        (-0.15, -0.06, 4.9),
    ]
    tverts = [bm.verts.new(p) for p in trunk_pts]
    for i in range(len(tverts) - 1):
        bm.edges.new((tverts[i], tverts[i + 1]))

    # Gnarled sprawling roots
    for r in range(5):
        ang = (r / 5.0) * math.pi * 2 + 0.3
        v1 = bm.verts.new((math.cos(ang) * 0.75, math.sin(ang) * 0.75, 0.35))
        v2 = bm.verts.new((math.cos(ang) * 1.45, math.sin(ang) * 1.45, -0.2))
        bm.edges.new((tverts[0], v1))
        bm.edges.new((v1, v2))

    # Sweeping gnarled branches + twigs -> record tips for crimson foliage clouds!
    canopy_tips = []
    for b in range(6):
        ang = (b / 6.0) * math.pi * 2 + rng.uniform(-0.25, 0.25)
        start_v = tverts[2 if b < 2 else (3 if b < 4 else 4)]
        mid_p = start_v.co + Vector((math.cos(ang) * 1.35, math.sin(ang) * 1.35, rng.uniform(0.6, 1.25)))
        end_p = mid_p + Vector((math.cos(ang + 0.3) * 1.45, math.sin(ang + 0.3) * 1.45, rng.uniform(0.35, 0.95)))
        vm = bm.verts.new(mid_p)
        ve = bm.verts.new(end_p)
        bm.edges.new((start_v, vm))
        bm.edges.new((vm, ve))
        canopy_tips.append(end_p)
        # Secondary fork
        fork_p = mid_p + Vector((math.cos(ang - 0.55) * 1.15, math.sin(ang - 0.55) * 1.15, rng.uniform(0.4, 0.85)))
        vf = bm.verts.new(fork_p)
        bm.edges.new((vm, vf))
        canopy_tips.append(fork_p)

    bm.to_mesh(mesh)
    bm.free()

    skin = obj.modifiers.new("Skin", 'SKIN')
    skin.use_smooth_shade = True
    # Taper branch radii organically by height & distance from center
    for i, sv in enumerate(obj.data.skin_vertices[0].data):
        co = obj.data.vertices[i].co
        dist_xy = math.hypot(co.x, co.y)
        if co.z < 0.5:
            rad = 0.55 if dist_xy < 0.3 else 0.22
        else:
            rad = max(0.10, 0.44 - dist_xy * 0.11 - max(0, co.z - 2.0) * 0.04)
        sv.radius = (rad, rad)

    sub = obj.modifiers.new("Subsurf", 'SUBSURF')
    sub.levels = 1
    add_displace(obj, 'CLOUDS', noise_scale=0.35, strength=0.055, name="Bark")
    apply_modifiers(obj)
    set_smooth(obj)
    obj.data.materials.append(bark_mat)
    paint_slope_snow(obj, (0.76, 0.78, 0.82), (0.95, 0.97, 0.99), snow_min_z_normal=0.3)

    # Rich layered blood-crimson Weirwood leaf canopy clusters at every branch tip!
    leaf_objs = []
    for tip in canopy_tips:
        for _ in range(3):
            offset = Vector((rng.uniform(-0.85, 0.85), rng.uniform(-0.85, 0.85), rng.uniform(-0.35, 0.55)))
            r = rng.uniform(0.65, 1.15)
            cl = add_sphere(tip + offset, r, segs=10, rings=7, scale=(1.25, 1.15, 0.72), mat=leaf_mat)
            add_displace(cl, 'CLOUDS', noise_scale=0.45, strength=0.22, name="LeafNoise")
            apply_modifiers(cl)
            paint_slope_snow(cl, (0.42, 0.025, 0.03), (0.78, 0.09, 0.08), snow_min_z_normal=0.1, noise_amt=0.25)
            leaf_objs.append(cl)

    join_objects([obj] + leaf_objs, "WeirwoodTree", pivot=(0, 0, 0))
    export_glb("weirwood_tree.glb")


# ==============================================================================
# 6. NORTHERN PINE — LUSH SNOW-LADEN ARCTIC SPRUCE TREE
# ==============================================================================
def build_northern_pine():
    clear_scene()
    bark_mat = make_mat("PineBark", (0.14, 0.09, 0.06), roughness=0.92)
    foliage_mat = make_mat("SnowyPine", (0.06, 0.16, 0.14), roughness=0.86, use_vcol=True)

    parts = []
    trunk = add_cylinder((0, 0, 3.6), 0.36, 0.06, 7.6, verts=9, mat=bark_mat)
    parts.append(trunk)

    # 7 overlapping drooping noisy pine bough tiers with slope-painted heavy snow on top!
    rng = random.Random(77)
    for tier in range(7):
        z = 1.6 + tier * 0.98
        rad = 2.45 - tier * 0.30
        h = 1.95 - tier * 0.12
        cone = add_cylinder((0, 0, z), rad, 0.08, h, verts=16, rot=(0, 0, rng.uniform(0, 3.14)), mat=foliage_mat)
        sub = cone.modifiers.new("Sub", 'SUBSURF')
        sub.levels = 1
        add_displace(cone, 'CLOUDS', noise_scale=0.45, strength=0.26, name="Boughs")
        apply_modifiers(cone)
        set_smooth(cone)
        paint_slope_snow(cone, (0.04, 0.14, 0.13), (0.86, 0.92, 0.98), snow_min_z_normal=0.38, noise_amt=0.18)
        parts.append(cone)

    join_objects(parts, "NorthernPine", pivot=(0, 0, 0))
    export_glb("northern_pine.glb")


# ==============================================================================
# 7. CANYON CLIFF & GLACIAL MONOLITH — VORONOI/NOISE SCULPTED GEOLOGY
# ==============================================================================
def build_canyon_cliff():
    clear_scene()
    cliff_mat = make_mat("ArcticCliff", (0.14, 0.18, 0.24), roughness=0.88, use_vcol=True)

    # Massive craggy stratified northern mountain ridge with natural snow settled on ledges!
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1.0, location=(0, 0, 0))
    cliff = bpy.context.active_object
    cliff.scale = (9.5, 8.0, 14.5)
    bpy.ops.object.transform_apply(scale=True)
    # Flatten bottom below z=0 and sharpen crest ridges
    for v in cliff.data.vertices:
        if v.co.z < 0:
            v.co.z *= 0.22
        else:
            taper = max(0.25, 1.0 - (v.co.z / 16.0) * 0.65)
            v.co.x *= taper
            v.co.y *= taper
    add_displace(cliff, 'VORONOI', noise_scale=2.8, strength=2.3, name="Crags")
    add_displace(cliff, 'CLOUDS', noise_scale=1.1, strength=0.85, name="Strata")
    apply_modifiers(cliff)
    set_smooth(cliff)
    cliff.data.materials.append(cliff_mat)
    paint_slope_snow(cliff, (0.10, 0.14, 0.20), (0.86, 0.92, 0.98), snow_min_z_normal=0.50, noise_amt=0.16)

    join_objects([cliff], "CanyonCliff", pivot=(0, 0, 0))
    export_glb("canyon_cliff.glb")


def build_glacial_monolith():
    clear_scene()
    ice_mat = make_mat("GlacialCrystal", (0.45, 0.76, 0.96), roughness=0.14, metallic=0.12,
                       emission=(0.04, 0.22, 0.38), emission_strength=0.45, use_vcol=True)

    parts = []
    # Main jagged fractured crystalline ice spire cluster (fits ~2.2m width x 3.6m tall)
    spire_specs = [
        ((0.0, 0.0, 1.75), 1.02, 0.16, 3.65, (0, 0, 0.3)),
        ((-0.62, 0.22, 1.15), 0.56, 0.08, 2.45, (0.12, -0.22, 0.8)),
        ((0.64, -0.15, 1.25), 0.58, 0.09, 2.65, (-0.1, 0.20, 1.4)),
        ((0.08, 0.58, 0.95), 0.52, 0.08, 1.95, (0.24, 0.05, 0.2)),
    ]
    for loc, r1, r2, h, rot in spire_specs:
        sp = add_cylinder(loc, r1, r2, h, verts=7, rot=rot, mat=ice_mat)
        sub = sp.modifiers.new("Sub", 'SUBSURF')
        sub.levels = 1
        add_displace(sp, 'VORONOI', noise_scale=0.65, strength=0.18, name="IceFacet")
        apply_modifiers(sp)
        # Keep crisp faceted crystalline ice normals!
        for p in sp.data.polygons:
            p.use_smooth = False
        paint_slope_snow(sp, (0.28, 0.62, 0.88), (0.82, 0.94, 1.0), snow_min_z_normal=0.58, noise_amt=0.14)
        parts.append(sp)

    join_objects(parts, "GlacialMonolith", pivot=(0, 0, 0))
    export_glb("glacial_monolith.glb")


# ==============================================================================
# 8. CASTLE BLACK WATCHTOWER & WROUGHT-IRON BRAZIER PILLAR
# ==============================================================================
def build_watchtower_ruin():
    clear_scene()
    stone_mat = make_mat("CastleStone", (0.22, 0.26, 0.32), roughness=0.86, use_vcol=True)
    timber_mat = make_mat("OldTimber", (0.15, 0.10, 0.07), roughness=0.90)
    banner_mat = make_mat("CrowBanner", (0.04, 0.05, 0.07), roughness=0.94)

    parts = []
    # Main cylindrical stone keep tower with displaced masonry & snow-frosted crown
    tower = add_cylinder((0, 0, 5.2), 2.15, 1.72, 10.6, verts=16, mat=stone_mat)
    sub = tower.modifiers.new("Sub", 'SUBSURF')
    sub.levels = 1
    add_displace(tower, 'VORONOI', noise_scale=0.75, strength=0.14, name="Masonry")
    apply_modifiers(tower)
    paint_slope_snow(tower, (0.18, 0.22, 0.28), (0.84, 0.90, 0.96), snow_min_z_normal=0.55)
    parts.append(tower)

    # Corbelled stone ring + broken medieval crenellation merlons
    ring = add_cylinder((0, 0, 10.35), 2.02, 1.88, 0.55, verts=16, mat=stone_mat)
    paint_slope_snow(ring, (0.18, 0.22, 0.28), (0.85, 0.91, 0.97), snow_min_z_normal=0.45)
    parts.append(ring)

    for m in range(8):
        if m in (2, 5):  # weathered ruined gaps!
            continue
        ang = (m / 8.0) * math.pi * 2
        merlon = add_box(
            (math.cos(ang) * 1.76, math.sin(ang) * 1.76, 11.05),
            (0.68, 0.52, 0.92), rot=(0, 0, ang), bevel=0.04, mat=stone_mat
        )
        paint_slope_snow(merlon, (0.18, 0.22, 0.28), (0.86, 0.92, 0.98), snow_min_z_normal=0.45)
        parts.append(merlon)

    # Weathered timber parapet brace beams
    for bz in (6.5, 8.8):
        beam = add_box((0, 0, bz), (4.2, 0.22, 0.24), bevel=0.02, mat=timber_mat)
        parts.append(beam)

    join_objects(parts, "WatchtowerRuin", pivot=(0, 0, 0))
    export_glb("watchtower_ruin.glb")


def build_brazier_pillar():
    clear_scene()
    stone_mat = make_mat("BrazierStone", (0.20, 0.24, 0.30), roughness=0.84, use_vcol=True)
    iron_mat = make_mat("ForgedIron", (0.10, 0.12, 0.15), roughness=0.42, metallic=0.85)
    coals_mat = make_mat("HotCoals", (0.95, 0.32, 0.04), roughness=0.4,
                         emission=(1.0, 0.38, 0.05), emission_strength=3.8)

    parts = []
    # Stepped octagonal carved stone plinth + fluted shaft + beveled cornice
    for z, r1, r2, h in (
        (0.25, 0.68, 0.58, 0.52),
        (1.68, 0.48, 0.38, 2.38),
        (2.98, 0.42, 0.58, 0.30),
        (3.22, 0.62, 0.60, 0.18),
    ):
        st = add_cylinder((0, 0, z), r1, r2, h, verts=8, mat=stone_mat)
        paint_slope_snow(st, (0.18, 0.22, 0.28), (0.84, 0.90, 0.96), snow_min_z_normal=0.52)
        parts.append(st)

    # Forged iron fire bowl + vertical spiked iron cage ribs + glowing ember bed
    bowl = add_cylinder((0, 0, 3.50), 0.24, 0.48, 0.38, verts=8, mat=iron_mat)
    parts.append(bowl)
    for k in range(6):
        ang = (k / 6.0) * math.pi * 2
        rib = add_cylinder(
            (math.cos(ang) * 0.44, math.sin(ang) * 0.44, 3.74),
            0.032, 0.012, 0.58, verts=5, rot=(math.sin(ang) * 0.22, -math.cos(ang) * 0.22, 0), mat=iron_mat
        )
        parts.append(rib)
    coals = add_sphere((0, 0, 3.68), 0.36, segs=10, rings=8, scale=(1.0, 1.0, 0.55), mat=coals_mat)
    parts.append(coals)

    join_objects(parts, "BrazierPillar", pivot=(0, 0, 0))
    export_glb("brazier_pillar.glb")


def main():
    print(f"Building Game of Thrones GLB models into {OUT_DIR} ...")
    build_ghost_direwolf()
    build_jon_snow()
    build_viserion_dragon()
    build_night_king()
    build_weirwood_tree()
    build_northern_pine()
    build_canyon_cliff()
    build_glacial_monolith()
    build_watchtower_ruin()
    build_brazier_pillar()
    print("ALL 10 BLENDER GLB MODELS BUILT SUCCESSFULLY!")


if __name__ == "__main__":
    main()
