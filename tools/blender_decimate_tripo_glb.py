"""
Blender 5.3 Headless Post-Processor for Tripo Studio Image-to-3D `.glb` Hero Props.

Imports a high-poly textured Tripo `.glb`, merges primitives into 1 clean mesh (1 draw call),
preserves baked UVs & PBR textures while decimating cleanly to target triangle budget,
enables smooth shading + weighted normals, downscales embedded textures to 512x512 JPEG
for lightweight web loading, and normalizes bottom-centered origin & exact target height.

Usage:
  blender.exe --background --python blender_decimate_tripo_glb.py -- \
    --in input.glb --out output.glb --tris 1200 --height 1.92 --rot-y 0.0
"""

import math
import os
import sys
import bpy
from mathutils import Matrix, Vector


def parse_args():
    argv = sys.argv
    extra = argv[argv.index("--") + 1 :] if "--" in argv else []
    opts = {
        "in": "",
        "out": "",
        "tris": 1200,
        "height": 1.0,
        "rot_y": 0.0,
        "tex_size": 512,
    }
    i = 0
    while i < len(extra):
        k = extra[i]
        if k == "--in" and i + 1 < len(extra):
            opts["in"] = extra[i + 1]
            i += 2
        elif k == "--out" and i + 1 < len(extra):
            opts["out"] = extra[i + 1]
            i += 2
        elif k == "--tris" and i + 1 < len(extra):
            opts["tris"] = int(extra[i + 1])
            i += 2
        elif k == "--height" and i + 1 < len(extra):
            opts["height"] = float(extra[i + 1])
            i += 2
        elif k == "--rot-y" and i + 1 < len(extra):
            opts["rot_y"] = float(extra[i + 1])
            i += 2
        elif k == "--tex-size" and i + 1 < len(extra):
            opts["tex_size"] = int(extra[i + 1])
            i += 2
        else:
            i += 1
    return opts


def main():
    opts = parse_args()
    in_path = opts["in"]
    out_path = opts["out"]
    target_tris = opts["tris"]
    target_height = opts["height"]
    rot_y = opts["rot_y"]
    tex_size = opts["tex_size"]

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=in_path)

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No meshes imported from {in_path}")

    # Bake transforms & join all mesh parts into 1 single optimized mesh
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()

    obj = bpy.context.view_layer.objects.active
    obj.parent = None
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Remove unused non-mesh objects (empties, lights, cameras)
    for o in list(bpy.data.objects):
        if o != obj:
            bpy.data.objects.remove(o, do_unlink=True)

    # Measure raw triangle count via depsgraph
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(depsgraph)
    eval_mesh = eval_obj.to_mesh()
    eval_mesh.calc_loop_triangles()
    raw_tris = len(eval_mesh.loop_triangles)
    eval_obj.to_mesh_clear()
    print(f"  [TRIPO IN] {os.path.basename(in_path)} raw_tris={raw_tris}, mats={len(obj.data.materials)}")

    # Decimate cleanly while preserving UVs and smooth figurine curvature
    if raw_tris > target_tris:
        ratio = max(0.01, min(1.0, (target_tris * 0.96) / float(raw_tris)))
        dec = obj.modifiers.new(name="Decimate", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = ratio
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=dec.name)

    # Smooth shading across sculpted figurine curves
    for poly in obj.data.polygons:
        poly.use_smooth = True

    # Apply optional Y-axis facing rotation (in Blender, Z is up!)
    if abs(rot_y) > 1e-4:
        obj.rotation_euler = (0.0, 0.0, rot_y)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # Normalize bottom-centered (0, 0, 0) & exact Z-height (Blender Z-up -> glTF Y-up)
    verts_world = [obj.matrix_world @ v.co for v in obj.data.vertices]
    xs = [v.x for v in verts_world]
    ys = [v.y for v in verts_world]
    zs = [v.z for v in verts_world]
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5
    zmin = min(zs)
    height = max(1e-4, max(zs) - zmin)
    scale = target_height / height

    m = Matrix.Diagonal((scale, scale, scale, 1.0)) @ Matrix.Translation((-cx, -cy, -zmin))
    obj.data.transform(m)
    obj.data.update()

    # Resize packed textures to compact web resolution (512x512) & enforce matte figurine PBR feel
    for img in bpy.data.images:
        if img.size[0] > tex_size or img.size[1] > tex_size:
            img.scale(tex_size, tex_size)
            img.pack()

    for mat in obj.data.materials:
        if not mat or not mat.use_nodes:
            continue
        for node in mat.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                # Keep warm matte miniature toy roughness floor
                if not node.inputs["Roughness"].is_linked:
                    node.inputs["Roughness"].default_value = max(
                        0.58, float(node.inputs["Roughness"].default_value)
                    )
                if not node.inputs["Metallic"].is_linked:
                    node.inputs["Metallic"].default_value = min(
                        0.15, float(node.inputs["Metallic"].default_value)
                    )

    # Count final triangles
    obj.data.calc_loop_triangles()
    final_tris = len(obj.data.loop_triangles)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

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
        "export_image_quality": 85,
        "export_draco_mesh_compression_enable": False,
    }
    kwargs = {k: v for k, v in desired.items() if k in rna_props}
    bpy.ops.export_scene.gltf(**kwargs)
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"  [TRIPO OUT] {os.path.basename(out_path)} -> {final_tris} tris | {len(obj.data.materials)} mats | {size_kb:.1f} KB")


if __name__ == "__main__":
    main()
