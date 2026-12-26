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
    alpha: float = 1.0,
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

    if alpha < 0.999:
        if "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"

    return mat


def gen_clay_atlas_tex(name: str, swatches_rgb: list[tuple[int, int, int]], seed: int = 707):
    """
    Generate a 512x256 (4 cols x 2 rows, each 128x128) matte miniature clay swatch atlas.
    Each tile carries soft hand-painted clay micro-grain and subtle vertical shading
    so smooth-shaded figurine parts have rich organic finish with zero mipmap bleed.
    """
    rng = np.random.default_rng(seed)
    tile = 128
    cols, rows = 4, 2
    img = np.zeros((rows * tile, cols * tile, 4), dtype=np.uint8)
    img[:, :, 3] = 255
    y = np.linspace(0.0, 1.0, tile)[:, None]
    x = np.linspace(0.0, 1.0, tile)[None, :]
    for idx, (cr, cg, cb) in enumerate(swatches_rgb[:8]):
        r_idx = idx // cols
        c_idx = idx % cols
        grain = (
            rng.normal(0.0, 0.018, (tile, tile))
            + 0.012 * np.sin(x * math.tau * 6.0 + np.cos(y * math.tau * 5.0))
        )
        # Gentle vertical gradient (bottom slightly deeper warm shadow, top softly lit)
        shade = np.clip(0.88 + 0.16 * y + grain, 0.72, 1.10)
        y0, y1 = r_idx * tile, (r_idx + 1) * tile
        x0, x1 = c_idx * tile, (c_idx + 1) * tile
        img[y0:y1, x0:x1, 0] = np.clip(cr * shade, 0, 255).astype(np.uint8)
        img[y0:y1, x0:x1, 1] = np.clip(cg * shade, 0, 255).astype(np.uint8)
        img[y0:y1, x0:x1, 2] = np.clip(cb * shade, 0, 255).astype(np.uint8)
    return make_numpy_image(name, img)


def gen_cork_tex(name: str, size: int = 256):
    """Warm speckled Taiwanese corkboard texture matching prop_race_board.webp."""
    rng = np.random.default_rng(808)
    y = np.linspace(0.0, 1.0, size)[:, None]
    x = np.linspace(0.0, 1.0, size)[None, :]
    coarse = (
        0.5 * np.sin(x * math.tau * 15.0 + np.sin(y * math.tau * 13.0) * 1.6)
        + 0.5 * np.cos(y * math.tau * 17.0 + np.cos(x * math.tau * 11.0) * 1.4)
    )
    speck = rng.normal(0.0, 0.085, (size, size))
    pores = (rng.random((size, size)) > 0.90).astype(np.float32) * -0.18
    # Soft recessed inner-frame shadow vignette around cork border
    edge_x = np.minimum(x, 1.0 - x)
    edge_y = np.minimum(y, 1.0 - y)
    vign = 0.84 + 0.16 * np.clip(np.minimum(edge_x, edge_y) / 0.14, 0.0, 1.0)
    shade = np.clip((0.96 + 0.08 * coarse + speck + pores) * vign, 0.58, 1.15)
    r = np.clip(206 * shade, 0, 255)
    g = np.clip(144 * shade, 0, 255)
    b = np.clip(84 * shade, 0, 255)
    rgba = np.stack([r, g, b, np.full((size, size), 255)], axis=-1).astype(np.uint8)
    return make_numpy_image(name, rgba)


def tag_faces_swatch(bm, verts, mat_index: int, swatch_idx: int, smooth: bool = True):
    """Map faces safely into tile swatch_idx (0..7) of a 4x2 clay atlas with vertical Z shading."""
    vset = set(verts)
    uv_layer = bm.loops.layers.uv.verify()
    zs = [v.co.z for v in vset]
    zmin = min(zs) if zs else 0.0
    zspan = max(1e-4, (max(zs) - zmin) if zs else 1.0)

    col = swatch_idx % 4
    row = swatch_idx // 4
    # Safe inner margin [0.14..0.86] prevents bilinear/mipmap bleed between neighboring tiles
    u0 = (col + 0.14) / 4.0
    u1 = (col + 0.86) / 4.0
    v0 = (row + 0.14) / 2.0
    v1 = (row + 0.86) / 2.0

    for f in bm.faces:
        if all(v in vset for v in f.verts):
            f.material_index = mat_index
            f.smooth = smooth
            for loop in f.loops:
                co = loop.vert.co
                tz = max(0.0, min(1.0, (co.z - zmin) / zspan))
                tu = 0.5 + 0.35 * math.sin(co.x * 3.1 + co.y * 2.3)
                loop[uv_layer].uv = (u0 + (u1 - u0) * tu, v0 + (v1 - v0) * tz)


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

    # 1. Silky smooth curved celadon ceramic planter pot (10-seg Lathe, ~120 tris)
    pot_profile = [
        (0.0, 0.0),
        (0.22, 0.0),
        (0.30, 0.17),
        (0.33, 0.32),
        (0.355, 0.38),
        (0.345, 0.42),
        (0.280, 0.42),
        (0.0, 0.36),
    ]
    v = add_lathe(bm, pot_profile, 10)
    tag_faces_uv(bm, v, 0, "cyl", 1.0, smooth=True)

    # 2. Smooth gnarled trunk + 3 plump smooth tea-bonsai canopy clouds (lean UV spheres, smooth shaded!)
    v = add_cylinder(bm, 0.056, 0.036, 0.34, 6, (-0.015, 0.0, 0.53), (0.08, -0.16, 0.0))
    tag_faces_uv(bm, v, 1, "cyl", 1.0, smooth=True)

    clouds = [
        ((-0.04, 0.0, 0.87), 0.255, (1.18, 1.10, 0.74), 0.3),
        ((0.18, 0.05, 0.72), 0.200, (1.16, 1.06, 0.70), 1.4),
        ((-0.20, -0.06, 0.68), 0.190, (1.14, 1.04, 0.72), 2.5),
    ]
    for pos, rad, scl, rz in clouds:
        v = add_uvsphere(bm, rad, u_seg=6, v_seg=4, center=pos, scale=scl, rot_z=rz)
        tag_faces_uv(bm, v, 1, "box", 1.4, smooth=True)

    celadon_img = gen_celadon_pot_tex("celadon_glaze_pot", 256)
    foliage_img = gen_bonsai_foliage_tex("tea_bonsai_foliage", 256)
    mats = [
        make_textured_material("celadon_ceramic_pot", celadon_img, roughness=0.44, metallic=0.04),
        make_textured_material("tea_bush_foliage_wood", foliage_img, roughness=0.84, metallic=0.0),
    ]
    finalize_and_export("prop_planter_bonsai", bm, mats, 1.05, os.path.join(out_dir, "prop_planter_bonsai.glb"), 55.0)


def build_gacha_machine(out_dir: str):
    """
    Sculpted Pixar/Animal-Crossing Q-style miniature Gacha Machine matching prop_gacha_machine.webp:
    - Chunky rounded cocoa base + smooth vermilion red drum + golden turn-knob
    - Smooth cream-ivory rounded upper housing + translucent curved glass dome + plump pastel capsules inside
    - Red crown dome + golden finial sphere on top
    """
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")

    # Swatches (4x2): 0=cocoa, 1=vermilion, 2=cream, 3=gold, 4=mint, 5=pink, 6=lemon, 7=peach
    swatches = [
        (114, 74, 46),
        (222, 78, 56),
        (250, 239, 214),
        (238, 184, 74),
        (132, 218, 196),
        (244, 152, 174),
        (246, 216, 108),
        (244, 174, 122),
    ]

    # 1. Chunky bulbous cocoa-brown pedestal foot (14-seg smooth Lathe)
    base_profile = [
        (0.0, 0.0),
        (0.45, 0.0),
        (0.52, 0.035),
        (0.51, 0.085),
        (0.44, 0.125),
        (0.41, 0.140),
        (0.0, 0.140),
    ]
    v = add_lathe(bm, base_profile, 14)
    tag_faces_swatch(bm, v, 0, 0, smooth=True)

    # 2. Plump vermilion-red lower cylindrical drum (14-seg smooth Lathe)
    drum_profile = [
        (0.0, 0.135),
        (0.415, 0.135),
        (0.425, 0.165),
        (0.425, 0.680),
        (0.415, 0.715),
        (0.0, 0.715),
    ]
    v = add_lathe(bm, drum_profile, 14)
    tag_faces_swatch(bm, v, 0, 1, smooth=True)

    # 3. Rounded cocoa waist collar ring separating lower red drum & upper cream chamber
    v = add_torus(bm, 0.415, 0.030, 14, 6, (0.0, 0.0, 0.725))
    tag_faces_swatch(bm, v, 0, 0, smooth=True)

    # 4. Chunky golden front knob plate + round brass knob (-Y faces camera!)
    v = add_beveled_box(bm, (0.24, 0.09, 0.28), (0.0, -0.415, 0.44), bevel_width=0.025, segments=1)
    tag_faces_swatch(bm, v, 0, 3, smooth=True)
    v = add_uvsphere(bm, 0.088, 8, 5, (0.0, -0.475, 0.455))
    tag_faces_swatch(bm, v, 0, 3, smooth=True)

    # 5. Upper cream-ivory rounded capsule chamber back wall + crown shoulder
    v = add_cylinder(bm, 0.405, 0.405, 0.06, 14, (0.0, 0.0, 0.755))
    tag_faces_swatch(bm, v, 0, 2, smooth=True)
    v = add_cylinder(bm, 0.405, 0.375, 0.11, 14, (0.0, 0.0, 1.445))
    tag_faces_swatch(bm, v, 0, 2, smooth=True)
    v = add_beveled_box(bm, (0.76, 0.38, 0.68), (0.0, 0.18, 1.09), bevel_width=0.06, segments=1)
    tag_faces_swatch(bm, v, 0, 2, smooth=True)

    # Rounded cocoa window bezel rim framing the front glass opening
    v = add_beveled_box(bm, (0.64, 0.05, 0.055), (0.0, -0.37, 1.41), bevel_width=0.0)
    tag_faces_swatch(bm, v, 0, 0, smooth=False)
    v = add_beveled_box(bm, (0.64, 0.05, 0.055), (0.0, -0.37, 0.78), bevel_width=0.0)
    tag_faces_swatch(bm, v, 0, 0, smooth=False)
    for sx in (-0.30, 0.30):
        v = add_beveled_box(bm, (0.055, 0.05, 0.66), (sx, -0.37, 1.095), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, 0, smooth=False)

    # 6. Plump pastel matte pearl-tea capsules clustered visibly inside the front chamber!
    capsules = [
        ((-0.14, -0.14, 0.92), 0.135, 5),  # pastel pink
        ((0.12, -0.16, 0.93), 0.140, 4),   # pastel mint
        ((-0.02, -0.20, 0.90), 0.130, 6),  # pastel lemon
        ((-0.16, -0.06, 1.13), 0.135, 6),  # lemon upper-left
        ((0.06, -0.12, 1.15), 0.145, 4),   # mint hero center
        ((0.18, -0.04, 1.08), 0.125, 7),   # peach right
    ]
    for pos, rad, sw in capsules:
        v = add_uvsphere(bm, rad, 8, 5, pos)
        tag_faces_swatch(bm, v, 0, sw, smooth=True)

    # 7. Red rounded dome cap + chunky golden finial sphere on top (14-seg smooth Lathe)
    cap_profile = [
        (0.0, 1.49),
        (0.30, 1.49),
        (0.28, 1.56),
        (0.21, 1.63),
        (0.10, 1.675),
        (0.0, 1.685),
    ]
    v = add_lathe(bm, cap_profile, 14)
    tag_faces_swatch(bm, v, 0, 1, smooth=True)
    v = add_uvsphere(bm, 0.115, 10, 6, (0.0, 0.0, 1.795))
    tag_faces_swatch(bm, v, 0, 3, smooth=True)

    # 8. Material 1: Smooth translucent curved glass dome window over the front chamber
    v = add_cylinder(bm, 0.385, 0.385, 0.65, 14, (0.0, -0.01, 1.095))
    tag_faces_uv(bm, v, 1, "cyl", 1.0, smooth=True)

    atlas_img = gen_clay_atlas_tex("gacha_clay_atlas", swatches, seed=901)
    mats = [
        make_textured_material("gacha_clay_body", atlas_img, roughness=0.58, metallic=0.04),
        make_textured_material(
            "gacha_glass_dome",
            None,
            roughness=0.18,
            metallic=0.02,
            tint=(1.0, 0.96, 0.88, 1.0),
            alpha=0.24,
        ),
    ]
    finalize_and_export("prop_gacha_machine", bm, mats, 1.92, os.path.join(out_dir, "prop_gacha_machine.glb"), 56.0)


def build_notice_board(out_dir: str):
    """
    Sculpted Q-style Taiwanese Notice Board matching prop_race_board.webp:
    - Chunky rounded cocoa wooden posts with adorable bulbous ball feet
    - Thick soft-beveled wood frame enclosing a genuine speckled warm cork panel
    - 7 scalloped rounded terracotta clay roof tiles + ridge beam
    - 2 plump cream washi flyers with subtle tilt + 2 bright cherry-red round pushpins
    """
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")

    # Swatches (4x2): 0=cocoa_wood, 1=terracotta_tile, 2=washi_cream, 3=cherry_pin, 4=brass_pin_stem, 5=dark_cocoa, 6=warm_cream2, 7=tile_ridge
    swatches = [
        (124, 80, 50),
        (220, 102, 62),
        (252, 240, 206),
        (224, 62, 48),
        (236, 186, 78),
        (102, 65, 40),
        (246, 231, 192),
        (232, 114, 70),
    ]

    # 1. Bulbous ball feet + chunky cylindrical wooden legs
    for sx in (-0.48, 0.48):
        v = add_uvsphere(bm, 0.135, 10, 6, (sx, 0.0, 0.135))
        tag_faces_swatch(bm, v, 0, 0, smooth=True)
        v = add_cylinder(bm, 0.095, 0.095, 0.48, 12, (sx, 0.0, 0.39))
        tag_faces_swatch(bm, v, 0, 0, smooth=True)

    # 2. Thick soft-beveled dark cocoa frame rails around the corkboard
    # Bottom & top beams
    v = add_beveled_box(bm, (1.32, 0.20, 0.145), (0.0, 0.0, 0.62), bevel_width=0.025, segments=2)
    tag_faces_swatch(bm, v, 0, 0, smooth=True)
    v = add_beveled_box(bm, (1.32, 0.20, 0.145), (0.0, 0.0, 1.66), bevel_width=0.025, segments=2)
    tag_faces_swatch(bm, v, 0, 0, smooth=True)
    # Left & right side frame stiles
    for sx in (-0.58, 0.58):
        v = add_beveled_box(bm, (0.15, 0.20, 1.12), (sx, 0.0, 1.14), bevel_width=0.025, segments=2)
        tag_faces_swatch(bm, v, 0, 0, smooth=True)
    # Solid dark cocoa back plate
    v = add_beveled_box(bm, (1.10, 0.06, 0.98), (0.0, 0.045, 1.14), bevel_width=0.0)
    tag_faces_swatch(bm, v, 0, 5, smooth=False)

    # 3. Scalloped terracotta clay roof tiles (7 plump rounded barrel tiles sloping forward at -Y!)
    tile_xs = [-0.63, -0.42, -0.21, 0.0, 0.21, 0.42, 0.63]
    for tx in tile_xs:
        v = add_cylinder(bm, 0.108, 0.108, 0.36, 10, (tx, -0.10, 1.81), (0.58, 0.0, 0.0))
        tag_faces_swatch(bm, v, 0, 1, smooth=True)
    # Back roof backing & rounded top ridge bar
    v = add_beveled_box(bm, (1.46, 0.26, 0.09), (0.0, 0.04, 1.84), rot_euler=(0.40, 0.0, 0.0), bevel_width=0.02, segments=1)
    tag_faces_swatch(bm, v, 0, 1, smooth=True)
    v = add_cylinder(bm, 0.082, 0.082, 1.50, 12, (0.0, 0.01, 1.94), (0.0, math.pi / 2.0, 0.0))
    tag_faces_swatch(bm, v, 0, 7, smooth=True)

    # 4. Two adorable cream washi flyers on the front cork face (-Y) + glossy cherry-red pushpins!
    flyers = [
        ((-0.21, -0.052, 1.11), (0.0, 0.035, 0.0), (0.37, 0.022, 0.44), 2, (-0.19, -0.088, 1.29)),
        ((0.20, -0.054, 1.19), (0.0, -0.030, 0.0), (0.37, 0.022, 0.44), 6, (0.21, -0.090, 1.37)),
    ]
    for pos, rot, sz, sw, pin_pos in flyers:
        v = add_beveled_box(bm, sz, pos, rot_euler=rot, bevel_width=0.006, segments=1)
        tag_faces_swatch(bm, v, 0, sw, smooth=True)
        # Plump round cherry-red pushpin head + tiny brass stem
        v = add_uvsphere(bm, 0.068, 10, 6, pin_pos)
        tag_faces_swatch(bm, v, 0, 3, smooth=True)
        v = add_cylinder(bm, 0.018, 0.018, 0.045, 6, (pin_pos[0], pin_pos[1] + 0.03, pin_pos[2] - 0.015), (math.pi / 2.0, 0.0, 0.0))
        tag_faces_swatch(bm, v, 0, 4, smooth=True)

    # 5. Material 1: Dedicated crisp speckled warm corkboard panel
    v = add_beveled_box(bm, (1.04, 0.06, 0.94), (0.0, -0.012, 1.14), bevel_width=0.0)
    tag_faces_uv(bm, v, 1, "front", 0.95, smooth=False)

    atlas_img = gen_clay_atlas_tex("notice_clay_atlas", swatches, seed=902)
    cork_img = gen_cork_tex("notice_cork_panel", 256)
    mats = [
        make_textured_material("notice_wood_clay_body", atlas_img, roughness=0.62, metallic=0.03),
        make_textured_material("notice_cork_wood_panel", cork_img, roughness=0.86, metallic=0.0),
    ]
    finalize_and_export("prop_notice_board", bm, mats, 2.02, os.path.join(out_dir, "prop_notice_board.glb"), 52.0)


def build_cash_register(out_dir: str):
    """
    Sculpted Q-style Vintage Cash Register matching prop_cash_register.webp:
    - Chunky rounded cocoa-wood base + smooth sloped retro body + warm cream display window
    - Protruding lower cash drawer with round brass knob + 9 plump honey-yellow tactile keys
    - Top sign frame with brass plate + side crank lever with golden ball knob
    """
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")

    # Swatches (4x2): 0=cocoa_body, 1=cocoa_dark, 2=cream_screen, 3=honey_key, 4=cocoa_drawer, 5=warm_trim
    swatches = [
        (146, 94, 58),
        (114, 72, 44),
        (250, 240, 198),
        (246, 198, 86),
        (158, 104, 66),
        (130, 82, 50),
        (244, 212, 120),
        (168, 114, 72),
    ]

    # 1. Chunky rounded plinth base
    v = add_beveled_box(bm, (0.64, 0.56, 0.085), (0.0, 0.0, 0.0425), bevel_width=0.025, segments=2)
    tag_faces_swatch(bm, v, 0, 0, smooth=True)

    # 2. Main retro stepped cocoa body + protruding front cash drawer (-Y)
    v = add_beveled_box(bm, (0.50, 0.38, 0.30), (0.0, 0.05, 0.23), bevel_width=0.038, segments=2)
    tag_faces_swatch(bm, v, 0, 0, smooth=True)

    # Sloped front keypad deck
    v = add_beveled_box(bm, (0.48, 0.24, 0.14), (0.0, -0.10, 0.19), rot_euler=(-0.48, 0.0, 0.0), bevel_width=0.025, segments=2)
    tag_faces_swatch(bm, v, 0, 5, smooth=True)

    # Protruding front cash drawer
    v = add_beveled_box(bm, (0.44, 0.14, 0.11), (0.0, -0.17, 0.115), bevel_width=0.020, segments=2)
    tag_faces_swatch(bm, v, 0, 4, smooth=True)

    # Upper cream display window + top raised sign housing
    v = add_beveled_box(bm, (0.34, 0.05, 0.09), (0.0, -0.135, 0.32), bevel_width=0.010, segments=1)
    tag_faces_swatch(bm, v, 0, 2, smooth=True)
    v = add_beveled_box(bm, (0.36, 0.09, 0.11), (0.0, 0.06, 0.425), bevel_width=0.018, segments=2)
    tag_faces_swatch(bm, v, 0, 1, smooth=True)

    # 3. 9 plump rounded honey-yellow tactile keys (3x3 grid on sloped deck)
    for r_idx in range(3):
        for c_idx in (-1, 0, 1):
            kx = c_idx * 0.105
            ky = -0.175 + r_idx * 0.062
            kz = 0.210 + r_idx * 0.036
            v = add_beveled_box(bm, (0.078, 0.048, 0.036), (kx, ky, kz), rot_euler=(-0.48, 0.0, 0.0), bevel_width=0.012, segments=1)
            tag_faces_swatch(bm, v, 0, 3, smooth=True)

    # 4. Material 1: Satin antique brass top price plate, drawer pull ball & side crank handle
    v = add_beveled_box(bm, (0.28, 0.025, 0.062), (0.0, 0.012, 0.425), bevel_width=0.006, segments=1)
    tag_faces_uv(bm, v, 1, "front", 1.0, smooth=True)
    v = add_uvsphere(bm, 0.034, 10, 6, (0.0, -0.252, 0.115))
    tag_faces_uv(bm, v, 1, "box", 1.0, smooth=True)
    # Right side crank arm + golden ball knob
    v = add_cylinder(bm, 0.018, 0.018, 0.11, 8, (0.285, 0.02, 0.32), (0.0, math.pi / 2.0, 0.0))
    tag_faces_uv(bm, v, 1, "cyl", 1.0, smooth=True)
    v = add_uvsphere(bm, 0.048, 10, 6, (0.355, 0.02, 0.32))
    tag_faces_uv(bm, v, 1, "box", 1.0, smooth=True)

    atlas_img = gen_clay_atlas_tex("register_clay_atlas", swatches, seed=903)
    mats = [
        make_textured_material("register_cocoa_wood_body", atlas_img, roughness=0.58, metallic=0.03),
        make_textured_material("antique_brass_register_trim", None, roughness=0.34, metallic=0.70, tint=(0.94, 0.74, 0.34, 1.0)),
    ]
    finalize_and_export("prop_cash_register", bm, mats, 0.48, os.path.join(out_dir, "prop_cash_register.glb"), 52.0)


def build_teashop_pavilion(out_dir: str):
    """
    True 3D Q-Style Sculpted Clay & Hinoki Taiwanese Tea Shop Pavilion:
    Matches `prop_notice_board.glb` and `prop_gacha_machine.glb` 1:1 in geometry roundness,
    terracotta scalloped barrel roof tiles, warm cocoa timber beams, vermilion/cream awning,
    cozy recessed back shelves with celadon/amber tea canisters, and glowing shoji interior panels.
    Front faces -Y in Blender (+Z in Three.js). Total height normalized to 3.92m.
    """
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")

    # Swatches (4x2):
    # 0=cocoa_wood, 1=terracotta_tile, 2=cream_plaster, 3=vermilion_awning,
    # 4=gold_brass, 5=dark_cedar, 6=celadon_jar, 7=tile_ridge_terracotta
    swatches = [
        (124, 80, 50),
        (220, 102, 62),
        (248, 236, 206),
        (218, 76, 54),
        (238, 186, 76),
        (92, 58, 36),
        (122, 188, 162),
        (234, 122, 74),
    ]

    # 1. Raised wooden floor deck inside the shop pavilion + 4 chunky rounded cocoa timber pillars
    v = add_beveled_box(bm, (6.80, 1.56, 0.10), (0.0, 0.12, 0.05), bevel_width=0.0)
    tag_faces_swatch(bm, v, 0, 5, smooth=False)

    pillar_coords = [(-3.26, -0.46), (3.26, -0.46), (-3.26, 0.72), (3.26, 0.72)]
    for px, py in pillar_coords:
        # Rounded stone/cocoa plinth base
        v = add_cylinder(bm, 0.19, 0.17, 0.24, 8, (px, py, 0.12))
        tag_faces_swatch(bm, v, 0, 5, smooth=True)
        # Main chunky rounded cocoa timber column
        v = add_cylinder(bm, 0.135, 0.130, 2.52, 8, (px, py, 1.48))
        tag_faces_swatch(bm, v, 0, 0, smooth=True)

    # Top perimeter lintel beams + middle back shelf framing
    v = add_beveled_box(bm, (6.96, 0.24, 0.22), (0.0, -0.46, 2.74), bevel_width=0.0)
    tag_faces_swatch(bm, v, 0, 0, smooth=False)
    v = add_beveled_box(bm, (6.96, 0.22, 0.22), (0.0, 0.72, 2.74), bevel_width=0.0)
    tag_faces_swatch(bm, v, 0, 5, smooth=False)
    for sx in (-3.26, 3.26):
        v = add_beveled_box(bm, (0.22, 1.42, 0.20), (sx, 0.13, 2.74), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, 0, smooth=False)
        # Half-height wooden side wing counter-walls framing the interior
        v = add_beveled_box(bm, (0.14, 1.16, 1.15), (sx, 0.13, 0.68), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, 2, smooth=False)
        v = add_beveled_box(bm, (0.18, 1.20, 0.08), (sx, 0.13, 1.28), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, 0, smooth=False)

    # 2. Cozy recessed rear wall: warm cream plaster + recessed wooden tea-jar apothecary shelving
    v = add_beveled_box(bm, (6.52, 0.12, 2.66), (0.0, 0.72, 1.42), bevel_width=0.0)
    tag_faces_swatch(bm, v, 0, 2, smooth=False)
    # Dark cedar back cabinet housing in the center behind the counter
    v = add_beveled_box(bm, (3.64, 0.26, 2.24), (0.0, 0.56, 1.38), bevel_width=0.0)
    tag_faces_swatch(bm, v, 0, 5, smooth=False)
    # 3 horizontal hinoki display shelves
    for sz in (1.18, 1.66, 2.14):
        v = add_beveled_box(bm, (3.50, 0.34, 0.07), (0.0, 0.44, sz), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, 0, smooth=False)
    # Vertical shelf dividers
    for dx in (-1.78, -0.60, 0.60, 1.78):
        v = add_beveled_box(bm, (0.09, 0.34, 2.20), (dx, 0.44, 1.40), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, 0, smooth=False)

    # Cute chunky Q-style celadon, cream & amber ceramic tea canisters sitting on the shelves!
    jars = [
        (-1.26, 0.40, 1.36, 0.15, 0.28, 6),
        (-0.82, 0.40, 1.34, 0.13, 0.24, 7),
        (-0.22, 0.40, 1.38, 0.15, 0.30, 4),
        (0.24, 0.40, 1.35, 0.14, 0.26, 6),
        (0.96, 0.40, 1.37, 0.15, 0.28, 3),
        (1.36, 0.40, 1.34, 0.13, 0.24, 6),
        (-1.12, 0.40, 1.84, 0.14, 0.26, 4),
        (0.0, 0.40, 1.85, 0.15, 0.28, 6),
        (1.12, 0.40, 1.84, 0.14, 0.26, 7),
    ]
    for jx, jy, jz, jr, jh, sw in jars:
        v = add_cylinder(bm, jr, jr * 0.88, jh, 6, (jx, jy, jz))
        tag_faces_swatch(bm, v, 0, sw, smooth=True)

    # 3. Flanking warm glowing Taiwanese wooden shoji lattice windows (Material 1 = warm glow!)
    for wx in (-2.48, 2.48):
        v = add_beveled_box(bm, (1.16, 0.14, 1.16), (wx, 0.62, 1.84), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, 0, smooth=False)
        v = add_beveled_box(bm, (1.00, 0.06, 1.00), (wx, 0.58, 1.84), bevel_width=0.0)
        tag_faces_uv(bm, v, 1, "front", 1.0, smooth=False)
        v = add_beveled_box(bm, (1.02, 0.09, 0.055), (wx, 0.55, 1.84), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, 0, smooth=False)
        v = add_beveled_box(bm, (0.055, 0.09, 1.02), (wx, 0.55, 1.84), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, 0, smooth=False)

    # 4. Chunky Q-style Vermilion & Cream Striped Scalloped Front Awning (11 plump smooth scallops)
    stripe_count = 11
    awning_w = 6.38
    stripe_w = awning_w / stripe_count
    for i in range(stripe_count):
        sx = -awning_w * 0.5 + (i + 0.5) * stripe_w
        sw_idx = 3 if i % 2 == 0 else 2
        v = add_beveled_box(
            bm,
            (stripe_w - 0.012, 0.68, 0.10),
            (sx, -0.78, 2.78),
            rot_euler=(0.36, 0.0, 0.0),
            bevel_width=0.0,
        )
        tag_faces_swatch(bm, v, 0, sw_idx, smooth=False)
        v = add_cylinder(
            bm,
            stripe_w * 0.48,
            stripe_w * 0.48,
            0.08,
            8,
            (sx, -1.09, 2.64),
            (math.pi / 2.0, 0.0, 0.0),
        )
        tag_faces_swatch(bm, v, 0, sw_idx, smooth=True)

    # 5. Chunky Q-style Taiwanese Terracotta Barrel-Tile Roof (matching prop_notice_board!)
    v = add_beveled_box(
        bm,
        (7.52, 1.38, 0.18),
        (0.0, -0.36, 3.24),
        rot_euler=(0.38, 0.0, 0.0),
        bevel_width=0.0,
    )
    tag_faces_swatch(bm, v, 0, 1, smooth=False)

    # 11 plump rounded terracotta barrel tiles along the front roof slope (echoing the notice board!)
    tile_count = 11
    for i in range(tile_count):
        tx = -3.45 + (i / (tile_count - 1)) * 6.90
        v = add_cylinder(
            bm,
            0.185,
            0.185,
            1.36,
            6,
            (tx, -0.38, 3.32),
            (math.pi / 2.0 + 0.38, 0.0, 0.0),
        )
        tag_faces_swatch(bm, v, 0, 1, smooth=True)

    # Chunky rounded ridge beam + upturned Taiwanese swallowtail corner finials + golden center orb
    v = add_cylinder(bm, 0.16, 0.16, 7.66, 8, (0.0, 0.14, 3.64), (0.0, math.pi / 2.0, 0.0))
    tag_faces_swatch(bm, v, 0, 7, smooth=True)
    for sx in (-1.0, 1.0):
        v = add_cylinder(
            bm,
            0.145,
            0.11,
            0.66,
            6,
            (sx * 3.94, 0.14, 3.78),
            (0.0, math.pi / 2.0 - sx * 0.42, 0.0),
        )
        tag_faces_swatch(bm, v, 0, 7, smooth=True)
        v = add_uvsphere(bm, 0.125, 6, 4, (sx * 4.24, 0.14, 3.90))
        tag_faces_swatch(bm, v, 0, 4, smooth=True)
        v = add_beveled_box(bm, (0.12, 0.42, 0.10), (sx * 3.36, -0.68, 2.74), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, 0, smooth=False)

    v = add_uvsphere(bm, 0.155, 6, 4, (0.0, 0.14, 3.84))
    tag_faces_swatch(bm, v, 0, 4, smooth=True)

    atlas_img = gen_clay_atlas_tex("pavilion_clay_atlas", swatches, seed=910)
    mats = [
        make_textured_material("pavilion_clay_wood_body", atlas_img, roughness=0.64, metallic=0.03),
        make_textured_material(
            "pavilion_shoji_paper_glow",
            None,
            roughness=0.86,
            metallic=0.0,
            tint=(1.0, 0.92, 0.72, 1.0),
            emissive=(1.0, 0.78, 0.42),
            emissive_strength=0.62,
        ),
    ]
    finalize_and_export("prop_teashop_pavilion", bm, mats, 3.92, os.path.join(out_dir, "prop_teashop_pavilion.glb"), 52.0)


def build_alley_backdrop(out_dir: str):
    """
    True 3D Q-Style Miniature Taiwanese Old-Street Horizon Village (Jiufen-inspired clay diorama):
    Warm dusk-muted plaster & cocoa-timber tea houses with curved terracotta roofs visible on both
    desktop and tall mobile, warm golden-amber lattice windows, crimson lanterns, and smooth clay bushes.
    Front faces -Y in Blender (+Z in Three.js). Total height normalized to 6.15m (~1,000 tris).
    """
    reset_scene()
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")

    # Swatches (4x2): warm dusk-receded palette so bright foreground tea shop & props pop cleanly!
    # 0=dusk_plaster, 1=terracotta_roof, 2=cocoa_timber, 3=warm_sandstone_wall,
    # 4=warm_ridge, 5=deep_terracotta_roof, 6=sage_foliage, 7=vermilion_lantern
    swatches = [
        (196, 170, 144),
        (198, 92, 58),
        (106, 68, 44),
        (178, 152, 128),
        (218, 114, 72),
        (158, 76, 52),
        (104, 146, 102),
        (222, 82, 52),
    ]

    def add_townhouse(cx, cy, base_z, w, d, h, wall_sw=0, roof_sw=1, add_upper_gable=False, win_rows=1):
        # Main clay plaster house block + lower stone wainscot plinth
        v = add_beveled_box(bm, (w, d, h), (cx, cy, base_z + h * 0.5), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, wall_sw, smooth=False)
        # Horizontal cocoa timber eaves fascia & mid beam
        v = add_beveled_box(bm, (w + 0.22, d + 0.20, 0.16), (cx, cy, base_z + h - 0.08), bevel_width=0.0)
        tag_faces_swatch(bm, v, 0, 2, smooth=False)
        # Sloped Q-style terracotta front roof + rounded ridge beam
        roof_z = base_z + h + 0.34
        v = add_beveled_box(
            bm,
            (w + 0.72, d * 0.86, 0.18),
            (cx, cy - d * 0.22, roof_z),
            rot_euler=(0.36, 0.0, 0.0),
            bevel_width=0.0,
        )
        tag_faces_swatch(bm, v, 0, roof_sw, smooth=False)
        v = add_cylinder(bm, 0.15, 0.15, w + 0.84, 6, (cx, cy, roof_z + 0.30), (0.0, math.pi / 2.0, 0.0))
        tag_faces_swatch(bm, v, 0, 4, smooth=True)

        # Warm glowing golden-amber miniature lattice windows on front face (-Y)
        win_cols = 2 if add_upper_gable else 1
        for wr in range(win_rows):
            wz = base_z + h * (0.52 if win_rows == 1 else (0.34 + wr * 0.36))
            for wc in range(win_cols):
                wx = cx + (wc - (win_cols - 1) * 0.5) * (w / (win_cols + 0.55))
                # Cedar window frame
                v = add_beveled_box(bm, (0.74, 0.08, 0.60), (wx, cy - d * 0.50, wz), bevel_width=0.0)
                tag_faces_swatch(bm, v, 0, 2, smooth=False)
                # Warm golden-amber glowing pane (Material 1)
                v = add_beveled_box(bm, (0.58, 0.05, 0.44), (wx, cy - d * 0.525, wz), bevel_width=0.0)
                tag_faces_uv(bm, v, 1, "front", 1.0, smooth=False)
                # Traditional wooden lattice cross muntins
                v = add_beveled_box(bm, (0.60, 0.07, 0.05), (wx, cy - d * 0.535, wz), bevel_width=0.0)
                tag_faces_swatch(bm, v, 0, 2, smooth=False)
                v = add_beveled_box(bm, (0.05, 0.07, 0.46), (wx, cy - d * 0.535, wz), bevel_width=0.0)
                tag_faces_swatch(bm, v, 0, 2, smooth=False)

        if add_upper_gable:
            # Cozy stepped Taiwanese attic pavilion with warm amber window & curved ridge
            uh = 1.28
            uw = w * 0.64
            ud = d * 0.68
            uz = roof_z + 0.18
            v = add_beveled_box(bm, (uw, ud, uh), (cx, cy + 0.12, uz + uh * 0.5), bevel_width=0.0)
            tag_faces_swatch(bm, v, 0, 3, smooth=False)
            v = add_beveled_box(
                bm,
                (uw + 0.58, ud * 0.80, 0.16),
                (cx, cy + 0.12 - ud * 0.24, uz + uh + 0.24),
                rot_euler=(0.36, 0.0, 0.0),
                bevel_width=0.0,
            )
            tag_faces_swatch(bm, v, 0, 5, smooth=False)
            v = add_cylinder(bm, 0.13, 0.13, uw + 0.66, 6, (cx, cy + 0.12, uz + uh + 0.48), (0.0, math.pi / 2.0, 0.0))
            tag_faces_swatch(bm, v, 0, 4, smooth=True)
            # Glowing amber upper lattice window
            v = add_beveled_box(bm, (0.64, 0.08, 0.52), (cx, cy + 0.12 - ud * 0.50, uz + uh * 0.52), bevel_width=0.0)
            tag_faces_swatch(bm, v, 0, 2, smooth=False)
            v = add_beveled_box(bm, (0.50, 0.05, 0.38), (cx, cy + 0.12 - ud * 0.525, uz + uh * 0.52), bevel_width=0.0)
            tag_faces_uv(bm, v, 1, "front", 1.0, smooth=False)

    # 1. Warm dusk sandstone terrace retaining wall running across the rear hillside
    v = add_beveled_box(bm, (24.0, 2.2, 1.15), (0.0, 0.6, 0.575), bevel_width=0.0)
    tag_faces_swatch(bm, v, 0, 3, smooth=False)
    v = add_beveled_box(bm, (24.0, 2.35, 0.16), (0.0, 0.55, 1.20), bevel_width=0.0)
    tag_faces_swatch(bm, v, 0, 2, smooth=False)

    # 2. Left & right wing lower townhouses — terracotta roofs clearly visible inside desktop top corners!
    add_townhouse(-9.2, 0.3, 0.95, 3.6, 1.9, 1.95, wall_sw=0, roof_sw=1, add_upper_gable=False, win_rows=1)
    add_townhouse(-5.7, -0.1, 0.85, 3.2, 1.7, 1.75, wall_sw=3, roof_sw=5, add_upper_gable=False, win_rows=1)
    add_townhouse(5.6, -0.1, 0.85, 3.3, 1.7, 1.80, wall_sw=0, roof_sw=1, add_upper_gable=False, win_rows=1)
    add_townhouse(9.2, 0.3, 0.95, 3.6, 1.9, 2.00, wall_sw=3, roof_sw=5, add_upper_gable=False, win_rows=1)

    # 3. Center-back tiered mountain tea-alley houses (fills mobile upper skyline with rich layered eaves!)
    add_townhouse(-2.4, 1.6, 1.85, 3.5, 1.9, 2.15, wall_sw=0, roof_sw=1, add_upper_gable=True, win_rows=1)
    add_townhouse(1.8, 1.8, 2.05, 3.7, 1.9, 2.25, wall_sw=3, roof_sw=5, add_upper_gable=True, win_rows=1)

    # 4. Silky smooth clay hillside foliage bushes (lean segments, smooth-shaded!)
    hill_trees = [
        (-7.4, -0.6, 1.65, 0.62),
        (-4.1, 0.7, 2.15, 0.64),
        (3.8, 0.8, 2.25, 0.66),
        (7.4, -0.6, 1.68, 0.62),
    ]
    for tx, ty, tz, tr in hill_trees:
        v = add_uvsphere(bm, tr, u_seg=7, v_seg=4, center=(tx, ty, tz), scale=(1.28, 1.0, 0.82))
        tag_faces_swatch(bm, v, 0, 6, smooth=True)

    # 5. Cute vermilion red clay street lanterns hanging along the village eaves
    bg_lanterns = [
        (-7.4, -0.9, 2.65),
        (-4.3, -1.0, 2.45),
        (-1.0, 0.5, 3.75),
        (1.9, 0.6, 4.05),
        (4.3, -1.0, 2.50),
        (7.4, -0.9, 2.70),
    ]
    for lx, ly, lz in bg_lanterns:
        v = add_uvsphere(bm, 0.21, u_seg=6, v_seg=4, center=(lx, ly, lz), scale=(0.88, 0.88, 1.16))
        tag_faces_swatch(bm, v, 0, 7, smooth=True)

    atlas_img = gen_clay_atlas_tex("alley_village_atlas", swatches, seed=911)
    mats = [
        make_textured_material("alley_village_clay_body", atlas_img, roughness=0.82, metallic=0.02),
        make_textured_material(
            "alley_warm_window_glow",
            None,
            roughness=0.72,
            metallic=0.0,
            tint=(1.0, 0.76, 0.38, 1.0),
            emissive=(1.0, 0.52, 0.14),
            emissive_strength=0.62,
        ),
    ]
    finalize_and_export("prop_alley_backdrop", bm, mats, 6.15, os.path.join(out_dir, "prop_alley_backdrop.glb"), 52.0)


def main():
    out_dir, assets_dir = parse_args()
    os.makedirs(out_dir, exist_ok=True)
    print(f"=== Blender {bpy.app.version_string} Studio-Craft All-10 GLB Builder -> {out_dir} ===")
    build_tea_cauldron(out_dir)
    build_gacha_machine(out_dir)
    build_recycle_basin(out_dir)
    build_cash_register(out_dir)
    build_notice_board(out_dir)
    build_tea_counter(out_dir, assets_dir)
    build_lantern_pair(out_dir)
    build_planter_bonsai(out_dir)
    build_teashop_pavilion(out_dir)
    build_alley_backdrop(out_dir)
    print("=== Done ===")


if __name__ == "__main__":
    main()
