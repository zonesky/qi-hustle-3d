"""
P2 Studio-Craft Native Blender 5.3 Smooth-Shaded & Textured `.glb` Prop Builder.

Upgrades the 5 structural & artisan diorama props from flat-shaded vertex colors to:
  - Smooth Shading (organic/curved surfaces) + sharp bevel splits (wood joinery)
  - Higher-segment curved silhouettes (no jagged polygon facets)
  - Embedded UV-mapped hand-painted & procedural PBR textures (JPEG, compact web size)
    reusing the project's authentic `tex_hinoki_carved_wood.webp` & `tex_shop_counter_wood.webp`
    on the foreground tea counter so 3D props blend seamlessly into the 2D art bible.

Props generated:
  1. prop_tea_cauldron.glb   (smooth hammered antique bronze + glowing ember grate)
  2. prop_recycle_basin.glb  (smooth vermilion cedar stave lacquer + brass hoops)
  3. prop_tea_counter.glb    (real carved hinoki/cedar wood textures + smooth bullnose + woven noren)
  4. prop_lantern_pair.glb   (smooth glowing bamboo-ribbed red rice paper lantern)
  5. prop_planter_bonsai.glb (smooth celadon glaze ceramic pot + soft sculpted bonsai canopy)
"""

import math
import os
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Matrix


def parse_args():
    argv = sys.argv
    extra = argv[argv.index("--") + 1 :] if "--" in argv else []
    out_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "models"))
    assets_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "assets", "papercraft", "diorama"))
    i = 0
    while i < len(extra):
        if extra[i] == "--out" and i + 1 < len(extra):
            out_dir = extra[i + 1]
            i += 2
        elif extra[i] == "--assets" and i + 1 < len(extra):
            assets_dir = extra[i + 1]
            i += 2
        else:
            i += 1
    return out_dir, assets_dir


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


import struct
import tempfile
import zlib


def write_png_rgb(path: str, rgba_u8: np.ndarray) -> None:
    """Write an (H, W, 4) uint8 sRGB array directly to a standard PNG file (bottom-to-top flipped for UV)."""
    rgb = np.ascontiguousarray(rgba_u8[::-1, :, :3], dtype=np.uint8)
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def make_numpy_image(name: str, rgba_u8: np.ndarray):
    """Write procedural sRGB PNG to temp disk and load via bpy.data.images.load() so glTF packs true colors."""
    tmp_path = os.path.join(tempfile.gettempdir(), f"qi_craft_{name}.png")
    write_png_rgb(tmp_path, rgba_u8)
    img = bpy.data.images.load(tmp_path)
    img.name = name
    img.colorspace_settings.name = "sRGB"
    img.pack()
    return img


def load_resized_image(name: str, filepath: str, max_size: int = 512):
    img = bpy.data.images.load(filepath)
    img.name = name
    if img.size[0] > max_size or img.size[1] > max_size:
        img.scale(max_size, max_size)
    img.colorspace_settings.name = "sRGB"
    img.pack()
    return img


def gen_bronze_patina_tex(name: str, size: int = 256):
    rng = np.random.default_rng(101)
    y = np.linspace(0.0, 1.0, size)[:, None]
    x = np.linspace(0.0, 1.0, size)[None, :]
    # Soft hammered metal dimples + warm bronze vertical patina
    wave = (
        0.5 * np.sin(x * math.tau * 7.0 + np.sin(y * math.tau * 4.0))
        + 0.5 * np.cos(y * math.tau * 9.0 + np.cos(x * math.tau * 5.0))
    )
    noise = rng.normal(0.0, 0.045, (size, size))
    shade = np.clip(0.84 + 0.18 * y + 0.06 * wave + noise, 0.65, 1.12)
    r = np.clip(148 * shade, 0, 255)
    g = np.clip(102 * shade, 0, 255)
    b = np.clip(66 * shade, 0, 255)
    # Subtle warm verdigris/gold flecks
    fleck = (rng.random((size, size)) > 0.96).astype(np.float32) * 18.0
    rgba = np.stack([np.clip(r + fleck, 0, 255), np.clip(g + fleck * 0.85, 0, 255), np.clip(b + fleck * 0.4, 0, 255), np.full((size, size), 255)], axis=-1).astype(np.uint8)
    return make_numpy_image(name, rgba)


def gen_vermilion_wood_tex(name: str, size: int = 256):
    rng = np.random.default_rng(202)
    y = np.linspace(0.0, 1.0, size)[:, None]
    x = np.linspace(0.0, 1.0, size)[None, :]
    # Vertical wooden barrel staves + fine lacquer wood grain
    staves = 0.92 + 0.08 * np.abs(np.sin(x * math.tau * 8.0))
    grain = 0.04 * np.sin(x * 160.0 + np.sin(y * 14.0) * 2.5) + rng.normal(0.0, 0.025, (size, size))
    ao = 0.80 + 0.24 * y
    shade = np.clip(staves * ao + grain, 0.60, 1.12)
    r = np.clip(192 * shade, 0, 255)
    g = np.clip(64 * shade, 0, 255)
    b = np.clip(48 * shade, 0, 255)
    rgba = np.stack([r, g, b, np.full((size, size), 255)], axis=-1).astype(np.uint8)
    return make_numpy_image(name, rgba)


def gen_lantern_paper_tex(name: str, size: int = 256):
    rng = np.random.default_rng(303)
    y = np.linspace(0.0, 1.0, size)[:, None]
    x = np.linspace(0.0, 1.0, size)[None, :]
    # Warm glowing center belly + horizontal fine bamboo ribs + rice-paper fibers
    glow = 1.0 - 0.55 * np.abs(y - 0.5) * 2.0
    ribs = 1.0 - 0.14 * (np.abs(np.sin(y * math.tau * 6.0)) < 0.16).astype(np.float32)
    fiber = rng.normal(0.0, 0.025, (size, size)) + 0.02 * np.sin(x * 90.0 + y * 40.0)
    r = np.clip((224 + 30 * glow) * ribs + fiber * 255, 110, 255)
    g = np.clip((74 + 92 * glow) * ribs + fiber * 180, 42, 235)
    b = np.clip((38 + 46 * glow) * ribs + fiber * 110, 24, 150)
    rgba = np.stack([r, g, b, np.full((size, size), 255)], axis=-1).astype(np.uint8)
    return make_numpy_image(name, rgba)


def gen_celadon_pot_tex(name: str, size: int = 256):
    rng = np.random.default_rng(404)
    y = np.linspace(0.0, 1.0, size)[:, None]
    # Hand-thrown stoneware celadon glaze gradient with warm terracotta lip at top
    speckle = rng.normal(0.0, 0.028, (size, size))
    lip_mask = np.clip((y - 0.82) / 0.10, 0.0, 1.0)
    ao = 0.80 + 0.26 * y + speckle
    cel_r = 128 * ao
    cel_g = 166 * ao
    cel_b = 148 * ao
    lip_r = 186 * (0.9 + 0.1 * y + speckle)
    lip_g = 136 * (0.9 + 0.1 * y + speckle)
    lip_b = 98 * (0.9 + 0.1 * y + speckle)
    r = np.clip(cel_r * (1 - lip_mask) + lip_r * lip_mask, 0, 255)
    g = np.clip(cel_g * (1 - lip_mask) + lip_g * lip_mask, 0, 255)
    b = np.clip(cel_b * (1 - lip_mask) + lip_b * lip_mask, 0, 255)
    rgba = np.stack([r, g, b, np.full((size, size), 255)], axis=-1).astype(np.uint8)
    return make_numpy_image(name, rgba)


def gen_bonsai_foliage_tex(name: str, size: int = 256):
    rng = np.random.default_rng(505)
    y = np.linspace(0.0, 1.0, size)[:, None]
    x = np.linspace(0.0, 1.0, size)[None, :]
    # Painterly matte tea-leaf dappled canopy with soft top highlight & deep moss shadow
    dapple = (
        0.5 * np.sin(x * math.tau * 11.0 + np.cos(y * math.tau * 9.0) * 1.4)
        + 0.5 * np.cos(y * math.tau * 13.0 + np.sin(x * math.tau * 7.0) * 1.3)
    )
    noise = rng.normal(0.0, 0.05, (size, size))
    shade = np.clip(0.76 + 0.30 * y + 0.12 * dapple + noise, 0.52, 1.18)
    r = np.clip(90 * shade, 0, 255)
    g = np.clip(144 * shade, 0, 255)
    b = np.clip(78 * shade, 0, 255)
    rgba = np.stack([r, g, b, np.full((size, size), 255)], axis=-1).astype(np.uint8)
    return make_numpy_image(name, rgba)


def gen_noren_fabric_tex(name: str, size: int = 256):
    rng = np.random.default_rng(606)
    y = np.linspace(0.0, 1.0, size)[:, None]
    x = np.linspace(0.0, 1.0, size)[None, :]
    # Woven Taiwanese cotton linen noren cloth + cream woven hem strip near bottom
    weave = 0.025 * np.sin(x * 180.0) + 0.025 * np.sin(y * 180.0) + rng.normal(0.0, 0.018, (size, size))
    hem = (y < 0.16).astype(np.float32)
    ao = 0.88 + 0.16 * y + weave
    red_r, red_g, red_b = 206 * ao, 74 * ao, 54 * ao
    cr_r, cr_g, cr_b = 244 * ao, 228 * ao, 198 * ao
    r = np.clip(red_r * (1 - hem) + cr_r * hem, 0, 255)
    g = np.clip(red_g * (1 - hem) + cr_g * hem, 0, 255)
    b = np.clip(red_b * (1 - hem) + cr_b * hem, 0, 255)
    rgba = np.stack([r, g, b, np.full((size, size), 255)], axis=-1).astype(np.uint8)
    return make_numpy_image(name, rgba)


def make_textured_material(
    name: str,
    image,
    roughness: float,
    metallic: float = 0.0,
    tint=(1.0, 1.0, 1.0, 1.0),
    emissive=None,
    emissive_strength: float = 0.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic

    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        if tint != (1.0, 1.0, 1.0, 1.0):
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs["B"].default_value = tint
            nt.links.new(tex.outputs["Color"], mix.inputs["A"])
            nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = tint

    if emissive is not None and emissive_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emissive, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emissive_strength

    return mat


def add_beveled_box(bm, size, center, rot_euler=(0, 0, 0), bevel_width=0.0, segments=2):
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    bmesh.ops.transform(bm, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=verts)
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


def add_cylinder(bm, r1, r2, depth, segments, center, rot_euler=(0, 0, 0)):
    ret = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r1, radius2=r2, depth=depth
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


def add_uvsphere(bm, radius, u_seg, v_seg, center, scale=(1.0, 1.0, 1.0), rot_z=0.0):
    ret = bmesh.ops.create_uvsphere(bm, u_segments=u_seg, v_segments=v_seg, radius=radius)
    verts = ret["verts"]
    m = (
        Matrix.Translation(center)
        @ Matrix.Rotation(rot_z, 4, "Z")
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    return verts


def add_lathe(bm, profile_rz, segments):
    rings = []
    created = []
    for r, z in profile_rz:
        if r <= 1e-5:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
            created.append(v)
        else:
            ring = []
            for s in range(segments):
                a = (s / segments) * math.tau
                v = bm.verts.new((math.cos(a) * r, math.sin(a) * r, z))
                ring.append(v)
                created.append(v)
            rings.append(ring)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        if len(r0) == 1 and len(r1) > 1:
            c = r0[0]
            for s in range(segments):
                try:
                    bm.faces.new((c, r1[(s + 1) % segments], r1[s]))
                except ValueError:
                    pass
        elif len(r0) > 1 and len(r1) == 1:
            c = r1[0]
            for s in range(segments):
                try:
                    bm.faces.new((r0[s], r0[(s + 1) % segments], c))
                except ValueError:
                    pass
        elif len(r0) > 1 and len(r1) > 1:
            for s in range(segments):
                sn = (s + 1) % segments
                try:
                    bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                except ValueError:
                    pass
    return created


def add_torus(bm, major_r, minor_r, major_seg, minor_seg, center, rot_euler=(0, 0, 0)):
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


def tag_faces_uv(bm, verts, mat_index: int, uv_mode: str = "box", uv_scale: float = 1.0, smooth: bool = True):
    vset = set(verts)
    uv_layer = bm.loops.layers.uv.verify()
    zs = [v.co.z for v in vset]
    zmin = min(zs) if zs else 0.0
    zspan = max(1e-4, (max(zs) - zmin) if zs else 1.0)

    for f in bm.faces:
        if all(v in vset for v in f.verts):
            f.material_index = mat_index
            f.smooth = smooth
            n = f.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for loop in f.loops:
                co = loop.vert.co
                if uv_mode == "cyl":
                    u = (math.atan2(co.y, co.x) / math.tau + 0.5) * uv_scale
                    v = (co.z - zmin) / zspan
                elif uv_mode == "front":
                    u = co.x * uv_scale + 0.5
                    v = (co.z - zmin) / zspan
                else:
                    if az >= ax and az >= ay:
                        u, v = co.x * uv_scale, co.y * uv_scale
                    elif ay >= ax:
                        u, v = co.x * uv_scale, (co.z - zmin) * uv_scale
                    else:
                        u, v = co.y * uv_scale, (co.z - zmin) * uv_scale
                loop[uv_layer].uv = (u, v)


def finalize_and_export(name: str, bm, materials: list, target_height: float, out_path: str, edge_split_deg: float = 48.0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5
    zmin = min(zs)
    height = max(1e-4, max(zs) - zmin)
    scale = target_height / height
    bmesh.ops.transform(bm, matrix=Matrix.Diagonal((scale, scale, scale, 1.0)) @ Matrix.Translation((-cx, -cy, -zmin)), verts=bm.verts)

    mesh = bpy.data.meshes.new(f"{name}_mesh")
    bm.to_mesh(mesh)
    bm.free()

    for mat in materials:
        mesh.materials.append(mat)

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)

    # EdgeSplit preserves crisp wood corners while keeping curved surfaces silky smooth!
    if edge_split_deg > 0:
        es = obj.modifiers.new(name="EdgeSplit", type="EDGE_SPLIT")
        es.use_edge_angle = True
        es.split_angle = math.radians(edge_split_deg)
        bpy.ops.object.modifier_apply(modifier=es.name)

    obj.data.calc_loop_triangles()
    tri_count = len(obj.data.loop_triangles)

    rna_props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    desired = {
        "filepath": out_path,
        "export_format": "GLB",
        "use_selection": True,
        "export_yup": True,
        "export_apply": True,
        "export_materials": "EXPORT",
        "export_normals": True,
        "export_texcoords": True,
        "export_image_format": "JPEG",
        "export_image_quality": 86,
        "export_draco_mesh_compression_enable": False,
    }
    kwargs = {k: v for k, v in desired.items() if k in rna_props}
    bpy.ops.export_scene.gltf(**kwargs)
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"  [CRAFT GLB] {name}.glb -> {tri_count} tris | {len(materials)} mats | {size_kb:.1f} KB")


def build_tea_cauldron(out_dir: str):
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")

    # Plump smooth antique bronze cauldron belly (16-seg Lathe)
    profile = [
        (0.0, 0.085),
        (0.115, 0.095),
        (0.190, 0.155),
        (0.215, 0.235),
        (0.195, 0.315),
        (0.155, 0.360),
        (0.180, 0.395),
        (0.175, 0.430),
        (0.140, 0.430),
        (0.132, 0.370),
        (0.0, 0.365),
    ]
    v = add_lathe(bm, profile, 16)
    tag_faces_uv(bm, v, 0, "cyl", 1.0, smooth=True)

    # Rounded tripod legs
    for i in range(3):
        a = (i * math.tau) / 3.0 + math.pi / 6.0
        v = add_cylinder(bm, 0.036, 0.025, 0.125, 8, (math.cos(a) * 0.135, math.sin(a) * 0.135, 0.0625), (0.0, 0.12, a))
        tag_faces_uv(bm, v, 0, "cyl", 1.0, smooth=True)

    # Chunky twin ear handles
    for sx in (-1.0, 1.0):
        v = add_torus(bm, 0.048, 0.015, 10, 6, (sx * 0.215, 0.0, 0.295), (math.pi / 2.0, 0.0, 0.0))
        tag_faces_uv(bm, v, 0, "box", 2.0, smooth=True)

    # Glowing amber charcoal grate inside top opening (Material 1)
    v = add_cylinder(bm, 0.132, 0.132, 0.022, 12, (0.0, 0.0, 0.375))
    tag_faces_uv(bm, v, 1, "box", 1.0, smooth=True)

    # Brass rim hoop
    v = add_torus(bm, 0.205, 0.012, 16, 6, (0.0, 0.0, 0.245))
    tag_faces_uv(bm, v, 1, "cyl", 1.0, smooth=True)

    bronze_img = gen_bronze_patina_tex("bronze_patina")
    mats = [
        make_textured_material("antique_bronze_cauldron", bronze_img, roughness=0.46, metallic=0.62),
        make_textured_material(
            "brass_ember_glow",
            None,
            roughness=0.38,
            metallic=0.50,
            tint=(0.95, 0.56, 0.22, 1.0),
            emissive=(1.0, 0.48, 0.14),
            emissive_strength=0.85,
        ),
    ]
    finalize_and_export("prop_tea_cauldron", bm, mats, 0.44, os.path.join(out_dir, "prop_tea_cauldron.glb"), 52.0)


def build_recycle_basin(out_dir: str):
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")

    # Plump smooth Taiwanese red-lacquered wooden tea-leaf tub (16-seg Lathe)
    profile = [
        (0.0, 0.0),
        (0.27, 0.0),
        (0.305, 0.20),
        (0.34, 0.48),
        (0.365, 0.65),
        (0.355, 0.72),
        (0.31, 0.72),
        (0.285, 0.24),
        (0.0, 0.22),
    ]
    v = add_lathe(bm, profile, 16)
    tag_faces_uv(bm, v, 0, "cyl", 1.0, smooth=True)

    # Smooth antique brass barrel hoops (Material 1)
    for rz, rad in [(0.19, 0.308), (0.48, 0.344)]:
        v = add_torus(bm, rad, 0.016, 16, 6, (0.0, 0.0, rz))
        tag_faces_uv(bm, v, 1, "cyl", 1.0, smooth=True)

    wood_img = gen_vermilion_wood_tex("vermilion_stave_wood")
    mats = [
        make_textured_material("vermilion_wood_basin", wood_img, roughness=0.58, metallic=0.04),
        make_textured_material("antique_brass_hoops", None, roughness=0.36, metallic=0.72, tint=(0.88, 0.68, 0.32, 1.0)),
    ]
    finalize_and_export("prop_recycle_basin", bm, mats, 0.72, os.path.join(out_dir, "prop_recycle_basin.glb"), 52.0)


def build_tea_counter(out_dir: str, assets_dir: str):
    """Uses the project's authentic hand-painted hinoki/cedar wood textures + smooth bullnose + woven noren."""
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")

    # 1. Grounded walnut toe-kick plinth + cedar cabinet core (Material 0: real hinoki wood texture)
    v = add_beveled_box(bm, (6.64, 0.78, 0.075), (0.0, 0.02, 0.0375), bevel_width=0.0)
    tag_faces_uv(bm, v, 0, "box", 0.55, smooth=False)

    v = add_beveled_box(bm, (6.56, 0.76, 0.65), (0.0, 0.02, 0.395), bevel_width=0.0)
    tag_faces_uv(bm, v, 0, "box", 0.52, smooth=False)

    # Rounded handcrafted pilasters & recessed wainscot panels
    for px in (-3.18, -1.60, 0.0, 1.60, 3.18):
        v = add_beveled_box(bm, (0.13, 0.055, 0.64), (px, -0.37, 0.395), bevel_width=0.012, segments=2)
        tag_faces_uv(bm, v, 0, "box", 0.65, smooth=True)

    for bx in (-2.39, -0.80, 0.80, 2.39):
        v = add_beveled_box(bm, (1.36, 0.036, 0.44), (bx, -0.365, 0.37), bevel_width=0.010, segments=2)
        tag_faces_uv(bm, v, 0, "box", 0.55, smooth=True)

    # Thick hinoki tabletop slab (top strictly flush at z = 0.840!)
    v = add_beveled_box(bm, (6.84, 0.78, 0.10), (0.0, 0.01, 0.79), bevel_width=0.0)
    tag_faces_uv(bm, v, 0, "box", 0.58, smooth=False)

    # Silky smooth rounded front bullnose roll (16-seg smooth cylinder, top tangent at z = 0.840)
    v = add_cylinder(bm, 0.05, 0.05, 6.84, 16, (0.0, -0.38, 0.79), (0.0, math.pi / 2.0, 0.0))
    tag_faces_uv(bm, v, 0, "box", 0.58, smooth=True)

    # 2. Material 1: Soft beveled woven vermilion Taiwanese noren half-curtain flaps (with cream woven hem)
    for idx, nx in enumerate((-2.52, -1.26, 0.0, 1.26, 2.52)):
        tilt = -0.06 if idx % 2 == 0 else -0.09
        v = add_beveled_box(bm, (1.14, 0.026, 0.22), (nx, -0.415, 0.60), rot_euler=(tilt, 0.0, 0.0), bevel_width=0.008, segments=1)
        tag_faces_uv(bm, v, 1, "front", 0.85, smooth=True)

    hinoki_path = os.path.join(assets_dir, "tex_hinoki_carved_wood.webp")
    hinoki_img = load_resized_image("hinoki_carved_wood", hinoki_path, 512) if os.path.exists(hinoki_path) else None
    noren_img = gen_noren_fabric_tex("vermilion_noren_cloth", 256)

    mats = [
        make_textured_material("hinoki_counter_top_wood", hinoki_img, roughness=0.66, metallic=0.02, tint=(1.0, 0.96, 0.90, 1.0)),
        make_textured_material("vermilion_noren_fabric", noren_img, roughness=0.84, metallic=0.01),
    ]
    finalize_and_export("prop_tea_counter", bm, mats, 0.84, os.path.join(out_dir, "prop_tea_counter.glb"), 46.0)


def build_lantern_pair(out_dir: str):
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")

    # Plump silky smooth oval red paper lantern (16-seg Lathe)
    profile = [
        (0.0, 0.16),
        (0.108, 0.168),
        (0.168, 0.235),
        (0.198, 0.325),
        (0.198, 0.405),
        (0.168, 0.495),
        (0.108, 0.556),
        (0.0, 0.562),
    ]
    v = add_lathe(bm, profile, 16)
    tag_faces_uv(bm, v, 0, "cyl", 1.0, smooth=True)

    # Smooth tassel tuft
    v = add_cylinder(bm, 0.042, 0.014, 0.115, 10, (0.0, 0.0, 0.0575))
    tag_faces_uv(bm, v, 0, "cyl", 1.0, smooth=True)

    # Brass / dark walnut caps & hanging stem (Material 1)
    v = add_cylinder(bm, 0.118, 0.108, 0.048, 14, (0.0, 0.0, 0.582))
    tag_faces_uv(bm, v, 1, "cyl", 1.0, smooth=True)
    v = add_cylinder(bm, 0.108, 0.118, 0.045, 14, (0.0, 0.0, 0.140))
    tag_faces_uv(bm, v, 1, "cyl", 1.0, smooth=True)
    v = add_cylinder(bm, 0.016, 0.016, 0.075, 8, (0.0, 0.0, 0.642))
    tag_faces_uv(bm, v, 1, "cyl", 1.0, smooth=True)

    paper_img = gen_lantern_paper_tex("red_lantern_paper", 256)
    mats = [
        make_textured_material(
            "red_lantern_paper",
            paper_img,
            roughness=0.78,
            metallic=0.0,
            emissive=(0.95, 0.36, 0.11),
            emissive_strength=0.58,
        ),
        make_textured_material("antique_brass_lantern_cap", None, roughness=0.40, metallic=0.65, tint=(0.68, 0.48, 0.25, 1.0)),
    ]
    finalize_and_export("prop_lantern_pair", bm, mats, 0.68, os.path.join(out_dir, "prop_lantern_pair.glb"), 52.0)


def build_planter_bonsai(out_dir: str):
    """Smooth celadon glaze ceramic pot + soft sculpted Q-style pillowy tea-bonsai canopy."""
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")

    # 1. Silky smooth curved celadon ceramic planter pot (16-seg Lathe)
    pot_profile = [
        (0.0, 0.0),
        (0.22, 0.0),
        (0.295, 0.15),
        (0.325, 0.31),
        (0.355, 0.365),
        (0.350, 0.42),
        (0.285, 0.42),
        (0.270, 0.36),
        (0.0, 0.36),
    ]
    v = add_lathe(bm, pot_profile, 12)
    tag_faces_uv(bm, v, 0, "cyl", 1.0, smooth=True)

    # 2. Smooth gnarled trunk + 3 plump smooth tea-bonsai canopy clouds (UV spheres, smooth shaded!)
    v = add_cylinder(bm, 0.056, 0.036, 0.34, 6, (-0.015, 0.0, 0.53), (0.08, -0.16, 0.0))
    tag_faces_uv(bm, v, 1, "cyl", 1.0, smooth=True)

    clouds = [
        ((-0.04, 0.0, 0.87), 0.255, (1.18, 1.10, 0.74), 0.3),
        ((0.18, 0.05, 0.72), 0.200, (1.16, 1.06, 0.70), 1.4),
        ((-0.20, -0.06, 0.68), 0.190, (1.14, 1.04, 0.72), 2.5),
    ]
    for pos, rad, scl, rz in clouds:
        v = add_uvsphere(bm, rad, u_seg=8, v_seg=5, center=pos, scale=scl, rot_z=rz)
        tag_faces_uv(bm, v, 1, "box", 1.4, smooth=True)

    celadon_img = gen_celadon_pot_tex("celadon_glaze_pot", 256)
    foliage_img = gen_bonsai_foliage_tex("tea_bonsai_foliage", 256)
    mats = [
        make_textured_material("celadon_ceramic_pot", celadon_img, roughness=0.44, metallic=0.04),
        make_textured_material("tea_bush_foliage_wood", foliage_img, roughness=0.84, metallic=0.0),
    ]
    finalize_and_export("prop_planter_bonsai", bm, mats, 1.05, os.path.join(out_dir, "prop_planter_bonsai.glb"), 55.0)


def main():
    out_dir, assets_dir = parse_args()
    os.makedirs(out_dir, exist_ok=True)
    print(f"=== Blender {bpy.app.version_string} Studio-Craft GLB Builder -> {out_dir} ===")
    build_tea_cauldron(out_dir)
    build_recycle_basin(out_dir)
    build_tea_counter(out_dir, assets_dir)
    build_lantern_pair(out_dir)
    build_planter_bonsai(out_dir)
    print("=== Done ===")


if __name__ == "__main__":
    main()
