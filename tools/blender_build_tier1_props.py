"""
P2 Phase 2b Native Blender 5.x Low-Poly Miniature `.glb` Prop Builder.

Runs headless inside Windows Blender 5.3 directly from WSL:
  "/mnt/d/Blender Foundation/Blender 5.3/blender.exe" --background --python tools/blender_build_tier1_props.py -- --out "\\\\wsl.localhost\\Ubuntu\\home\\zonesky\\zonesky_project\\qi-hustle-3d\\public\\models"

Generates all 4 Tier 1 handcrafted miniature diorama `.glb` props aligned with
`docs/UI_ART_DIRECTION.md` and `p2_glb_props_plan.md`:
  1. prop_tea_cauldron.glb  (<= 750 tris, 2 draw calls)
  2. prop_gacha_machine.glb (<= 950 tris, 2 draw calls)
  3. prop_recycle_basin.glb (<= 550 tris, 2 draw calls)
  4. prop_cash_register.glb (<= 650 tris, 2 draw calls)
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector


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
    alpha: float = 1.0,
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

    if alpha < 0.999:
        if "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"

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

    m = Matrix.Translation(center) @ Matrix.Rotation(rot_euler[2], 4, "Z") @ Matrix.Rotation(
        rot_euler[1], 4, "Y"
    ) @ Matrix.Rotation(rot_euler[0], 4, "X")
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
    m = Matrix.Translation(center) @ Matrix.Rotation(rot_euler[2], 4, "Z") @ Matrix.Rotation(
        rot_euler[1], 4, "Y"
    ) @ Matrix.Rotation(rot_euler[0], 4, "X")
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    return verts


def add_uv_sphere(bm: bmesh.types.BMesh, radius: float, u_seg: int, v_seg: int, center):
    ret = bmesh.ops.create_uvsphere(bm, u_segments=u_seg, v_segments=v_seg, radius=radius)
    verts = ret["verts"]
    bmesh.ops.transform(bm, matrix=Matrix.Translation(center), verts=verts)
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

    m = Matrix.Translation(center) @ Matrix.Rotation(rot_euler[2], 4, "Z") @ Matrix.Rotation(
        rot_euler[1], 4, "Y"
    ) @ Matrix.Rotation(rot_euler[0], 4, "X")
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    return verts


def paint_and_tag_faces(bm: bmesh.types.BMesh, verts, hex_color: str, mat_index: int, ao_lo=0.76, ao_hi=1.08):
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
    # Ensure color attribute is named "Col" for glTF COLOR_0 export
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

    # Smooth normals on curved parts while keeping crisp shading
    for p in mesh.polygons:
        p.use_smooth = False

    # Filter glTF exporter kwargs dynamically for Blender 4.x / 5.x compatibility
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


def build_tea_cauldron(out_dir: str):
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.color.new("Col")

    # Plinth walnut base
    v = add_cylinder(bm, 0.205, 0.185, 0.045, 12, (0, 0, 0.0225))
    paint_and_tag_faces(bm, v, "#5E3B22", 0, 0.78, 1.0)

    # Three flared bronze tripod legs
    for i in range(3):
        a = (i * math.tau) / 3.0 + math.pi / 6.0
        v = add_cylinder(bm, 0.036, 0.024, 0.13, 6, (math.cos(a) * 0.135, math.sin(a) * 0.135, 0.095), (0.0, 0.14, a))
        paint_and_tag_faces(bm, v, "#7A593A", 0, 0.76, 1.04)

    # Sculpted alchemy cauldron belly (12-seg Lathe)
    profile = [
        (0.0, 0.10),
        (0.115, 0.11),
        (0.205, 0.19),
        (0.215, 0.27),
        (0.185, 0.34),
        (0.155, 0.375),
        (0.195, 0.41),
        (0.165, 0.425),
        (0.138, 0.365),
    ]
    v = add_lathe(bm, profile, 12)
    paint_and_tag_faces(bm, v, "#8C6843", 0, 0.74, 1.12)

    # Mid-belly brass cloud belt
    v = add_torus(bm, 0.208, 0.016, 12, 5, (0, 0, 0.245))
    paint_and_tag_faces(bm, v, "#D49E48", 0, 0.85, 1.12)

    # Two upright rim cloud-ears
    for side in (-1, 1):
        v = add_torus(bm, 0.048, 0.015, 8, 5, (side * 0.208, 0.0, 0.37), (math.pi / 2.0, 0.0, 0.0))
        paint_and_tag_faces(bm, v, "#C99342", 0, 0.82, 1.12)

    # Glowing amber tea-alchemy ember grate & center flame
    v = add_cylinder(bm, 0.125, 0.138, 0.03, 10, (0, 0, 0.375))
    paint_and_tag_faces(bm, v, "#F2A93B", 1, 0.90, 1.15)
    v = add_cylinder(bm, 0.065, 0.005, 0.06, 6, (0, 0, 0.41))
    paint_and_tag_faces(bm, v, "#FFE07A", 1, 0.95, 1.2)

    mats = [
        make_pbr_material("antique_brass_cauldron", roughness=0.42, metallic=0.58),
        make_pbr_material("ember_stone_glow", roughness=0.65, metallic=0.04, emissive=(0.82, 0.42, 0.12), emissive_strength=1.0),
    ]
    finalize_and_export("prop_tea_cauldron", bm, mats, 0.44, os.path.join(out_dir, "prop_tea_cauldron.glb"))


def build_gacha_machine(out_dir: str):
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.color.new("Col")

    # Beveled carved hinoki plinth + vermilion body (front faces -Y in Blender -> +Z in Three.js)
    v = add_beveled_box(bm, (0.92, 0.86, 0.16), (0, 0, 0.08), bevel_width=0.025, segments=1)
    paint_and_tag_faces(bm, v, "#6A4125", 0, 0.78, 1.02)

    v = add_beveled_box(bm, (0.80, 0.74, 0.72), (0, 0, 0.52), bevel_width=0.035, segments=1)
    paint_and_tag_faces(bm, v, "#C94432", 0, 0.82, 1.08)

    # Front dispenser chute frame & dark interior well (-Y is front in Blender for export_yup -> +Z)
    v = add_beveled_box(bm, (0.36, 0.08, 0.24), (0, -0.36, 0.30), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#C89B6E", 0, 0.84, 1.08)
    v = add_beveled_box(bm, (0.26, 0.06, 0.15), (0, -0.38, 0.29), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#4A3525", 0, 0.85, 0.95)

    # Brass rotary crank plate & handle on front (-Y)
    v = add_cylinder(bm, 0.115, 0.105, 0.04, 8, (0, -0.375, 0.62), (math.pi / 2.0, 0, 0))
    paint_and_tag_faces(bm, v, "#DFAA44", 0, 0.85, 1.12)
    v = add_beveled_box(bm, (0.19, 0.06, 0.055), (0, -0.42, 0.62), (0, 0.22, 0), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#F4C453", 0, 0.88, 1.15)

    # Middle hinoki collar + temple roof cap + brass finial
    v = add_beveled_box(bm, (0.86, 0.80, 0.10), (0, 0, 0.92), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#B88454", 0, 0.84, 1.08)
    v = add_cylinder(bm, 0.42, 0.24, 0.16, 8, (0, 0, 1.72))
    paint_and_tag_faces(bm, v, "#C94432", 0, 0.84, 1.10)
    v = add_uv_sphere(bm, 0.085, 6, 4, (0, 0, 1.85))
    paint_and_tag_faces(bm, v, "#E8A838", 0, 0.86, 1.14)

    # Miniature colorful tea capsules inside chamber
    capsules = [
        (-0.14, -0.10, 1.10, "#F4C453"),
        (0.14, -0.08, 1.11, "#5FA88F"),
        (0.0, 0.12, 1.12, "#E0644F"),
        (-0.12, 0.06, 1.28, "#F5EFE2"),
        (0.13, 0.04, 1.30, "#E8A838"),
        (0.01, -0.12, 1.32, "#7BBFA6"),
        (0.0, 0.0, 1.46, "#D94B38"),
    ]
    for cx, cy, cz, col in capsules:
        v = add_uv_sphere(bm, 0.115, 6, 4, (cx, cy, cz))
        paint_and_tag_faces(bm, v, col, 0, 0.84, 1.12)

    # Translucent warm satin glass capsule dome (2nd material slot)
    v = add_cylinder(bm, 0.36, 0.36, 0.68, 10, (0, 0, 1.31))
    paint_and_tag_faces(bm, v, "#FFF6E8", 1, 0.92, 1.05)

    mats = [
        make_pbr_material("satin_wood_gacha_body", roughness=0.62, metallic=0.12),
        make_pbr_material("ceramic_acrylic_dome", roughness=0.46, metallic=0.04, alpha=0.34),
    ]
    finalize_and_export("prop_gacha_machine", bm, mats, 1.92, os.path.join(out_dir, "prop_gacha_machine.glb"))


def build_recycle_basin(out_dir: str):
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.color.new("Col")

    # Coopered red-lacquered wooden tea-leaf tub wall (12-seg Lathe)
    profile = [
        (0.0, 0.0),
        (0.28, 0.0),
        (0.35, 0.56),
        (0.375, 0.62),
        (0.33, 0.65),
        (0.295, 0.58),
        (0.24, 0.14),
        (0.0, 0.14),
    ]
    v = add_lathe(bm, profile, 12)
    paint_and_tag_faces(bm, v, "#B83828", 0, 0.74, 1.08)

    # Upright side ear-tabs
    for side in (-1, 1):
        v = add_beveled_box(bm, (0.06, 0.14, 0.16), (side * 0.355, 0, 0.63), bevel_width=0.0)
        paint_and_tag_faces(bm, v, "#9F2F22", 0, 0.82, 1.06)

    # Interior dark tea-leaf cushion
    v = add_cylinder(bm, 0.24, 0.245, 0.03, 10, (0, 0, 0.16))
    paint_and_tag_faces(bm, v, "#563D2B", 0, 0.84, 0.98)

    # Two antique brass barrel hoops (2nd material slot)
    v = add_torus(bm, 0.305, 0.018, 12, 4, (0, 0, 0.18))
    paint_and_tag_faces(bm, v, "#D8A246", 1, 0.84, 1.12)
    v = add_torus(bm, 0.34, 0.018, 12, 4, (0, 0, 0.46))
    paint_and_tag_faces(bm, v, "#E4B254", 1, 0.86, 1.14)

    mats = [
        make_pbr_material("vermilion_wood_basin", roughness=0.62, metallic=0.04),
        make_pbr_material("antique_brass_hoops", roughness=0.36, metallic=0.72),
    ]
    finalize_and_export("prop_recycle_basin", bm, mats, 0.72, os.path.join(out_dir, "prop_recycle_basin.glb"))


def build_cash_register(out_dir: str):
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.color.new("Col")

    # Beveled mahogany cash drawer + main housing + cream price window
    v = add_beveled_box(bm, (0.56, 0.44, 0.14), (0, 0, 0.07), bevel_width=0.018, segments=1)
    paint_and_tag_faces(bm, v, "#6A4125", 0, 0.78, 1.04)

    v = add_beveled_box(bm, (0.50, 0.34, 0.24), (0, 0.04, 0.25), bevel_width=0.022, segments=1)
    paint_and_tag_faces(bm, v, "#8C5B36", 0, 0.82, 1.08)

    v = add_beveled_box(bm, (0.32, 0.09, 0.11), (0, 0.08, 0.42), bevel_width=0.012, segments=1)
    paint_and_tag_faces(bm, v, "#F5EBDC", 0, 0.90, 1.06)

    # Brass top crown, drawer pull knob, 6 tactile register keys, side crank (2nd material slot)
    v = add_beveled_box(bm, (0.35, 0.11, 0.025), (0, 0.08, 0.48), bevel_width=0.0)
    paint_and_tag_faces(bm, v, "#D9A445", 1, 0.85, 1.14)

    v = add_uv_sphere(bm, 0.028, 6, 4, (0, -0.235, 0.075))
    paint_and_tag_faces(bm, v, "#F0BE58", 1, 0.86, 1.14)

    for row in range(2):
        for col in (-1, 0, 1):
            v = add_cylinder(
                bm,
                0.032,
                0.028,
                0.035,
                6,
                (col * 0.11, -0.165 + row * 0.055, 0.19 + row * 0.065),
                (-0.45, 0, 0),
            )
            paint_and_tag_faces(bm, v, "#E8B652" if row == 0 else "#F4D896", 1, 0.86, 1.12)

    v = add_cylinder(bm, 0.015, 0.015, 0.11, 6, (0.295, 0.03, 0.24), (0, math.pi / 2.0, 0))
    paint_and_tag_faces(bm, v, "#D49E44", 1, 0.84, 1.12)

    mats = [
        make_pbr_material("mahogany_wood_register", roughness=0.72, metallic=0.04),
        make_pbr_material("antique_brass_keys", roughness=0.34, metallic=0.72),
    ]
    finalize_and_export("prop_cash_register", bm, mats, 0.48, os.path.join(out_dir, "prop_cash_register.glb"))


def main():
    out_dir = parse_out_dir()
    os.makedirs(out_dir, exist_ok=True)
    print(f"=== Blender {bpy.app.version_string} Tier 1 GLB Builder -> {out_dir} ===")
    build_tea_cauldron(out_dir)
    build_gacha_machine(out_dir)
    build_recycle_basin(out_dir)
    build_cash_register(out_dir)
    print("=== Done ===")


if __name__ == "__main__":
    main()
