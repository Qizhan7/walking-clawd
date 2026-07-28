"""Build the bundled rigged Clawd from a credited 14x8 visual foundation.

The flat silhouette, palette, and square-eye/no-mouth identity are based on
mmguo's clawd-animation Skill (GitHub: lingbog):
https://mmguo.dev/clawd/

This script is the separate fan-made procedural 3D, rigging, and animation
extension distributed with Clawd Spirit Crowd.
"""

from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "assets" / "clawd-rigged.glb"
PIXEL = 0.25
# The approved first pass read like a flat animated sprite with just enough
# side face to belong in the room. Three pixels deep made the little body look
# muscular, so return to that original 1.68-pixel thickness.
DEPTH = PIXEL * 1.68
ORANGE = (205 / 255, 110 / 255, 88 / 255, 1.0)
BLACK = (0.0, 0.0, 0.0, 1.0)

# Credited 14x8 flat silhouette from mmguo's clawd-animation Skill.
CLAWD_BODY = (
    (0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0),
    (0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0),
    (0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0),
    (0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0),
    (0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0),
    (0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0),
    (0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0),
    (0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0),
)


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for collection in (
        bpy.data.meshes,
        bpy.data.armatures,
        bpy.data.materials,
        bpy.data.actions,
    ):
        for item in list(collection):
            collection.remove(item)


def make_material(name: str, color: tuple[float, float, float, float]):
    material = bpy.data.materials.new(name)
    material.diffuse_color = color
    nodes = material.node_tree.nodes
    nodes.clear()
    shader = nodes.new("ShaderNodeBsdfPrincipled")
    output = nodes.new("ShaderNodeOutputMaterial")
    material.node_tree.links.new(shader.outputs["BSDF"], output.inputs["Surface"])
    shader.inputs["Base Color"].default_value = color
    shader.inputs["Roughness"].default_value = 0.74
    return material


def pixel_center(column: int, row: int) -> tuple[float, float, float]:
    return ((column - 6.5) * PIXEL, 0.0, (7.5 - row) * PIXEL)


def add_box(
    vertices: list[tuple[float, float, float]],
    faces: list[tuple[int, int, int, int]],
    face_materials: list[int],
    groups: dict[str, list[int]],
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    bone: str,
    material_index: int,
    omit_positive_z_face: bool = False,
) -> None:
    cx, cy, cz = center
    sx, sy, sz = (value / 2 for value in size)
    offset = len(vertices)
    vertices.extend(
        (
            (cx - sx, cy - sy, cz - sz),
            (cx + sx, cy - sy, cz - sz),
            (cx + sx, cy + sy, cz - sz),
            (cx - sx, cy + sy, cz - sz),
            (cx - sx, cy - sy, cz + sz),
            (cx + sx, cy - sy, cz + sz),
            (cx + sx, cy + sy, cz + sz),
            (cx - sx, cy + sy, cz + sz),
        )
    )
    box_faces = [
        (offset + 0, offset + 3, offset + 2, offset + 1),
        (offset + 4, offset + 5, offset + 6, offset + 7),
        (offset + 0, offset + 1, offset + 5, offset + 4),
        (offset + 1, offset + 2, offset + 6, offset + 5),
        (offset + 2, offset + 3, offset + 7, offset + 6),
        (offset + 3, offset + 0, offset + 4, offset + 7),
    ]
    if omit_positive_z_face:
        # This end is buried in the body at rest. Leaving it uncapped prevents
        # the walking rotation from exposing a square "cut surface" on top.
        del box_faces[1]
    faces.extend(box_faces)
    face_materials.extend((material_index,) * len(box_faces))
    groups.setdefault(bone, []).extend(range(offset, offset + 8))


def create_mesh() -> bpy.types.Object:
    vertices: list[tuple[float, float, float]] = []
    faces: list[tuple[int, int, int, int]] = []
    face_materials: list[int] = []
    groups: dict[str, list[int]] = {}

    def add_face_bar(
        center: tuple[float, float],
        length: float,
        thickness: float,
        angle: float,
        bone_name: str,
    ) -> None:
        """Add one borderless black bar on the front face."""
        x, z = center
        start = len(vertices)
        add_box(
            vertices,
            faces,
            face_materials,
            groups,
            (x, -DEPTH / 2 - 0.025, z),
            (length, 0.055, thickness),
            bone_name,
            1,
        )
        cos_angle = math.cos(angle)
        sin_angle = math.sin(angle)
        for index in range(start, len(vertices)):
            vx, vy, vz = vertices[index]
            local_x = vx - x
            local_z = vz - z
            vertices[index] = (
                x + local_x * cos_angle + local_z * sin_angle,
                vy,
                z - local_x * sin_angle + local_z * cos_angle,
            )

    # The skill grid resolves into five continuous rigid pieces. This keeps the
    # exact 14x8 silhouette but removes all internal pixel seams from the render.
    add_box(
        vertices,
        faces,
        face_materials,
        groups,
        (0, 0, 1.25),
        (PIXEL * 8, DEPTH, PIXEL * 6),
        "body",
        0,
    )
    add_box(
        vertices,
        faces,
        face_materials,
        groups,
        (-1.25, 0, 1.25),
        (PIXEL * 2, DEPTH, PIXEL * 2),
        "claw.L",
        0,
    )
    add_box(
        vertices,
        faces,
        face_materials,
        groups,
        (1.25, 0, 1.25),
        (PIXEL * 2, DEPTH, PIXEL * 2),
        "claw.R",
        0,
    )
    leg_bury = PIXEL * 0.7
    for index, column in enumerate((3, 5, 8, 10), start=1):
        x, _, _ = pixel_center(column, 6)
        add_box(
            vertices,
            faces,
            face_materials,
            groups,
            (x, 0, PIXEL + leg_bury / 2),
            (PIXEL, DEPTH, PIXEL * 2 + leg_bury),
            f"leg.{index}",
            0,
            omit_positive_z_face=True,
        )

    # Skill anchors: eyeLeft=(4,1), eyeRight=(9,1), 1x1 black pixels, no mouth.
    for column, bone in ((4, "eye.L"), (9, "eye.R")):
        x, _, z = pixel_center(column, 1)
        add_box(
            vertices,
            faces,
            face_materials,
            groups,
            (x, -DEPTH / 2 - 0.025, z),
            (PIXEL * 0.72, 0.055, PIXEL * 0.72),
            bone,
            1,
        )

    # Squeeze expression from the user's reference: an inward-facing > < pair.
    # These are plain black bars with no sticker border or light outline.
    eye_z = pixel_center(4, 1)[2]
    for column, side in ((4, "L"), (9, "R")):
        eye_x = pixel_center(column, 1)[0]
        direction = -1 if side == "L" else 1
        add_face_bar(
            (eye_x - direction * 0.02, eye_z + 0.075),
            0.40,
            0.085,
            -direction * 0.42,
            f"squeeze.{side}",
        )
        add_face_bar(
            (eye_x - direction * 0.02, eye_z - 0.075),
            0.40,
            0.085,
            direction * 0.42,
            f"squeeze.{side}",
        )

    # Dizzy expression from the second reference. These are deliberately two
    # different paths, not one mirrored G: the left eye starts with a detached
    # upper-left pixel and winds down/under; the right starts across the top,
    # winds down its right edge, and terminates at a lower-right pixel.
    spiral_bars = {
        "L": (
            ((-0.18, 0.25), (0.08, 0.08)),
            ((-0.22, 0.02), (0.08, 0.38)),
            ((-0.04, -0.20), (0.36, 0.08)),
            ((0.18, -0.02), (0.08, 0.36)),
            ((0.06, 0.14), (0.24, 0.08)),
            ((-0.08, 0.01), (0.08, 0.22)),
            ((0.01, -0.08), (0.18, 0.08)),
        ),
        "R": (
            # One uninterrupted clockwise path:
            # right -> down -> left -> up -> right -> down -> left.
            ((0.01, 0.22), (0.46, 0.08)),
            ((0.24, 0.00), (0.08, 0.44)),
            ((0.05, -0.22), (0.38, 0.08)),
            ((-0.14, -0.06), (0.08, 0.32)),
            ((-0.03, 0.10), (0.22, 0.08)),
            ((0.08, 0.01), (0.08, 0.18)),
            ((0.03, -0.08), (0.10, 0.08)),
        ),
    }
    for column, side in ((4, "L"), (9, "R")):
        eye_x = pixel_center(column, 1)[0]
        for (offset_x, offset_z), (width, height) in spiral_bars[side]:
            add_box(
                vertices,
                faces,
                face_materials,
                groups,
                (eye_x + offset_x, -DEPTH / 2 - 0.026, eye_z + offset_z),
                (width, 0.057, height),
                f"dizzy.{side}",
                1,
            )

    mesh = bpy.data.meshes.new("Clawd14x8PixelMesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Clawd", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(make_material("Clawd coral #CD6E58", ORANGE))
    obj.data.materials.append(make_material("Clawd eyes", BLACK))
    for polygon, material_index in zip(obj.data.polygons, face_materials):
        polygon.material_index = material_index
        polygon.use_smooth = False
    for bone_name, indices in groups.items():
        group = obj.vertex_groups.new(name=bone_name)
        group.add(indices, 1.0, "REPLACE")
    return obj


def create_armature() -> bpy.types.Object:
    data = bpy.data.armatures.new("ClawdRig")
    armature = bpy.data.objects.new("ClawdRig", data)
    bpy.context.collection.objects.link(armature)
    bpy.context.view_layer.objects.active = armature
    armature.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bones = {}

    def bone(name, head, tail, parent=None):
        item = data.edit_bones.new(name)
        item.head = head
        item.tail = tail
        item.use_deform = name != "root"
        if parent:
            item.parent = bones[parent]
        bones[name] = item

    bone("root", (0, 0, 0.03), (0, 0, 0.32))
    bone("body", (0, 0, 0.5), (0, 0, 1.48), "root")
    bone("claw.L", (-0.88, 0, 1.25), (-1.48, 0, 1.25), "body")
    bone("claw.R", (0.88, 0, 1.25), (1.48, 0, 1.25), "body")
    for index, column in enumerate((3, 5, 8, 10), start=1):
        x, _, _ = pixel_center(column, 6)
        bone(f"leg.{index}", (x, 0, 0.5), (x, 0, 0.1), "root")
    for name, column in (("eye.L", 4), ("eye.R", 9)):
        x, _, z = pixel_center(column, 1)
        bone(name, (x, -DEPTH / 2, z), (x, -DEPTH / 2, z + 0.22), "body")
    for prefix in ("squeeze", "dizzy"):
        for side, column in (("L", 4), ("R", 9)):
            x, _, z = pixel_center(column, 1)
            bone(
                f"{prefix}.{side}",
                (x, -DEPTH / 2, z),
                (x, -DEPTH / 2, z + 0.22),
                "body",
            )

    bpy.ops.object.mode_set(mode="POSE")
    for pose_bone in armature.pose.bones:
        pose_bone.rotation_mode = "XYZ"
    bpy.ops.object.mode_set(mode="OBJECT")
    return armature


def reset_pose(armature: bpy.types.Object) -> None:
    for bone in armature.pose.bones:
        bone.location = (0, 0, 0)
        bone.rotation_euler = (0, 0, 0)
        hidden_expression = bone.name.startswith(("squeeze.", "dizzy."))
        scale = 0.0001 if hidden_expression else 1
        bone.scale = (scale, scale, scale)


def key_pose(armature: bpy.types.Object, frame: int) -> None:
    for bone in armature.pose.bones:
        bone.keyframe_insert("location", frame=frame, group=bone.name)
        bone.keyframe_insert("rotation_euler", frame=frame, group=bone.name)
        bone.keyframe_insert("scale", frame=frame, group=bone.name)


def new_action(armature: bpy.types.Object, name: str) -> None:
    reset_pose(armature)
    action = bpy.data.actions.new(name)
    armature.animation_data_create()
    armature.animation_data.action = action


def make_actions(armature: bpy.types.Object) -> None:
    new_action(armature, "idle")
    for frame, lift, sway in (
        (1, 0.0, 0.0),
        (13, 0.024, 0.018),
        (25, 0.0, 0.0),
        (37, 0.018, -0.014),
        (49, 0.0, 0.0),
    ):
        reset_pose(armature)
        armature.pose.bones["body"].location.z = lift
        armature.pose.bones["body"].rotation_euler.y = sway
        key_pose(armature, frame)

    new_action(armature, "scuttle")
    for frame, phase in ((1, 0), (7, 1), (13, 2), (19, 3), (25, 4)):
        reset_pose(armature)
        wave = math.sin(phase * math.pi / 2)
        armature.pose.bones["body"].location.z = 0.025 * abs(wave)
        armature.pose.bones["body"].rotation_euler.y = 0.026 * wave
        for index in range(1, 5):
            direction = 1 if index % 2 else -1
            armature.pose.bones[f"leg.{index}"].rotation_euler.y = 0.28 * wave * direction
        armature.pose.bones["claw.L"].rotation_euler.y = -0.11 * wave
        armature.pose.bones["claw.R"].rotation_euler.y = 0.11 * wave
        key_pose(armature, frame)

    new_action(armature, "peek")
    for frame, x_shift, lift, lean in (
        (1, 0.0, 0.0, 0.0),
        (12, -0.06, 0.05, -0.055),
        (26, -0.06, 0.05, -0.055),
        (38, 0.06, 0.04, 0.055),
        (52, 0.06, 0.04, 0.055),
        (64, 0.0, 0.0, 0.0),
    ):
        reset_pose(armature)
        body = armature.pose.bones["body"]
        body.location.x = x_shift
        body.location.z = lift
        body.rotation_euler.y = lean
        armature.pose.bones["eye.L"].location.x = x_shift * 0.65
        armature.pose.bones["eye.R"].location.x = x_shift * 0.65
        key_pose(armature, frame)

    new_action(armature, "vanish")
    for frame, scale, lift in (
        (1, 1.0, 0.0),
        (9, 1.05, 0.02),
        (18, 0.58, 0.12),
        (28, 0.08, 0.24),
    ):
        reset_pose(armature)
        root = armature.pose.bones["root"]
        root.scale = (scale, scale, scale)
        root.location.z = lift
        key_pose(armature, frame)


def main() -> None:
    clear_scene()
    bpy.context.scene.render.fps = 24
    mesh = create_mesh()
    armature = create_armature()
    modifier = mesh.modifiers.new(name="Clawd Armature", type="ARMATURE")
    modifier.object = armature
    mesh.parent = armature
    make_actions(armature)
    reset_pose(armature)
    armature["source"] = "mmguo clawd-animation Skill 14x8 visual foundation"
    armature["source_url"] = "https://mmguo.dev/clawd/"
    armature["source_github"] = "lingbog/clawd-animation-skill"
    armature["extension"] = "fan-made procedural 3D rig and animation"
    armature["depth_in_pixels"] = 1.68
    mesh["palette"] = "#CD6E58"
    mesh["mouth"] = "none"

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    armature.select_set(True)
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = armature
    bpy.ops.export_scene.gltf(
        filepath=str(OUTPUT),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_skins=True,
        export_def_bones=True,
        export_leaf_bone=False,
        export_optimize_animation_size=True,
        export_extras=True,
    )
    print(f"Generated {OUTPUT} ({OUTPUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
