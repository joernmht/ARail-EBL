"""Joins rendered shots into a video (arail-compose): crops with a slow push, crossfades between
the shots, the bare picture before the augmented one fades in, a loop without a seam, and the
encoding (H.264 with ffmpeg) with a poster frame.

A plan (JSON) lists the shots, each a directory of frames from ``node tools/video/render.mjs`` (or a
video, ``clip`` in place of ``frames``)::

    {
      "size": [720, 720], "fps": 30,
      "parts": [
        {"frames": "build/video/town", "count": 300, "crop": [0, 140, 720, 860],
         "bare": {"clip": "examples/media/ebl-curve-trains.mp4", "fade": [18, 45]}},
        {"frames": "build/video/bus", "count": 240, "crop": [[180, 19, 1080, 919], [230, 60, 1030, 860]],
         "fade": 24}
      ],
      "loop": 24,
      "out": "web/media/video.mp4", "crf": 27,
      "poster": {"frame": 150, "out": "web/media/video.jpg"}
    }

- ``first``: the shot starts at this frame of its directory or clip (default 0); ``count`` frames are
  used;
- ``crop``: the box (x0, y0, x1, y1, px of the frames) scaled to ``size``, or [from, to]: the box
  moves from one to the other over the shot (eased); with all its numbers from 0 to 1 it is in shares of
  the frame's width and height ([0, 0.125, 1, 0.875]), so it fits frames of any size;
- ``fade``: frames over which the shot fades in from the one before (the two overlap);
- ``bare``: the picture without the augmentation (``image``, or ``clip`` from ``start``) pasted over
  the frame's top left (around it the frame, or the colour ``fill``); the shot fades in over it in
  the frames ``fade`` [from, to] of the shot, after ``hold`` frames of the first frame held;
  ``still``: the clip's frame ``start`` throughout (for a shot with the app's Freeze);
- ``tint``: [dark, light] ("#rrggbb"): the shot in one colour, from dark to light (a duotone);
- ``say``: lines written over the shot, [{"text", "at" (s into the shot), "row", "style"}]: their cues
  (``--cues``) are drawn by ``node tools/video/typewriter.mjs`` into the directory ``overlay`` of the
  plan, whose PNG frames (f0000.png …, with alpha) are laid over the video's frames of the same number;
- ``sounds``: sounds of the shot, [{"file", "at" (s into the shot), "dur" (s), "from" (s into the
  file), "gain" (dB), "fade" (s in and out)}], mixed into the video's sound track; ``typing`` of the
  plan ({"file", "gain"}) sounds under each line while it is typed (``cps`` characters a second);
- ``loop``: the last frames fade into the first, so the video loops without a seam;
- ``view``: the shot's perspective, one of ``VIEWS``: where its camera is and what kind it is. A plan with
  lines needs it on every shot, for the rule of two views (below).

**Two views a line.** A line (``say``) is shown over the shot it is typed in and the shots after it, up to the
next shot with a line. Every line gets exactly two shots, and the two are different perspectives (``view``):
never one view, never three, never two of the same. ``--check`` refuses a plan that breaks the rule.

``--shots DIR`` writes each shot as a video of its own (``01-town.mp4`` …: its crop, its bare picture
and tint, no lines, no sound, no fades into the shots beside it), to combine them again later.

``--check`` only checks the plan, before anything is rendered: every line with exactly two shots of different
perspectives, every shot within the frames its plan in
``tools/video/plans`` renders (``first`` + ``count``; a screen recording at the least its steps' times), no
shot's frames rendered by two plans, every clip long enough (``tools/video/page-videos.sh`` runs it first, so a
shot too long fails at once, not after an hour of rendering).

Paths are relative to the repository.

    arail-compose tools/video/plans/hero.json
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys

import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def ease(u: float) -> float:
    u = min(1.0, max(0.0, u))
    return u * u * (3 - 2 * u)


def crop(img: np.ndarray, box, size) -> np.ndarray:
    """A box (x0, y0, x1, y1; sub-pixel) of an image, scaled to `size` (w, h)."""
    import cv2

    x0, y0, x1, y1 = box
    w, h = size
    M = np.array([[(x1 - x0) / w, 0, x0], [0, (y1 - y0) / h, y0]], float)
    return cv2.warpAffine(img, M, (w, h), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)


def blend(a: np.ndarray, b: np.ndarray, t: float) -> np.ndarray:
    """a, then b: t = 0 is a, 1 is b."""
    import cv2

    return cv2.addWeighted(a, 1 - t, b, t, 0)


def rgb(colour: str) -> np.ndarray:
    """ "#rrggbb" as BGR floats."""
    return np.array([int(colour[i : i + 2], 16) for i in (5, 3, 1)], np.float32)


def tint(img: np.ndarray, dark: str, light: str) -> np.ndarray:
    """The picture in one colour: its brightness from `dark` to `light` (a duotone)."""
    import cv2

    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)[..., None] / 255
    g = np.clip((g - 0.08) / 0.84, 0, 1)
    return (rgb(dark) * (1 - g) + rgb(light) * g).astype(np.uint8)


def over(img: np.ndarray, png: np.ndarray) -> np.ndarray:
    """A picture with alpha (BGRA) laid over the frame's top left."""
    h, w = min(png.shape[0], img.shape[0]), min(png.shape[1], img.shape[1])
    a = png[:h, :w, 3:4].astype(np.float32) / 255
    out = img.copy()
    out[:h, :w] = (img[:h, :w].astype(np.float32) * (1 - a) + png[:h, :w, :3].astype(np.float32) * a).astype(np.uint8)
    return out


class Part:
    """One shot of a plan: its frames, crop, the fade from the shot before and the bare picture."""

    def __init__(self, spec: dict, size):
        import cv2

        self.dir = os.path.join(ROOT, spec["frames"]) if spec.get("frames") else None
        self.video = os.path.join(ROOT, spec["clip"]) if spec.get("clip") else None
        if not self.dir and not self.video:
            raise OSError("a shot needs `frames` or `clip`")
        self._reader = None
        self.count = int(spec["count"])
        self.first = int(spec.get("first", 0))
        self.fade = int(spec.get("fade", 0))
        self.size = size
        c = spec["crop"]
        self.box = (c, c) if not isinstance(c[0], (list, tuple)) else (c[0], c[1])
        self.bare = spec.get("bare")
        self.name = spec.get("name") or os.path.basename(
            os.path.normpath(spec.get("frames") or os.path.splitext(spec["clip"])[0])
        )
        self.tint = spec.get("tint")
        self.say = spec.get("say", [])
        self.sounds = spec.get("sounds", [])
        self.hold = int(self.bare.get("hold", 0)) if self.bare else 0
        self.length = self.hold + self.count
        self._clip = None
        self._image = None
        if self.bare and self.bare.get("image"):
            self._image = cv2.imread(os.path.join(ROOT, self.bare["image"]))
            if self._image is None:
                raise OSError(f"cannot read {self.bare['image']}")
        if self.video:
            cap = cv2.VideoCapture(self.video)
            n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) if cap.isOpened() else 0
            w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
            cap.release()
            if n < self.first + self.count:
                raise OSError(f"{spec['clip']}: {self.first + self.count} frames needed, {n} there")
        else:
            missing = [i for i in (self.first, self.first + self.count - 1) if not os.path.exists(self._path(i))]
            if missing:
                raise OSError(f"{spec['frames']}: frame {missing[0]} is missing (render the shot first)")
            img = cv2.imread(self._path(self.first))
            if img is None:
                raise OSError(f"cannot read {self._path(self.first)}")
            h, w = img.shape[:2]
        # a crop in shares of the frame (all of its numbers 0 to 1) fits frames of any size: the shot of a
        # photo's full-size copy and of its small one
        if all(0 <= v <= 1 for b in self.box for v in b):
            self.box = tuple([b[0] * w, b[1] * h, b[2] * w, b[3] * h] for b in self.box)
        # a crop outside the frames would smear their edges: refused when the plan is read, before
        # anything is written
        for x0, y0, x1, y1 in self.box:
            if x0 < -0.5 or y0 < -0.5 or x1 > w + 0.5 or y1 > h + 0.5:
                raise OSError(f"{self.name}: crop {[x0, y0, x1, y1]} is outside its frames ({w} x {h})")

    def _path(self, k: int) -> str:
        return os.path.join(self.dir, f"f{k:04d}.jpg")

    def _read(self, k: int) -> np.ndarray:
        """Frame k of the directory, or of the clip (read in order; a step back starts it again)."""
        import cv2

        if not self.video:
            img = cv2.imread(self._path(k))
            if img is None:
                raise OSError(f"cannot read {self._path(k)}")
            return img
        if self._reader is None or k < self._reader[1]:
            cap = cv2.VideoCapture(self.video)
            self._reader = [cap, -1, None]
        cap = self._reader[0]
        while self._reader[1] < k:
            ok, img = cap.read()
            if not ok:
                break
            self._reader[1] += 1
            self._reader[2] = img
        if self._reader[2] is None:
            raise OSError(f"cannot read frame {k} of {self.video}")
        return self._reader[2]

    def _bare(self, k: int, frame: np.ndarray) -> np.ndarray:
        """The bare picture over the frame's top left (scaled to its width for a clip); around it the
        frame, or the colour `fill` ("#rrggbb")."""
        import cv2

        if self._image is not None:
            pic = self._image
        else:
            if self._clip is None:
                self._clip = cv2.VideoCapture(os.path.join(ROOT, self.bare["clip"]))
                self._clip.set(cv2.CAP_PROP_POS_FRAMES, int(self.bare.get("start", 0)))
                self._last = None
                self._at = -1
            if self.bare.get("still"):
                k = 0
            while self._at < k:
                ok, img = self._clip.read()
                if ok:
                    self._last = img
                self._at += 1
            pic = self._last
            if pic is None:
                return frame
            h = round(pic.shape[0] * frame.shape[1] / pic.shape[1])
            pic = cv2.resize(pic, (frame.shape[1], h), interpolation=cv2.INTER_AREA)
        out = frame.copy()
        fill = self.bare.get("fill")
        if fill:
            out[:] = [int(fill[i : i + 2], 16) for i in (5, 3, 1)]  # BGR
        h, w = min(pic.shape[0], out.shape[0]), min(pic.shape[1], out.shape[1])
        out[:h, :w] = pic[:h, :w]
        return out

    def frame(self, i: int) -> np.ndarray:
        """Frame i of the shot (0 .. length - 1), cropped to the video's size."""

        k = max(0, i - self.hold)
        img = self._read(self.first + k)
        u = ease(k / max(1, self.count - 1))
        box = [p + (q - p) * u for p, q in zip(self.box[0], self.box[1], strict=True)]
        if self.bare:
            a, b = self.bare.get("fade", [0, 1])
            t = ease((i - a) / max(1, b - a))
            if t < 1:
                img = blend(self._bare(k, img), img, t)
        out = crop(img, box, self.size)
        return tint(out, *self.tint) if self.tint else out


# the perspectives a shot can have (its `view`): where the camera is and what kind it is. Whether ARail is
# drawn into a phone's picture is not a perspective: the lab filmed and the same picture in ARail are one.
VIEWS = {
    "phone": "the phone over the table: the lab filmed or photographed from standing height, with or without ARail",
    "phone-ground": "the phone down at the tracks: the lab filmed from the height of its trains",
    "above": "the flyover from above: the virtual camera looking down on the town",
    "ground": "the flyover from the ground: the virtual camera at the eye height of the model's people or lower",
    "page": "a page of the site, recorded as it is used",
}
VIEWS_A_LINE = 2


def lines(plan: dict) -> list[dict]:
    """The lines of a plan with their shots: [{"text", "shots": [(name, view)]}]. A line is shown over the
    shot it is typed in and the shots after it, up to the next shot with a line; a shot with two lines is
    the only shot of the first of them."""
    out = []
    for k, spec in enumerate(plan.get("parts", [])):
        shot = (spec.get("name") or spec.get("frames") or spec.get("clip") or f"part {k + 1}", spec.get("view"))
        says = spec.get("say", [])
        if not says and out:
            out[-1]["shots"].append(shot)
        for s in says:
            out.append({"text": s["text"], "shots": [shot]})
    return out


def check_views(plan: dict) -> list[str]:
    """The rule of two views: every line of the plan has exactly two shots, and the two are different
    perspectives (`view`, one of VIEWS). Returns the problems, one line each (none: fine; a plan without
    lines has none)."""
    found = lines(plan)
    if not found:
        return []
    problems = []
    for k, spec in enumerate(plan.get("parts", [])):
        name = spec.get("name") or spec.get("frames") or spec.get("clip") or f"part {k + 1}"
        view = spec.get("view")
        if view is None:
            problems.append(f"{name}: no `view` (its perspective: {', '.join(VIEWS)})")
        elif view not in VIEWS:
            problems.append(f'{name}: `view` is "{view}", not one of {", ".join(VIEWS)}')
    for line in found:
        shots = line["shots"]
        names = ", ".join(f"{name} ({view})" for name, view in shots)
        if len(shots) != VIEWS_A_LINE:
            n = f"{len(shots)} view{'' if len(shots) == 1 else 's'}"
            problems.append(f"“{line['text']}” has {n} ({names}): every line gets exactly two")
        elif shots[0][1] == shots[1][1] and shots[0][1] is not None:
            problems.append(f"“{line['text']}” has two views of the same perspective ({names}): the two must differ")
    return problems


def schedule(plan: dict):
    """The shots of a plan, each with the frame it begins at, and the number of frames."""
    size = tuple(plan["size"])
    parts = [Part(p, size) for p in plan["parts"]]
    timeline, t = [], 0
    for k, p in enumerate(parts):
        begin = t if k == 0 else t - p.fade
        timeline.append((p, begin))
        t = begin + p.length
    return timeline, t


# the typewriter's box (tools/video/story-box.mjs): its rows, and how fast it backspaces a row's old
# line (characters a second) before it types the new one
ROWS = 3
ERASE_CPS = 60


def cues(plan: dict) -> list[dict]:
    """The lines to write over the video: [{"text", "start", "end"} (frames), "typing" (s after the
    start the first letter appears: the time the row's line before it is backspaced)]."""
    fps = int(plan.get("fps", 30))
    timeline, _ = schedule(plan)
    out, last = [], {}
    for p, b in timeline:
        for s in p.say:
            at, row = s.get("at", 0), s.get("row", ROWS)
            cue = {"text": s["text"], "start": b + round(at * fps), "end": b + round((at + s.get("hold", 0)) * fps)}
            cue["typing"] = len(last.get(row, "")) / ERASE_CPS
            last[row] = s["text"]
            out.append({**cue, **{k: s[k] for k in ("style", "row") if s.get(k)}})
    return out


def compose(plan: dict, frames_dir: str, log=print) -> int:
    """Writes the video's frames (f0000.jpg …) to `frames_dir`; returns their number."""
    import cv2

    timeline, total = schedule(plan)
    loop = int(plan.get("loop", 0))
    overlay = os.path.join(ROOT, plan["overlay"]) if plan.get("overlay") else None
    os.makedirs(frames_dir, exist_ok=True)
    first = None
    for f in range(total):
        on = [(p, f - b) for p, b in timeline if 0 <= f - b < p.length]
        img = on[0][0].frame(on[0][1])
        if len(on) > 1:
            p, i = on[1]
            img = blend(img, p.frame(i), ease((i + 1) / max(1, p.fade)))
        # the lines first, so the last frames fade into the first one as it is shown, lines and all
        text = os.path.join(overlay, f"f{f:04d}.png") if overlay else None
        if text and os.path.exists(text):
            img = over(img, cv2.imread(text, cv2.IMREAD_UNCHANGED))
        if f == 0:
            first = img.copy()
        if loop and f >= total - loop:
            img = blend(img, first, ease((f - (total - loop) + 1) / loop))
        cv2.imwrite(os.path.join(frames_dir, f"f{f:04d}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 94])
        if f % 100 == 0:
            log(f"frame {f} of {total}")
    return total


def encode(frames_dir: str, out: str, fps: int, crf: int) -> None:
    """H.264 for the web: yuv420p, fast start."""
    if not shutil.which("ffmpeg"):
        raise OSError("ffmpeg is needed for the encoding")
    cmd = ["ffmpeg", "-v", "error", "-y", "-framerate", str(fps), "-i", os.path.join(frames_dir, "f%04d.jpg"), "-an"]
    cmd += ["-c:v", "libx264", "-preset", "slow", "-crf", str(crf), "-profile:v", "high", "-pix_fmt", "yuv420p"]
    cmd += ["-movflags", "+faststart", "-r", str(fps), out]
    subprocess.run(cmd, check=True)


def soundtrack(plan: dict, out: str) -> int:
    """Mixes the sounds of the shots (and the typing under the lines) into one track (AAC) and puts it
    into the video `out`; returns the number of sounds."""
    fps = int(plan.get("fps", 30))
    timeline, total = schedule(plan)
    length = total / fps
    sounds = [dict(s, at=b / fps + s.get("at", 0)) for p, b in timeline for s in p.sounds]
    typing = plan.get("typing")
    if typing:
        cps = float(plan.get("cps", 20))
        for c in cues(plan):
            dur = len(c["text"]) / cps
            sounds.append({**typing, "at": c["start"] / fps + c["typing"], "dur": dur, "fade": min(0.08, dur / 4)})
    if not sounds:
        return 0
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", out]
    graph = []
    for k, sd in enumerate(sounds):
        cmd += ["-ss", str(sd.get("from", 0)), "-t", str(sd["dur"]), "-i", os.path.join(ROOT, sd["file"])]
        fade = float(sd.get("fade", 0.3))
        chain = f"[{k + 1}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:{sd['dur']},asetpts=PTS-STARTPTS"
        if fade > 0:
            chain += f",afade=t=in:d={fade},afade=t=out:st={max(0, sd['dur'] - fade)}:d={fade}"
        chain += f",volume={sd.get('gain', 0)}dB,adelay={round(sd['at'] * 1000)}|{round(sd['at'] * 1000)}[s{k}]"
        graph.append(chain)
    mix = "".join(f"[s{k}]" for k in range(len(sounds)))
    # mixed with silence of the video's length, then cut: the track as long as the video, however early its
    # last sound ends (apad, the usual way, never finishes or pads nothing with some builds of ffmpeg 7)
    graph.append(f"anullsrc=r=48000:cl=stereo,atrim=0:{length}[silence]")
    graph.append(
        f"{mix}[silence]amix=inputs={len(sounds) + 1}:normalize=0:duration=longest,"
        f"atrim=0:{length},alimiter=limit=0.89[mix]"
    )
    tmp = out + ".tmp.mp4"
    cmd += ["-filter_complex", ";".join(graph), "-map", "0:v", "-map", "[mix]", "-c:v", "copy"]
    cmd += ["-c:a", "aac", "-b:a", str(plan.get("audio_bitrate", "112k")), "-movflags", "+faststart", tmp]
    try:
        subprocess.run(cmd, check=True)
        os.replace(tmp, out)
    finally:
        # (a failed mix leaves no half-written file beside the video)
        if os.path.exists(tmp):
            os.remove(tmp)
    return len(sounds)


# what the steps of a recording (tools/video/screen.mjs) take at the least (ms): the cursor's glide and the
# press of a click, a key typed, a scroll
GLIDE_MS, CLICK_MS, TYPE_MS, SCROLL_MS = 600, 90, 60, 800


def recorded_frames(plan: dict) -> int:
    """The frames a recording of screen.mjs writes at the least: its `animate` steps' frames, or its steps' times
    from its `record` step on at its frame rate (a slower computer takes longer and records more)."""
    fps = int(plan.get("fps", 30))
    steps = plan.get("steps", [])
    if any(s.get("animate") for s in steps):
        return sum(round(s["animate"] * fps) for s in steps if s.get("animate"))
    ms, recording = 0.0, False
    for s in steps:
        recording = recording or bool(s.get("record"))
        if not recording:
            continue
        if s.get("move") or s.get("hover") or s.get("click"):
            ms += s.get("ms", GLIDE_MS) + (CLICK_MS if s.get("click") else 0)
        elif s.get("type"):
            ms += len(s["type"]) * s.get("ms", TYPE_MS)
        elif s.get("scroll"):
            ms += s.get("ms", SCROLL_MS)
        ms += s.get("wait", 0)
    return int(ms * fps / 1000)


def renderers(plans_dir: str | None = None) -> dict[str, list[tuple[int, str, bool]]]:
    """What the shot plans in `plans_dir` (default tools/video/plans) and its folders render, by their `out`
    directory: every plan that renders into it, in sorted order, as (frames, the plan's path, exact). A plan of
    render.mjs writes exactly its `frames` (none with `images: false`); a recording of screen.mjs at least
    `recorded_frames`. More than one plan for an `out`: which of them made the frames there is not known."""
    plans_dir = plans_dir or os.path.join(ROOT, "tools", "video", "plans")
    out = {}
    for base, _, files in sorted(os.walk(plans_dir)):
        for name in sorted(files):
            if not name.endswith(".json"):
                continue
            path = os.path.join(base, name)
            with open(path, encoding="utf-8") as f:
                p = json.load(f)
            if not p.get("out") or "parts" in p or p.get("images") is False:
                continue
            if "steps" in p:
                n, exact = recorded_frames(p), False
            else:
                n, exact = int(p.get("frames", 0)), True
            out.setdefault(os.path.normpath(p["out"]), []).append((n, os.path.relpath(path, ROOT), exact))
    return out


def check_frames(plan: dict, plans_dir: str | None = None) -> list[str]:
    """Before anything is rendered: is every shot of a plan within the frames its shot plan (in `plans_dir`,
    default tools/video/plans) renders (`first` + `count`), and is every clip long enough? A shot's frames
    that two plans render into are a problem too: which of them made the frames is not known. Returns the
    problems, one line each (none: fine)."""
    import cv2

    plans_dir = plans_dir or os.path.join(ROOT, "tools", "video", "plans")
    shots_of = renderers(plans_dir)
    problems = []
    for k, spec in enumerate(plan.get("parts", [])):
        name = spec.get("name") or spec.get("frames") or spec.get("clip") or f"part {k + 1}"
        first, count = int(spec.get("first", 0)), int(spec.get("count", 0))
        need = first + count
        if spec.get("frames"):
            srcs = shots_of.get(os.path.normpath(spec["frames"]))
            if not srcs:
                problems.append(f"{name}: no plan in {os.path.relpath(plans_dir, ROOT)} renders {spec['frames']}")
                continue
            if len(srcs) > 1:
                paths = " and ".join(path for _, path, _ in srcs)
                problems.append(
                    f"{name}: {paths} all render {spec['frames']}; which of them made its frames is not known"
                )
                continue
            n, path, exact = srcs[0]
            if need > n:
                renders = f"renders {n}" if exact else f"is sure to record only {n} (its steps' times)"
                problems.append(f"{name}: frames {first} to {need - 1} of {spec['frames']}, but {path} {renders}")
        elif spec.get("clip"):
            clip = os.path.join(ROOT, spec["clip"])
            if not os.path.exists(clip):
                # (the clips of build/ are cut by the scripts before they are used)
                if not os.path.normpath(spec["clip"]).startswith("build" + os.sep):
                    problems.append(f"{name}: {spec['clip']} is missing")
                continue
            cap = cv2.VideoCapture(clip)
            n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) if cap.isOpened() else 0
            cap.release()
            if need > n:
                problems.append(f"{name}: frames {first} to {need - 1} of {spec['clip']}, but it has {n}")
    return problems


def shots(plan: dict, out_dir: str, crf: int = 20, log=print) -> list[str]:
    """Each shot of the plan as a video of its own in `out_dir` (01-name.mp4 …); returns their names."""
    import tempfile

    import cv2

    fps = int(plan.get("fps", 30))
    timeline, _ = schedule(plan)
    os.makedirs(out_dir, exist_ok=True)
    names = []
    for k, (p, _) in enumerate(timeline):
        name = f"{k + 1:02d}-{p.name}.mp4"
        with tempfile.TemporaryDirectory() as tmp:
            for i in range(p.length):
                cv2.imwrite(os.path.join(tmp, f"f{i:04d}.jpg"), p.frame(i), [cv2.IMWRITE_JPEG_QUALITY, 95])
            encode(tmp, os.path.join(out_dir, name), fps, crf)
        names.append(name)
        log(f"{name}: {p.length / fps:.1f} s")
    return names


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        prog="arail-compose",
        description="Joins rendered shots into a video: crops, slow pushes, crossfades, a seamless loop; "
        "H.264 and a poster.",
        epilog="See docs/videos.md.",
    )
    ap.add_argument("plan", help="the plan (JSON)")
    ap.add_argument("--frames", help="directory for the video's frames (default: build/video/<plan name>)")
    ap.add_argument("--no-encode", action="store_true", help="only the frames")
    ap.add_argument("--cues", metavar="FILE", help="only write the lines to write over the video (JSON) to FILE")
    ap.add_argument("--shots", metavar="DIR", help="only write each shot as a video of its own to DIR")
    ap.add_argument(
        "--check",
        action="store_true",
        help="only check, before anything is rendered, that every line has exactly two views of different "
        "perspectives and every shot is within the frames its plan in tools/video/plans renders",
    )
    return ap


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    with open(args.plan, encoding="utf-8") as f:
        plan = json.load(f)
    if args.check:
        problems = check_views(plan) + check_frames(plan)
        for p in problems:
            print(f"arail-compose: {args.plan}: {p}", file=sys.stderr)
        if problems:
            return 1
        n = len(lines(plan))
        two = f"{n} lines with two views of different perspectives each; " if n else ""
        print(f"{args.plan}: {two}every shot within the frames its plan renders")
        return 0
    if args.cues:
        try:
            frames, typed = schedule(plan)[1], cues(plan)
        except OSError as e:
            print(f"arail-compose: {e}", file=sys.stderr)
            return 1
        fps, cps = int(plan.get("fps", 30)), float(plan.get("cps", 20))
        with open(args.cues, "w", encoding="utf-8") as f:
            json.dump({"size": plan["size"], "fps": fps, "cps": cps, "frames": frames, "cues": typed}, f, indent=1)
        print(f"written {args.cues}")
        return 0
    if args.shots:
        try:
            names = shots(plan, args.shots, log=lambda m: print(m, file=sys.stderr))
        except OSError as e:
            print(f"arail-compose: {e}", file=sys.stderr)
            return 1
        print(f"{len(names)} shots: {args.shots}")
        return 0
    name = os.path.splitext(os.path.basename(args.plan))[0]
    frames_dir = args.frames or os.path.join(ROOT, "build", "video", f"{name}-frames")
    if os.path.isdir(frames_dir):
        for old in os.listdir(frames_dir):
            if old.startswith("f") and old.endswith(".jpg"):
                os.remove(os.path.join(frames_dir, old))
    try:
        total = compose(plan, frames_dir, log=lambda m: print(m, file=sys.stderr))
    except OSError as e:
        print(f"arail-compose: {e}", file=sys.stderr)
        return 1
    fps = int(plan.get("fps", 30))
    print(f"{total} frames, {total / fps:.1f} s: {frames_dir}")
    if args.no_encode or not plan.get("out"):
        return 0
    out = os.path.join(ROOT, plan["out"])
    encode(frames_dir, out, fps, int(plan.get("crf", 26)))
    n = soundtrack(plan, out)
    if n:
        print(f"mixed {n} sounds into the sound track")
    print(f"written {plan['out']} ({os.path.getsize(out) / 1e6:.2f} MB)")
    poster = plan.get("poster")
    if poster:
        import cv2

        img = cv2.imread(os.path.join(frames_dir, f"f{int(poster['frame']):04d}.jpg"))
        cv2.imwrite(os.path.join(ROOT, poster["out"]), img, [cv2.IMWRITE_JPEG_QUALITY, int(poster.get("quality", 82))])
        print(f"written {poster['out']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
