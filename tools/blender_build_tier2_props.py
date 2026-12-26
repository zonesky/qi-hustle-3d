"""
P2 Tier 2 Native Blender 5.x Low-Poly Miniature `.glb` Prop Builder.

Runs headless inside Windows Blender 5.3 directly from WSL:
  "/mnt/d/Blender Foundation/Blender 5.3/blender.exe" --background --python tools/blender_build_tier2_props.py -- --out "<output_dir>"

Generates all 4 Tier 2 handcrafted miniature diorama `.glb` props aligned with
`docs/UI_ART_DIRECTION.md` and `p2_glb_props_plan.md`:
  1. prop_notice_board.glb   (<= 600 tris, 2 draw calls) - Taiwanese timber exam notice board
  2. prop_tea_counter.glb    (<= 950 tris, 2 draw calls) - Hinoki tea counter (exact topY = 0.84)
  3. prop_lantern_pair.glb   (<= 400 tris, 2 draw calls) - Warm glowing red paper bamboo lantern
  4. prop_planter_bonsai.glb (<= 450 tris, 2 draw calls) - Celadon ceramic pot + sculpted tea bonsai (Instanced x8)
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Matrix


def parse_out_dir() -> str:
    argv = sys.argv
    if "--" in argv:
        extra = argv[argv.index("--") + 1 :]
        if "--out" in extra:
            idx = extra.index("--out")
            if idx + 1 < len(extra):
                return extra[idx + 1]
    return os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "models"))


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_str: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def make_pbr_material(
    name: str,
    roughness: float,
    metallic: float = 0.0,
    base_color=(1.0, 1.0, 1.0, 1.0),
    use_vertex_color: bool = True,
    emissive=None,
    emissive_strength: float = 1.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic

    if use_vertex_color:
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Col"
        nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])

    if emissive is not None:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emissive, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emissive_strength
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = (*emissive, 1.0)

    return mat


def add_beveled_box(bm: bmesh.types.BMesh, size, center, rot_euler=(0, 0, 0), bevel_width=0.0, segments=1):
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    mat_scale = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    bmesh.ops.transform(bm, matrix=mat_scale, verts=verts)

    if bevel_width > 0.0:
        edges = list({e for v in verts for e in v.link_edges})
        bev = bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=bevel_width,
            segments=segments,
            affect="EDGES",
            clamp_overlap=True,
        )
        verts = list(bev.get("verts", []))

    m = (
        Matrix.Translation(center)
        @ Matrix.Rotation(rot_euler[2], 4, "Z")
        @ Matrix.Rotation(rot_euler[1], 4, "Y")
        @ Matrix.Rotation(rot_euler[0], 4, "X")
    )
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    return verts


def add_cylinder(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    segments: int,
    center,
    rot_euler=(0, 0, 0),
    cap_ends: bool = True,
):
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segments,
        radius1=radius1,
        radius2=radius2,
        depth=depth,
    )
    verts = ret["verts"]
    m = (
        Matrix.Translation(center)
        @ Matrix.Rotation(rot_euler[2], 4, "Z")
        @ Matrix.Rotation(rot_euler[1], 4, "Y")
        @ Matrix.Rotation(rot_euler[0], 4, "X")
    )
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    return verts


def add_icosphere(bm: bmesh.types.BMesh, radius: float, subdivisions: int, center, scale=(1.0, 1.0, 1.0), rot_z=0.0):
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)
    verts = ret["verts"]
    m = (
        Matrix.Translation(center)
        @ Matrix.Rotation(rot_z, 4, "Z")
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    return verts


def add_lathe(bm: bmesh.types.BMesh, profile_rz: list[tuple[float, float]], segments: int):
    """Build a closed rotational mesh around Blender's Z axis from (radius, z) tuples."""
    rings = []
    created_verts = []
    for r, z in profile_rz:
        if r <= 1e-5:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
            created_verts.append(v)
        else:
            ring = []
            for s in range(segments):
                a = (s / segments) * math.tau
                v = bm.verts.new((math.cos(a) * r, math.sin(a) * r, z))
                ring.append(v)
                created_verts.append(v)
            rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        if len(r0) == 1 and len(r1) > 1:
            c = r0[0]
            for s in range(segments):
                v1, v2 = r1[s], r1[(s + 1) % segments]
                try:
                    bm.faces.new((c, v2, v1))
                except ValueError:
                    pass
        elif len(r0) > 1 and len(r1) == 1:
            c = r1[0]
            for s in range(segments):
                v1, v2 = r0[s], r0[(s + 1) % segments]
                try:
                    bm.faces.new((v1, v2, c))
                except ValueError:
                    pass
        elif len(r0) > 1 and len(r1) > 1:
            for s in range(segments):
                sn = (s + 1) % segments
                try:
                    bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                except ValueError:
                    pass
    return created_verts


def add_torus(
    bm: bmesh.types.BMesh,
    major_r: float,
    minor_r: float,
    major_seg: int,
    minor_seg: int,
    center,
    rot_euler=(0, 0, 0),
):
    rings = []
    verts = []
    for i in range(major_seg):
        theta = (i / major_seg) * math.tau
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(minor_seg):
            phi = (j / minor_seg) * math.tau
            r = major_r + minor_r * math.cos(phi)
            z = minor_r * math.sin(phi)
            v = bm.verts.new((r * ct, r * st, z))
            ring.append(v)
            verts.append(v)
        rings.append(ring)

    for i in range(major_seg):
        inext = (i + 1) % major_seg
        for j in range(minor_seg):
            jnext = (j + 1) % minor_seg
            try:
                bm.faces.new((rings[i][j], rings[inext][j], rings[inext][jnext], rings[i][jnext]))
            except ValueError:
                pass

    m = (
        Matrix.Translation(center)
        @ Matrix.Rotation(rot_euler[2], 4, "Z")
        @ Matrix.Rotation(rot_euler[1], 4, "Y")
        @ Matrix.Rotation(rot_euler[0], 4, "X")
    )
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    return verts


def paint_and_tag_faces(bm: bmesh.types.BMesh, verts, hex_color: str, mat_index: int, ao_lo=0.78, ao_hi=1.08):
    vset = set(verts)
    zs = [v.co.z for v in vset]
    zmin = min(zs) if zs else 0.0
    zspan = max(1e-4, (max(zs) - zmin) if zs else 1.0)
    r, g, b, _ = hex_to_linear_rgba(hex_color)
    color_layer = bm.loops.layers.color.verify()

    for f in bm.faces:
        if all(v in vset for v in f.verts):
            f.material_index = mat_index
            for loop in f.loops:
                t = max(0.0, min(1.0, (loop.vert.co.z - zmin) / zspan))
                shade = ao_lo + (ao_hi - ao_lo) * t
                loop[color_layer] = (
                    min(1.0, r * shade),
                    min(1.0, g * shade),
                    min(1.0, b * shade),
                    1.0,
                )


def finalize_and_export(name: str, bm: bmesh.types.BMesh, materials: list, target_height: float, out_path: str):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces)

    # Normalize to bottom-centered (0, 0, 0) & exact Z-height (Blender Z-up -> glTF Y-up)
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5
    zmin = min(zs)
    height = max(1e-4, max(zs) - zmin)
    scale = target_height / height

    m = Matrix.Diagonal((scale, scale, scale, 1.0)) @ Matrix.Translation((-cx, -cy, -zmin))
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)

    mesh = bpy.data.meshes.new(f"{name}_mesh")
    bm.to_mesh(mesh)
    if mesh.color_attributes:
        mesh.color_attributes[0].name = "Col"
    tri_count = len(mesh.polygons)
    bm.free()

    for mat in materials:
        mesh.materials.append(mat)

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)

    for p in mesh.polygons:
        p.use_smooth = False

    rna_props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    desired = {
        "filepath": out_path,
        "export_format": "GLB",
        "use_selection": True,
        "export_yup": True,
        "export_apply": True,
        "export_materials": "EXPORT",
        "export_normals": True,
        "export_texcoords": False,
        "export_vertex_color": "MATERIAL",
        "export_all_vertex_colors": True,
        "export_colors": True,
    }
    kwargs = {k: v for k, v in desired.items() if k in rna_props}
    bpy.ops.export_scene.gltf(**kwargs)
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"  [BLENDER GLB] {name}.glb -> {tri_count} tris | {len(materials)} mats | {size_kb:.1f} KB")


def build_notice_board(out_dir: str):
    """Tier 2 #1: Taiwanese hinoki timber exam notice board with pitched roof, cork board & pinned washi flyers."""
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.color.new("Col")

    # Twin weighted walnut pedestal feet + vertical hinoki posts (beveled)
    for sx in (-0.58, 0.58):
        v = add_beveled_box(bm, (0.16, 0.44, 0.09), (sx, 0.0, 0.045), bevel_width=0.012, segments=1)
        paint_and_tag_faces(bm, v, "#7A5032", 0, 0.84, 1.06)

        v = add_beveled_box(bm, (0.105, 0.105, 1.72), (sx, 0.0, 0.94), bevel_width=0.01, segments=1)
        paint_and_tag_faces(bm, v, "#B67E4E", 0, 0.86, 1.08)

    # Bottom structural rail & top lintel rail
    v = add_beveled_box(bm, (1.28, 0.09, 0.085), (0.0, 0.0, 0.56), bevel_width=0.008, segments=1)
    paint_and_tag_faces(bm, v, "#98643C", 0, 0.84, 1.06)

    v = add_beveled_box(bm, (1.36, 0.10, 0.095), (0.0, 0.0, 1.66), bevel_width=0.008, segments=1)
    paint_and_tag_faces(bm, v, "#98643C", 0, 0.86, 1.08)

    # Warm cork notice board panel inset between posts
    v = add_beveled_box(bm, (1.08, 0.055, 1.04), (0.0, 0.0, 1.11), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#D5A776", 0, 0.88, 1.06)

    # Pitched Taiwanese wooden eaves canopy (front + back slopes + ridge cap)
    v = add_beveled_box(bm, (1.58, 0.34, 0.06), (0.0, -0.14, 1.84), rot_euler=(-0.38, 0.0, 0.0), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#8B5935", 0, 0.86, 1.08)

    v = add_beveled_box(bm, (1.58, 0.34, 0.06), (0.0, 0.14, 1.84), rot_euler=(0.38, 0.0, 0.0), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#794C2D", 0, 0.84, 1.06)

    v = add_beveled_box(bm, (1.64, 0.095, 0.09), (0.0, 0.0, 1.94), bevel_width=0.012, segments=1)
    paint_and_tag_faces(bm, v, "#6B4327", 0, 0.86, 1.08)

    # Three layered handcrafted washi exam/announcement slips on front face (-Y faces camera)
    flyers = [
        ((-0.24, -0.038, 1.24), (0.0, 0.05, 0.0), (0.42, 0.016, 0.48), "#FAF0DC"),
        ((0.24, -0.040, 1.18), (0.0, -0.04, 0.0), (0.38, 0.016, 0.44), "#F5E4C3"),
        ((-0.02, -0.042, 0.82), (0.0, 0.03, 0.0), (0.64, 0.016, 0.28), "#FFF5E2"),
    ]
    for pos, rot, sz, col in flyers:
        v = add_beveled_box(bm, sz, pos, rot_euler=rot, bevel_width=0.0)
        paint_and_tag_faces(bm, v, col, 0, 0.94, 1.04)

    # Vermilion stamp seal + red cord press-bar + brass pins & finials (Material 1)
    v = add_beveled_box(bm, (0.11, 0.014, 0.11), (-0.15, -0.048, 1.12), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#C94433", 1, 0.88, 1.08)

    v = add_beveled_box(bm, (1.12, 0.024, 0.024), (0.0, -0.048, 0.98), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#B83B2D", 1, 0.84, 1.06)

    for px, pz in [(-0.24, 1.44), (0.24, 1.36), (-0.26, 0.92), (0.22, 0.92)]:
        v = add_cylinder(bm, 0.022, 0.022, 0.018, 6, (px, -0.054, pz), (math.pi / 2.0, 0.0, 0.0))
        paint_and_tag_faces(bm, v, "#E2AF4E", 1, 0.88, 1.14)

    for rx in (-0.82, 0.82):
        v = add_beveled_box(bm, (0.06, 0.075, 0.12), (rx, 0.0, 1.96), bevel_width=0.0)
        paint_and_tag_faces(bm, v, "#D8A245", 1, 0.86, 1.14)

    mats = [
        make_pbr_material("hinoki_wood_notice_board", roughness=0.78, metallic=0.02),
        make_pbr_material("antique_brass_notice_trim", roughness=0.38, metallic=0.62),
    ]
    finalize_and_export("prop_notice_board", bm, mats, 2.02, os.path.join(out_dir, "prop_notice_board.glb"))


def build_tea_counter(out_dir: str):
    """
    Tier 2 #2: Foreground Taiwanese Hinoki Tea Stall Counter.
    Strictly spans z = 0.00..0.84 (STAGE_METRICS.counterTopY = 0.84), width = 6.84, depth = 0.88.
    """
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.color.new("Col")

    # 1. Grounded dark walnut toe-kick plinth (z = 0.00..0.075)
    v = add_beveled_box(bm, (6.64, 0.78, 0.075), (0.0, 0.02, 0.0375), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#68442B", 0, 0.84, 1.04)

    # 2. Main cedar counter cabinet core (z = 0.07..0.72)
    v = add_beveled_box(bm, (6.56, 0.76, 0.65), (0.0, 0.02, 0.395), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#B87D4E", 0, 0.86, 1.08)

    # 3. Handcrafted mortise-and-tenon vertical pilasters & recessed front wainscot panels (-Y faces camera)
    pilaster_xs = [-3.18, -1.60, 0.0, 1.60, 3.18]
    for px in pilaster_xs:
        v = add_beveled_box(bm, (0.12, 0.05, 0.64), (px, -0.37, 0.395), bevel_width=0.008, segments=1)
        paint_and_tag_faces(bm, v, "#945E37", 0, 0.86, 1.08)

    bay_centers = [-2.39, -0.80, 0.80, 2.39]
    for bx in bay_centers:
        # Warm cedar raised bevel panel
        v = add_beveled_box(bm, (1.36, 0.032, 0.46), (bx, -0.365, 0.38), bevel_width=0.008, segments=1)
        paint_and_tag_faces(bm, v, "#CC9360", 0, 0.88, 1.10)
        # Subtle vertical timber slat ribs inside each wainscot bay
        for ox in (-0.36, 0.0, 0.36):
            v = add_beveled_box(bm, (0.04, 0.025, 0.42), (bx + ox, -0.382, 0.38), bevel_width=0.0)
            paint_and_tag_faces(bm, v, "#9E673E", 0, 0.86, 1.06)

    # Side end-cap corner posts for crisp 3/4 miniature diorama framing
    for sx in (-3.30, 3.30):
        v = add_beveled_box(bm, (0.08, 0.80, 0.65), (sx, 0.02, 0.395), bevel_width=0.0)
        paint_and_tag_faces(bm, v, "#9A633C", 0, 0.86, 1.08)

    # 4. Under-counter dark walnut molding lip (z = 0.71..0.745)
    v = add_beveled_box(bm, (6.78, 0.82, 0.038), (0.0, 0.0, 0.728), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#6F492E", 0, 0.86, 1.06)

    # 5. Thick Hinoki tabletop slab (top strictly flush at z = 0.840!)
    v = add_beveled_box(bm, (6.84, 0.78, 0.10), (0.0, 0.01, 0.79), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#EBD0AA", 0, 0.92, 1.06)

    # Rounded front bullnose roll along front edge (-Y = -0.38, top tangent at z = 0.840)
    v = add_cylinder(bm, 0.05, 0.05, 6.84, 10, (0.0, -0.38, 0.79), (0.0, math.pi / 2.0, 0.0))
    paint_and_tag_faces(bm, v, "#F1D8B6", 0, 0.90, 1.08)

    # 6. Material 1: Taiwanese tea-shop front half-curtain noren flaps + brass hanging rod under counter lip
    v = add_cylinder(bm, 0.014, 0.014, 6.40, 6, (0.0, -0.405, 0.705), (0.0, math.pi / 2.0, 0.0))
    paint_and_tag_faces(bm, v, "#E3B052", 1, 0.90, 1.14)

    noren_xs = [-2.52, -1.26, 0.0, 1.26, 2.52]
    for idx, nx in enumerate(noren_xs):
        # Softly angled warm vermilion/terracotta cotton noren flap
        tilt = -0.06 if idx % 2 == 0 else -0.09
        v = add_beveled_box(bm, (1.12, 0.022, 0.21), (nx, -0.415, 0.60), rot_euler=(tilt, 0.0, 0.0), bevel_width=0.0)
        paint_and_tag_faces(bm, v, "#D44E39" if idx % 2 == 0 else "#C84532", 1, 0.88, 1.10)
        # Cream woven hem bar on each noren flap
        v = add_beveled_box(bm, (1.06, 0.026, 0.032), (nx, -0.422, 0.515), rot_euler=(tilt, 0.0, 0.0), bevel_width=0.0)
        paint_and_tag_faces(bm, v, "#F7ECD4", 1, 0.92, 1.08)

    mats = [
        make_pbr_material("hinoki_counter_top_wood", roughness=0.68, metallic=0.02),
        make_pbr_material("vermilion_noren_fabric", roughness=0.84, metallic=0.02),
    ]
    finalize_and_export("prop_tea_counter", bm, mats, 0.84, os.path.join(out_dir, "prop_tea_counter.glb"))


def build_lantern_pair(out_dir: str):
    """Tier 2 #3: Handcrafted Taiwanese bamboo-ribbed glowing red paper lantern."""
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.color.new("Col")

    # Sculpted oval red paper lantern body (10-seg Lathe, z = 0.16..0.56)
    lantern_profile = [
        (0.0, 0.16),
        (0.105, 0.165),
        (0.165, 0.23),
        (0.195, 0.32),
        (0.195, 0.40),
        (0.165, 0.49),
        (0.105, 0.555),
        (0.0, 0.56),
    ]
    v = add_lathe(bm, lantern_profile, segments=10)
    paint_and_tag_faces(bm, v, "#E34B2D", 0, 0.84, 1.12)

    # Flowing vermilion silk tassel hanging at bottom (z = 0.00..0.115)
    v = add_cylinder(bm, 0.042, 0.016, 0.115, 6, (0.0, 0.0, 0.0575))
    paint_and_tag_faces(bm, v, "#C93524", 0, 0.78, 1.04)

    # Material 1: Dark walnut & antique brass collars, bamboo belly ribs, and top hanging hook
    v = add_cylinder(bm, 0.115, 0.105, 0.048, 10, (0.0, 0.0, 0.58))
    paint_and_tag_faces(bm, v, "#5C3A22", 1, 0.82, 1.06)

    v = add_cylinder(bm, 0.105, 0.115, 0.045, 10, (0.0, 0.0, 0.14))
    paint_and_tag_faces(bm, v, "#5C3A22", 1, 0.80, 1.04)

    # Brass top hanging stem & ring (z = 0.60..0.68)
    v = add_cylinder(bm, 0.016, 0.016, 0.075, 6, (0.0, 0.0, 0.642))
    paint_and_tag_faces(bm, v, "#E3B252", 1, 0.88, 1.14)

    # Two thin antique brass / bamboo waist hoops encircling the paper body
    for rz, rad in [(0.26, 0.184), (0.46, 0.184)]:
        v = add_torus(bm, rad, 0.010, 10, 4, (0.0, 0.0, rz))
        paint_and_tag_faces(bm, v, "#D69E45", 1, 0.84, 1.12)

    mats = [
        make_pbr_material(
            "red_lantern_paper",
            roughness=0.80,
            metallic=0.0,
            emissive=(0.95, 0.34, 0.10),
            emissive_strength=0.65,
        ),
        make_pbr_material("antique_brass_lantern_cap", roughness=0.40, metallic=0.65),
    ]
    finalize_and_export("prop_lantern_pair", bm, mats, 0.68, os.path.join(out_dir, "prop_lantern_pair.glb"))


def build_planter_bonsai(out_dir: str):
    """Tier 2 #4: Glazed celadon stoneware pot + sculpted miniature tea-bonsai (InstancedMesh x8)."""
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.color.new("Col")

    # 1. Hand-thrown curved celadon ceramic planter pot (10-seg Lathe, z = 0.00..0.42)
    pot_profile = [
        (0.0, 0.0),
        (0.22, 0.0),
        (0.29, 0.15),
        (0.32, 0.31),
        (0.35, 0.36),
        (0.345, 0.42),
        (0.285, 0.42),
        (0.27, 0.36),
        (0.0, 0.36),
    ]
    v = add_lathe(bm, pot_profile, segments=10)
    paint_and_tag_faces(bm, v, "#7AA08F", 0, 0.78, 1.10)

    # Warm stoneware collar rim band
    v = add_torus(bm, 0.338, 0.018, 10, 4, (0.0, 0.0, 0.39))
    paint_and_tag_faces(bm, v, "#B28460", 0, 0.84, 1.08)

    # 2. Material 1: Soil mound, gnarled tea-bonsai trunk & layered faceted matte foliage clouds
    v = add_cylinder(bm, 0.275, 0.22, 0.055, 8, (0.0, 0.0, 0.38))
    paint_and_tag_faces(bm, v, "#634632", 1, 0.82, 1.02)

    # Main angled bonsai trunk + secondary branch
    v = add_cylinder(bm, 0.058, 0.036, 0.34, 6, (-0.02, 0.0, 0.54), (0.08, -0.18, 0.0))
    paint_and_tag_faces(bm, v, "#6D4B32", 1, 0.80, 1.06)

    v = add_cylinder(bm, 0.032, 0.020, 0.24, 5, (0.09, 0.03, 0.64), (-0.12, 0.48, 0.0))
    paint_and_tag_faces(bm, v, "#745137", 1, 0.82, 1.08)

    # Four sculpted faceted matte tea-leaf cloud pads (icosphere sub=1 -> 20 tris each = super crisp low-poly!)
    clouds = [
        ((-0.05, 0.0, 0.88), 0.24, (1.18, 1.08, 0.72), 0.3, "#588B4E"),
        ((0.18, 0.04, 0.74), 0.19, (1.16, 1.05, 0.68), 1.4, "#669A58"),
        ((-0.21, -0.06, 0.68), 0.18, (1.14, 1.02, 0.70), 2.5, "#4C7D45"),
        ((0.02, -0.10, 0.76), 0.16, (1.10, 1.04, 0.68), 0.9, "#73A762"),
    ]
    for pos, rad, scl, rz, col in clouds:
        v = add_icosphere(bm, rad, subdivisions=1, center=pos, scale=scl, rot_z=rz)
        paint_and_tag_faces(bm, v, col, 1, 0.82, 1.12)

    mats = [
        make_pbr_material("celadon_ceramic_pot", roughness=0.44, metallic=0.04),
        make_pbr_material("tea_bush_foliage_wood", roughness=0.86, metallic=0.0),
    ]
    finalize_and_export("prop_planter_bonsai", bm, mats, 1.05, os.path.join(out_dir, "prop_planter_bonsai.glb"))


def main():
    out_dir = parse_out_dir()
    os.makedirs(out_dir, exist_ok=True)
    print(f"=== Blender {bpy.app.version_string} Tier 2 GLB Builder -> {out_dir} ===")
    build_notice_board(out_dir)
    build_tea_counter(out_dir)
    build_lantern_pair(out_dir)
    build_planter_bonsai(out_dir)
    print("=== Done ===")


if __name__ == "__main__":
    main()
