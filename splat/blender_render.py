"""Render a camera flight through one Gaussian splat in Blender 5.3+ with EEVEE.

No add-on needed: Blender 5.3 reads a 3DGS PLY as a point cloud of type GAUSSIAN_SPLAT and EEVEE draws it.
(The KIRI "3DGS Render" add-on 5.1.0 fails to import under 5.3: it expects a mesh with f_dc_* attributes.)

Run (headless):
  /Applications/Blender.app/Contents/MacOS/Blender -b --python splat/blender_render.py -- shot12 --preset dolly
  ... -- shot12 --preset dolly --stage stills     three 960x540 preview frames (first, middle, last), no clip
  ... -- shot12 --preset dolly --stage render     1920x1080 PNG frames, then an H.264 mp4

Input:  a PLY of the cleaned web splat (made here from ~/code/MomemTUM-assets/splats/web/<shot>.sog with splat-transform).
Output: ~/code/MomemTUM-assets/blender/<shot>-<slug>.mp4, <shot>.png (middle frame) and <shot>.blend.

Frames: camera moves are written in the viewer's frame (up = +Y, the one in <shot>.settings.json). The PLY that
splat-transform writes is that frame with x and y negated, so the camera is converted and the splat is left alone.
"""

import argparse
import json
import math
import shutil
import subprocess
import sys
import time
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

WEB = Path("~/code/MomemTUM-assets/splats/web").expanduser()
OUT = Path("~/code/MomemTUM-assets/blender").expanduser()
SLUGS = {
    "shot12": "port-cranes",
    "shot07": "winding-hill-streets",
    "shot21": "steep-hillside-homes",
    "shot08": "hilltop-houses",
    "shot02": "rooftops-up-close",
    "shot09": "hill-neighbourhood",
}
# A move goes from the "0" values to the "1" values with an ease in and out.
#   az: degrees around the scene, relative to the opening view      el: degrees above the ground
#   r: distance to the target (the scene's dense part has a 10 m radius)
#   right / fwd / up: where the target sits, in metres, relative to the opening view
PRESETS = {
    "orbit": dict(az=(-18, 18), el=(58, 52), r=(15, 14)),
    "dolly": dict(az=(-6, 6), el=(52, 52), r=(13, 13), right=(-4, 4)),
    "push": dict(az=(-5, 5), el=(60, 48), r=(17, 11)),
    "rise": dict(az=(-20, 15), el=(40, 58), r=(13, 15)),
}
# The move each shot ships with: a preset plus the tweaks that frame its sharpest part.
SHOT_MOVES = {
    "shot12": ("dolly", dict(right=(-1, 5), fwd=(4, 0), r=(11, 11), el=(48, 48), az=(-8, 8))),  # along the quay, past the cranes
    "shot07": ("push", dict(right=(-2, -2), fwd=(2, 2), r=(16, 10), el=(58, 46), az=(-6, 6))),  # down into the street bend
    "shot21": ("rise", {}),
    "shot08": ("orbit", dict(el=(68, 60), r=(20, 18), az=(-15, 15))),  # soft splat: stay high and wide
    "shot02": ("push", dict(fwd=(3, 3), r=(15, 13), el=(62, 55), az=(-6, 6))),  # lower half of the splat is broken: aim above it
    "shot09": ("rise", {}),
}


def ease(t: float) -> float:
    return t * t * t * (t * (6 * t - 15) + 10)


def camera_at(move: dict, az_open: float, t: float) -> tuple[Vector, Vector]:
    """Camera position and target in the viewer's frame at time t (0..1)."""
    k = ease(t)

    def val(name, default):
        a, b = move.get(name, (default, default))
        return a + (b - a) * k

    az = math.radians(az_open + val("az", 0))
    el = math.radians(val("el", 55))
    a0 = math.radians(az_open)
    right = Vector((math.cos(a0), 0, -math.sin(a0)))
    fwd = Vector((-math.sin(a0), 0, -math.cos(a0)))
    target = right * val("right", 0) + fwd * val("fwd", 0) + Vector((0, val("up", 0), 0))
    offset = Vector((math.cos(el) * math.sin(az), math.sin(el), math.cos(el) * math.cos(az))) * val("r", 14)
    return target + offset, target


def to_file_frame(v: Vector) -> Vector:
    return Vector((-v.x, -v.y, v.z))


def look_at(pos: Vector, target: Vector, up: Vector) -> Matrix:
    fwd = (target - pos).normalized()
    right = fwd.cross(up).normalized()
    cam_up = right.cross(fwd)
    m = Matrix((right, cam_up, -fwd)).transposed().to_4x4()
    m.translation = pos
    return m


def to_ply(shot: str, work: Path) -> Path:
    ply = work / "ply" / f"{shot}.ply"
    if not ply.exists():
        ply.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["npx", "-y", "@playcanvas/splat-transform", "-w", "-q", str(WEB / f"{shot}.sog"), str(ply)], check=True)
    return ply


def import_splat(shot: str, work: Path) -> None:
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    bpy.ops.wm.ply_import(filepath=str(to_ply(shot, work)))
    obj = bpy.context.selected_objects[0]
    obj.name = f"{shot}_splat"
    if obj.type != "POINTCLOUD" or obj.data.type != "GAUSSIAN_SPLAT":
        raise SystemExit(f"{shot}: Blender did not read the PLY as Gaussian splats (needs Blender 5.3+)")
    print(f"imported {len(obj.data.points)} splats")
    cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam


def setup_scene(shot: str, move: dict, frames: int, samples: int) -> None:
    scene = bpy.context.scene
    settings = json.loads((WEB / f"{shot}.settings.json").read_text())
    opening = settings["cameras"][0]["initial"]
    az_open = math.degrees(math.atan2(opening["position"][0], opening["position"][2]))

    scene.render.engine = "BLENDER_EEVEE"
    scene.render.fps = 30
    scene.frame_start, scene.frame_end = 1, frames
    scene.eevee.taa_render_samples = samples
    scene.render.use_motion_blur = False
    scene.view_settings.view_transform = "Standard"  # splat colours are already display colours
    scene.view_settings.look = "None"
    scene.render.film_transparent = False
    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (*[c ** 2.2 for c in settings["background"]["color"]], 1)  # sRGB -> linear
    bg.inputs[1].default_value = 1

    cam = scene.camera
    cam.data.sensor_fit = "VERTICAL"
    cam.data.angle_y = math.radians(opening["fov"])
    cam.data.clip_start, cam.data.clip_end = 0.1, 300
    cam.rotation_mode = "QUATERNION"
    cam.animation_data_clear()
    prev = None
    for f in range(1, frames + 1):
        pos, target = camera_at(move, az_open, (f - 1) / max(frames - 1, 1))
        m = look_at(to_file_frame(pos), to_file_frame(target), Vector((0, -1, 0)))
        q = m.to_quaternion()
        if prev and prev.dot(q) < 0:
            q.negate()
        prev = q
        cam.location, cam.rotation_quaternion = m.translation, q
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_quaternion", frame=f)


def render_frame(frame: int, path: Path, res: tuple[int, int]) -> float:
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.compression = 15
    scene.frame_set(frame)
    scene.render.filepath = str(path)
    t = time.time()
    bpy.ops.render.render(write_still=True)
    return time.time() - t


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("shot")
    p.add_argument("--preset", help=f"one of {', '.join(PRESETS)} (default: the shot's own move in SHOT_MOVES)")
    p.add_argument("--move", help='JSON that overrides preset values, e.g. \'{"el": [45, 55]}\'')
    p.add_argument("--stage", default="all", choices=["all", "import", "stills", "render"])
    p.add_argument("--frames", type=int, default=180)
    p.add_argument("--samples", type=int, default=8)
    p.add_argument("--work", default="/tmp/blender-splats", help="scratch folder for the PLY and the PNG frames")
    a = p.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    work = Path(a.work)
    preset, tweaks = SHOT_MOVES.get(a.shot, ("orbit", {}))
    move = {**PRESETS[a.preset or preset], **({} if a.preset else tweaks), **json.loads(a.move or "{}")}
    import_splat(a.shot, work)  # half a second, so every run starts clean
    setup_scene(a.shot, move, a.frames, a.samples)
    OUT.mkdir(parents=True, exist_ok=True)
    if a.stage != "stills":
        bpy.ops.wm.save_as_mainfile(filepath=str(OUT / f"{a.shot}.blend"))
    if a.stage == "import":
        return

    frames_dir = work / a.shot
    if a.stage in ("all", "stills"):
        for f in (1, (a.frames + 1) // 2, a.frames):
            s = render_frame(f, frames_dir / f"still_{f:04d}.png", (960, 540))
            print(f"still {f}: {s:.1f}s")
    if a.stage in ("all", "render"):
        t = time.time()
        for f in range(1, a.frames + 1):
            out = frames_dir / "frames" / f"{f:04d}.png"
            if not out.exists():  # a rerun picks up where a crash stopped
                render_frame(f, out, (1920, 1080))
            if f % 20 == 0:
                print(f"frame {f}/{a.frames}  {time.time() - t:.0f}s", flush=True)
        slug = SLUGS.get(a.shot, a.preset or "flight")
        mp4 = OUT / f"{a.shot}-{slug}.mp4"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "30", "-i", str(frames_dir / "frames" / "%04d.png"),
                        "-vf", "vignette=PI/6",
                        "-c:v", "libx264", "-crf", "17", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(mp4)], check=True)
        shutil.copy(frames_dir / "frames" / f"{(a.frames + 1) // 2:04d}.png", OUT / f"{a.shot}.png")
        print(f"wrote {mp4} in {time.time() - t:.0f}s")


main()
