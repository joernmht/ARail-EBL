"""Videos: steadier poses (arail-stabilize) and joining shots (arail-compose).

A synthetic clip: a textured table seen by a camera that moves smoothly, with "marker poses" that
are the true ones plus noise. The picture's motion must come out of the frames, and the joined
poses must be close to the truth and slip far less than the markers' poses."""

import argparse
import json
import os
import shutil
import subprocess

import numpy as np
import pytest

cv2 = pytest.importorskip("cv2")
from arail_tools import compose as cp  # noqa: E402
from arail_tools import stabilize as st  # noqa: E402

N = 40
SIZE = (640, 480)
REF = st.rect([100, 100, 700, 500])
PTS = REF.mean(axis=0) + (REF - REF.mean(axis=0)) * 0.5


def texture(seed=3):
    """A table 800 x 600 mm with blotches, 1 px per mm."""
    rng = np.random.default_rng(seed)
    t = rng.integers(0, 255, (600, 800)).astype(np.uint8)
    t = cv2.GaussianBlur(t, (0, 0), 3)
    return cv2.normalize(t, None, 0, 255, cv2.NORM_MINMAX)


def true_pose(i):
    """Layout (mm) -> image (px): the camera turns slowly and drifts along the table."""
    th = 0.004 * i
    c, s = np.cos(th), np.sin(th)
    T1 = np.array([[1, 0, -400 - 3.0 * i], [0, 1, -300 - 1.5 * i], [0, 0, 1]])
    R = np.array([[0.8 * c, -0.8 * s, 0], [0.8 * s, 0.8 * c, 0], [0, 0, 1]])
    P = np.array([[1, 0, 0], [0, 1, 0], [0.00012 * np.sin(0.1 * i), 0.0001, 1]])  # a little perspective
    T2 = np.array([[1, 0, SIZE[0] / 2], [0, 1, SIZE[1] / 2], [0, 0, 1]])
    H = T2 @ P @ R @ T1
    return H / H[2, 2]


@pytest.fixture(scope="module")
def clip():
    tex = texture()
    truth = [true_pose(i) for i in range(N)]
    frames = [cv2.warpPerspective(tex, H, SIZE, flags=cv2.INTER_LINEAR) for H in truth]
    rng = np.random.default_rng(7)
    raw = [st.h_from_corners(REF, st.apply_h(H, REF) + rng.normal(0, 2.0, (4, 2))) for H in truth]
    return truth, frames, raw


def corner_error(Hs, truth):
    return float(
        np.mean(
            [
                np.linalg.norm(st.apply_h(a, PTS) - st.apply_h(b, PTS), axis=1).mean()
                for a, b in zip(Hs, truth, strict=True)
            ]
        )
    )


def test_the_picture_motion_comes_from_the_frames(clip):
    truth, frames, raw = clip
    G = st.picture_motion(iter(frames), raw, [[0, 0, 800, 600]], REF.mean(axis=0))
    assert len(G) == N - 1
    errs = [
        np.linalg.norm(st.apply_h(G[i], st.apply_h(truth[i], PTS)) - st.apply_h(truth[i + 1], PTS), axis=1).max()
        for i in range(N - 1)
    ]
    assert max(errs) < 0.3, f"step error up to {max(errs):.2f} px"


def test_joined_poses_are_closer_to_the_truth_and_slip_far_less(clip):
    truth, frames, raw = clip
    G = [truth[i + 1] @ np.linalg.inv(truth[i]) for i in range(N - 1)]  # the exact motion
    ls = st.solve(raw, G, REF)
    lb = st.causal(raw, G, REF)
    e_raw, e_ls, e_causal = corner_error(raw, truth), corner_error(ls, truth), corner_error(lb, truth)
    assert e_ls < 0.5 * e_raw, f"least squares {e_ls:.2f} px vs markers {e_raw:.2f} px"
    assert e_causal < e_raw
    s_raw, s_ls, s_causal = (st.slip(H, G, PTS, raw)["within_1s"] for H in (raw, ls, lb))
    assert s_ls < 0.1 * s_raw and s_ls < 0.5, f"slip {s_ls:.2f} px vs {s_raw:.2f} px"
    assert s_causal < 0.2 * s_raw
    # the markers decide where the overlay sits on average
    assert st.slip(ls, G, PTS, raw)["from_markers"] < 3.0


def test_markers_that_disagree_with_the_picture_count_less(clip):
    truth, _, raw = clip
    G = [truth[i + 1] @ np.linalg.inv(truth[i]) for i in range(N - 1)]
    bad = list(raw)
    for i in range(18, 28):  # a stretch where the markers jump 20 px to and fro (two markers, far away)
        bad[i] = np.array([[1, 0, 20 if i % 2 else -20], [0, 1, 0], [0, 0, 1]]) @ raw[i]
    w = st.agreement(np.array([st.apply_h(H, REF) for H in bad]), G, 1.5)
    assert w[22] < 0.2 < w[5]
    assert corner_error(st.solve(bad, G, REF), truth) < 2.0


def test_the_command_line_writes_poses_for_pass_2(clip, tmp_path, capsys):
    truth, frames, raw = clip
    video = str(tmp_path / "clip.avi")
    out = cv2.VideoWriter(video, cv2.VideoWriter_fourcc(*"MJPG"), 30, SIZE)
    if not out.isOpened():
        pytest.skip("no MJPG writer in this OpenCV")
    for f in frames:
        out.write(cv2.cvtColor(f, cv2.COLOR_GRAY2BGR))
    out.release()
    record = {"clip": "clip.avi", "start": 0, "fps": 30, "size": list(SIZE), "focal": 900.0}
    record["raw"] = [{"H": H.ravel().tolist(), "Hs": None, "f": 900.0} for H in raw]
    record["raw"][3]["H"] = None  # a frame without markers takes its neighbour's pose
    rec = tmp_path / "raw.json"
    rec.write_text(json.dumps(record))
    poses, motion = tmp_path / "poses.json", tmp_path / "motion.json"
    args = [
        str(rec),
        "-o",
        str(poses),
        "--clip",
        video,
        "--ref=100,100,700,500",
        "--plane=0,0,800,600",
        "--motion",
        str(motion),
        "--quiet",
    ]
    assert st.main(args) == 0
    report = capsys.readouterr().out
    assert "least squares" in report and "markers of each frame" in report
    data = json.loads(poses.read_text())
    assert data["focal"] == 900.0 and data["size"] == list(SIZE) and len(data["poses"]) == N
    H = [np.array(p["H"]).reshape(3, 3) for p in data["poses"]]
    assert corner_error(H, truth) < corner_error(raw, truth)
    assert np.allclose(np.array(data["poses"][0]["Hinv"]).reshape(3, 3) @ H[0], np.eye(3), atol=1e-6)
    # the motion is kept and read again; the causal filter on the same clip
    assert len(json.loads(motion.read_text())) == N - 1
    assert st.main([*args[:-1], "--method", "causal", "--quiet"]) == 0
    assert "causal filter" in capsys.readouterr().out


def test_rectangles_are_checked():
    with pytest.raises(argparse.ArgumentTypeError):
        st._rect_arg("1,2,3")
    with pytest.raises(argparse.ArgumentTypeError):
        st._rect_arg("5,0,1,1")
    assert st._rect_arg("-2000,-300,-500,600") == [-2000, -300, -500, 600]


# ------------------------------------------------------------------------------------ compose


def frames_dir(path, n, colour, size=(200, 100)):
    os.makedirs(path, exist_ok=True)
    for i in range(n):
        img = np.zeros((size[1], size[0], 3), np.uint8)
        img[:] = colour
        img[:, : 10 + i] = (255, 255, 255)  # a bar that grows: which frame it is
        cv2.imwrite(os.path.join(path, f"f{i:04d}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 100])


def test_compose_joins_shots_with_crossfades_and_a_seamless_loop(tmp_path, monkeypatch):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    frames_dir(tmp_path / "a", 20, (0, 0, 200))
    frames_dir(tmp_path / "b", 30, (0, 200, 0))
    plan = {
        "size": [100, 50],
        "parts": [
            {"frames": "a", "count": 20, "crop": [0, 0, 200, 100]},
            {"frames": "b", "count": 30, "crop": [[0, 0, 200, 100], [50, 25, 150, 75]], "fade": 6},
        ],
        "loop": 5,
    }
    out = tmp_path / "out"
    assert cp.compose(plan, str(out), log=lambda *_: None) == 20 + 30 - 6
    f = lambda i: cv2.imread(str(out / f"f{i:04d}.jpg")).astype(float)  # noqa: E731
    assert f(0)[25, 80, 2] > 180 and f(0)[25, 80, 1] < 30, "shot a: red"
    mid = f(17)  # in the crossfade
    assert 40 < mid[25, 80, 2] < 180 and 40 < mid[25, 80, 1] < 180
    assert f(30)[25, 80, 1] > 180, "shot b: green"
    assert np.abs(f(43) - f(0)).mean() < 8, "the last frame fades into the first"
    # the push into the middle of b: the bar at its left edge leaves the picture
    assert f(25)[25, :3, 0].mean() > 150
    assert f(38)[25, :, 0].max() < 40


def test_compose_puts_the_bare_picture_first(tmp_path, monkeypatch):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    frames_dir(tmp_path / "a", 10, (0, 0, 200))
    photo = np.full((100, 200, 3), (200, 0, 0), np.uint8)
    cv2.imwrite(str(tmp_path / "photo.jpg"), photo)
    plan = {
        "size": [100, 50],
        "parts": [
            {
                "frames": "a",
                "count": 10,
                "crop": [0, 0, 200, 100],
                "bare": {"image": "photo.jpg", "hold": 4, "fade": [2, 6]},
            }
        ],
    }
    out = tmp_path / "out"
    assert cp.compose(plan, str(out), log=lambda *_: None) == 14
    f = lambda i: cv2.imread(str(out / f"f{i:04d}.jpg")).astype(float)  # noqa: E731
    assert f(0)[25, 80, 0] > 180, "the bare photo"
    plan["parts"][0]["bare"]["fill"] = "#00ff00"
    small = np.full((40, 200, 3), (200, 0, 0), np.uint8)  # a photo that covers the top only
    cv2.imwrite(str(tmp_path / "photo.jpg"), small)
    cp.compose(plan, str(out), log=lambda *_: None)
    assert f(0)[45, 80, 1] > 180 and f(0)[5, 80, 0] > 180, "around the photo the fill colour"
    assert f(8)[25, 80, 2] > 180, "then the shot"
    with pytest.raises(OSError, match="missing"):
        cp.Part({"frames": "nowhere", "count": 3, "crop": [0, 0, 1, 1]}, (10, 10))


def test_compose_starts_a_shot_later_over_one_frame_of_its_clip(tmp_path, monkeypatch):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    frames_dir(tmp_path / "a", 20, (0, 0, 200))
    frames_dir(tmp_path / "bare", 10, (200, 0, 0))
    plan = {
        "size": [200, 100],
        "parts": [
            {
                "frames": "a",
                "first": 8,
                "count": 10,
                "crop": [0, 0, 200, 100],
                "bare": {"image": "bare/f0003.jpg", "fade": [2, 6]},
            }
        ],
    }
    out = tmp_path / "out"
    assert cp.compose(plan, str(out), log=lambda *_: None) == 10
    f = lambda i: cv2.imread(str(out / f"f{i:04d}.jpg")).astype(float)  # noqa: E731
    assert f(0)[50, 100, 0] > 180, "the bare picture"
    assert 40 < f(4)[50, 100, 0] < 180, "fading"
    # from the shot's frame 8 on: its bar is 10 + 8 px wide at the start, 10 + 17 at the end
    last = f(9)
    assert last[50, 100, 2] > 180 and last[50, 10 + 17 + 3, 2] > 180 and last[50, 10 + 17 - 2, 0] > 180


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg is not installed")
def test_compose_takes_a_clip_as_a_shot(tmp_path, monkeypatch):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    frames_dir(tmp_path / "a", 12, (0, 0, 200), size=(160, 96))
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-framerate",
            "30",
            "-i",
            str(tmp_path / "a" / "f%04d.jpg"),
            "-c:v",
            "libx264",
            "-crf",
            "10",
            "-pix_fmt",
            "yuv420p",
            str(tmp_path / "a.mp4"),
        ],
        check=True,
    )
    plan = {"size": [160, 96], "parts": [{"clip": "a.mp4", "first": 4, "count": 6, "crop": [0, 0, 160, 96]}]}
    out = tmp_path / "out"
    assert cp.compose(plan, str(out), log=lambda *_: None) == 6
    bar = lambda i: int((cv2.imread(str(out / f"f{i:04d}.jpg"))[48, :, 0] > 150).sum())  # noqa: E731
    assert abs(bar(0) - 14) <= 2 and abs(bar(5) - 19) <= 2, "the clip's frames 4 to 9"
    # a frame of the clip held as the bare picture (a shot with the app's Freeze)
    frames_dir(tmp_path / "b", 12, (0, 200, 0), size=(160, 96))
    plan = {
        "size": [160, 96],
        "parts": [
            {
                "frames": "b",
                "count": 8,
                "crop": [0, 0, 160, 96],
                "bare": {"clip": "a.mp4", "start": 6, "still": True, "fade": [6, 8]},
            }
        ],
    }
    assert cp.compose(plan, str(out), log=lambda *_: None) == 8
    assert abs(bar(0) - 16) <= 2 and abs(bar(4) - 16) <= 2, "the clip's frame 6, held"
    with pytest.raises(OSError, match="frames needed"):
        cp.Part({"clip": "a.mp4", "first": 10, "count": 6, "crop": [0, 0, 1, 1]}, (10, 10))


def test_compose_tints_a_shot_and_lays_the_lines_over_it(tmp_path, monkeypatch):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    frames_dir(tmp_path / "a", 20, (0, 0, 200))
    plan = {
        "size": [200, 100],
        "fps": 10,
        "overlay": "text",
        "parts": [
            {
                "frames": "a",
                "count": 10,
                "crop": [0, 0, 200, 100],
                "say": [{"text": "What if", "at": 0.2, "hold": 0.5}],
            },
            {
                "frames": "a",
                "first": 10,
                "count": 10,
                "crop": [0, 0, 200, 100],
                "fade": 2,
                "tint": ["#001450", "#ffffff"],
            },
        ],
    }
    assert cp.cues(plan) == [{"text": "What if", "start": 2, "end": 7, "typing": 0.0}]
    os.makedirs(tmp_path / "text")
    line = np.zeros((20, 200, 4), np.uint8)
    line[:, :100] = (0, 255, 0, 255)  # opaque green on the left, transparent on the right
    cv2.imwrite(str(tmp_path / "text" / "f0003.png"), line)
    out = tmp_path / "out"
    assert cp.compose(plan, str(out), log=lambda *_: None) == 18
    f = lambda i: cv2.imread(str(out / f"f{i:04d}.jpg")).astype(float)  # noqa: E731
    assert f(3)[10, 50, 1] > 200 and f(3)[10, 50, 2] < 60, "the line over the frame"
    assert f(3)[10, 150, 2] > 180, "beside it the frame"
    assert f(2)[10, 50, 2] > 180, "no line where there is no PNG"
    tinted = f(15)[60, 150]
    assert tinted[0] > tinted[2] + 20 and tinted[2] < 60, "in the blue of the tint"


def test_compose_writes_each_shot_on_its_own_and_mixes_the_sounds(tmp_path, monkeypatch):
    if not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg is not installed")
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    frames_dir(tmp_path / "a", 12, (0, 0, 200), size=(160, 96))
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=440:d=2", str(tmp_path / "tone.wav")], check=True
    )
    plan = {
        "size": [64, 48],
        "fps": 10,
        "parts": [
            {
                "name": "first",
                "frames": "a",
                "count": 6,
                "crop": [0, 0, 160, 96],
                "sounds": [{"file": "tone.wav", "dur": 0.4}],
            },
            {
                "frames": "a",
                "first": 6,
                "count": 6,
                "crop": [0, 0, 160, 96],
                "say": [{"text": "Hi", "at": 0, "hold": 0.3}],
            },
        ],
        "typing": {"file": "tone.wav", "gain": -6},
        "cps": 10,
    }
    assert cp.shots(plan, str(tmp_path / "shots"), log=lambda *_: None) == ["01-first.mp4", "02-a.mp4"]
    assert (tmp_path / "shots" / "02-a.mp4").stat().st_size > 0
    video = tmp_path / "v.mp4"
    cp.encode(str(tmp_path / "a"), str(video), 10, 30)
    assert cp.soundtrack(plan, str(video)) == 2  # the shot's tone and the typing under the line
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(video)],
        capture_output=True,
        text=True,
    ).stdout.split()
    assert probe == ["video", "audio"]
    # the sounds end at 0.8 s, the video at 1.2 s: neither stream is cut to the sounds
    for stream in ("v:0", "a:0"):
        out = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                stream,
                "-show_entries",
                "stream=duration",
                "-of",
                "csv=p=0",
                str(video),
            ],
            capture_output=True,
            text=True,
        ).stdout.strip()
        assert abs(float(out) - 1.2) < 0.08, f"{stream} lasts {out} s"


def test_compose_types_a_line_after_the_row_s_old_line_is_backspaced(tmp_path, monkeypatch):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    frames_dir(tmp_path / "a", 30, (0, 0, 200))
    plan = {
        "size": [200, 100],
        "fps": 10,
        "parts": [
            {
                "frames": "a",
                "count": 30,
                "crop": [0, 0, 200, 100],
                "say": [
                    {"text": "A real lab", "at": 0, "row": 1},
                    {"text": "houses", "at": 1},
                    {"text": "trees", "at": 2},
                ],
            }
        ],
    }
    lines = cp.cues(plan)
    assert [c["typing"] for c in lines] == [0.0, 0.0, len("houses") / cp.ERASE_CPS], "only a row's second line waits"
    # the same speed as the box's (tools/video/story-box.mjs)
    js = open(
        os.path.join(os.path.dirname(__file__), "..", "..", "tools", "video", "story-box.mjs"), encoding="utf-8"
    ).read()
    assert f"export const ERASE_CPS = {cp.ERASE_CPS};" in js and f"rows: {cp.ROWS}," in js


def test_compose_cues_of_a_plan_with_a_missing_shot_say_so_and_write_nothing(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    plan = {
        "size": [200, 100],
        "parts": [{"frames": "nowhere", "count": 3, "crop": [0, 0, 1, 1], "say": [{"text": "x"}]}],
    }
    (tmp_path / "plan.json").write_text(json.dumps(plan))
    out = tmp_path / "cues.json"
    assert cp.main([str(tmp_path / "plan.json"), "--cues", str(out)]) == 1
    assert "missing" in capsys.readouterr().err and not out.exists()


def test_compose_refuses_a_crop_outside_its_frames_before_it_writes_anything(tmp_path, monkeypatch):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    frames_dir(tmp_path / "a", 4, (0, 0, 200))  # 200 x 100
    part = lambda crop: {"frames": "a", "count": 4, "crop": crop}  # noqa: E731
    # the whole frame, exactly, is a crop (as every recorded page's [0, 0, 1280, 720])
    assert (
        cp.compose({"size": [100, 50], "parts": [part([0, 0, 200, 100])]}, str(tmp_path / "ok"), log=lambda *_: None)
        == 4
    )
    for crop in ([[0, 0, 200, 100], [0, 0, 240, 120]], [-10, 0, 190, 100], [0, -10, 200, 90], [0, 0, 201, 100]):
        out = tmp_path / "bad"
        plan = {"size": [100, 50], "parts": [part([0, 0, 200, 100]), {**part(crop), "fade": 1}]}
        with pytest.raises(OSError, match="outside its frames"):
            cp.compose(plan, str(out), log=lambda *_: None)
        assert not out.exists() or not os.listdir(out), f"{crop}: nothing written before the error"
    # a clip's crop is checked against the clip's size too
    if shutil.which("ffmpeg"):
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=160x96:d=0.4", str(tmp_path / "c.mp4")],
            check=True,
        )
        with pytest.raises(OSError, match=r"\(160 x 96\)"):
            cp.Part({"clip": "c.mp4", "count": 4, "crop": [0, 0, 200, 96]}, (10, 10))


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg is not installed")
def test_compose_encodes_with_a_poster(tmp_path, monkeypatch):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    frames_dir(tmp_path / "a", 12, (0, 0, 200), size=(160, 96))
    plan = {
        "size": [64, 48],
        "parts": [{"frames": "a", "count": 12, "crop": [0, 0, 160, 96]}],
        "out": "v.mp4",
        "poster": {"frame": 3, "out": "v.jpg"},
    }
    (tmp_path / "plan.json").write_text(json.dumps(plan))
    assert cp.main([str(tmp_path / "plan.json"), "--frames", str(tmp_path / "frames")]) == 0
    assert (tmp_path / "v.mp4").stat().st_size > 0 and (tmp_path / "v.jpg").exists()


def test_compose_mixing_the_sounds_leaves_no_half_written_file_when_ffmpeg_fails(tmp_path, monkeypatch):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    frames_dir(tmp_path / "a", 6, (0, 0, 200))
    plan = {
        "size": [100, 50],
        "parts": [{"frames": "a", "count": 6, "crop": [0, 0, 200, 100], "sounds": [{"file": "t.wav", "dur": 0.4}]}],
    }
    video, tmp = tmp_path / "v.mp4", tmp_path / "v.mp4.tmp.mp4"
    video.write_bytes(b"the video")

    def fails(cmd, check):
        with open(cmd[-1], "wb") as f:
            f.write(b"half a video")
        raise subprocess.CalledProcessError(1, cmd)

    monkeypatch.setattr(cp.subprocess, "run", fails)
    with pytest.raises(subprocess.CalledProcessError):
        cp.soundtrack(plan, str(video))
    assert not tmp.exists() and video.read_bytes() == b"the video", "the video as it was, nothing beside it"

    def mixes(cmd, check):
        with open(cmd[-1], "wb") as f:
            f.write(b"the video with sound")

    monkeypatch.setattr(cp.subprocess, "run", mixes)
    assert cp.soundtrack(plan, str(video)) == 1
    assert not tmp.exists() and video.read_bytes() == b"the video with sound"


def test_compose_check_finds_a_shot_longer_than_its_plan_renders_before_anything_is_rendered(
    tmp_path, monkeypatch, capsys
):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    plans = tmp_path / "tools" / "video" / "plans"
    (plans / "screens").mkdir(parents=True)
    (plans / "x.json").write_text(json.dumps({"out": "build/video/x", "frames": 100}))
    (plans / "pass1.json").write_text(json.dumps({"frames": 300, "images": False, "record": "build/video/raw.json"}))
    # a recording: from its record step on 500 + (700 + a click's 90) + 1500 + a hover's 600 ms: 101 frames at the least
    steps = [{"goto": "game/", "wait": 2500}, {"record": True, "wait": 500}, {"click": "#a", "ms": 700, "wait": 1500}]
    (plans / "screens" / "s.json").write_text(json.dumps({"out": "build/video/s", "steps": [*steps, {"hover": "#b"}]}))
    where = lambda *p: os.path.join("tools", "video", "plans", *p)  # noqa: E731
    assert cp.renderers()["build/video/s"] == [(101, where("screens", "s.json"), False)]
    shot = lambda frames, count, first=0: {"frames": frames, "first": first, "count": count, "crop": [0, 0, 1, 1]}  # noqa: E731
    plan = {
        "size": [100, 50],
        "parts": [
            {**shot("build/video/x", 90, 10), "name": "fits"},
            {**shot("build/video/x", 90, 20), "name": "too-long"},
            {**shot("build/video/s", 101), "name": "recorded"},
            {**shot("build/video/s", 101, 1), "name": "recorded-too-long"},
            {**shot("build/video/nowhere", 10), "name": "unknown"},
            {"name": "lost-clip", "clip": "a.mp4", "count": 10, "crop": [0, 0, 1, 1]},
            {"name": "cut-later", "clip": "build/video/clips/b.mp4", "count": 10, "crop": [0, 0, 1, 1]},
        ],
    }
    assert cp.check_frames(plan) == [
        f"too-long: frames 20 to 109 of build/video/x, but {where('x.json')} renders 100",
        f"recorded-too-long: frames 1 to 101 of build/video/s, but {where('screens', 's.json')} is sure to record "
        "only 101 (its steps' times)",
        f"unknown: no plan in {where()} renders build/video/nowhere",
        "lost-clip: a.mp4 is missing",
    ]
    (tmp_path / "plan.json").write_text(json.dumps(plan))
    assert cp.main([str(tmp_path / "plan.json"), "--check"]) == 1
    err = capsys.readouterr().err
    assert "too-long" in err and "fits" not in err and not (tmp_path / "build").exists()


def test_compose_check_finds_two_plans_that_render_into_the_same_shot(tmp_path, monkeypatch):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    plans = tmp_path / "tools" / "video" / "plans"
    plans.mkdir(parents=True)
    # a copy that is never rendered, sorted before the real one: which of them made the frames is not known
    (plans / "a-copy.json").write_text(json.dumps({"out": "build/video/x", "frames": 300}))
    (plans / "x.json").write_text(json.dumps({"out": "build/video/x", "frames": 100}))
    (plans / "y.json").write_text(json.dumps({"out": "build/video/y", "frames": 100}))
    where = lambda *p: os.path.join("tools", "video", "plans", *p)  # noqa: E731
    assert cp.renderers()["build/video/x"] == [(300, where("a-copy.json"), True), (100, where("x.json"), True)]
    shot = lambda frames, count: {"frames": frames, "count": count, "crop": [0, 0, 1, 1]}  # noqa: E731
    plan = {"parts": [{**shot("build/video/x", 200), "name": "town"}, {**shot("build/video/y", 50), "name": "fine"}]}
    assert cp.check_frames(plan) == [
        f"town: {where('a-copy.json')} and {where('x.json')} all render build/video/x; which of them made its frames "
        "is not known"
    ]


def test_compose_check_passes_the_plans_of_the_project_page_s_videos():
    for name in ("hero", "terminal-card", "story-template"):
        with open(os.path.join(cp.ROOT, "tools", "video", "plans", f"{name}.json"), encoding="utf-8") as f:
            assert cp.check_frames(json.load(f)) == [], name


def test_story_without_an_overlay_says_so_before_it_builds_anything(tmp_path):
    plan = tmp_path / "short.json"
    plan.write_text(json.dumps({"size": [1280, 720], "parts": []}))
    p = subprocess.run(
        ["sh", os.path.join(cp.ROOT, "tools", "video", "story.sh"), str(plan)], capture_output=True, text=True
    )
    assert p.returncode == 1 and 'no "overlay"' in p.stderr and "build/video/short-text" in p.stderr
    assert "Traceback" not in p.stderr


def test_compose_check_wants_exactly_two_views_of_different_perspectives_for_every_line(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    plans = tmp_path / "tools" / "video" / "plans"
    plans.mkdir(parents=True)
    for name in "abcdef":
        (plans / f"{name}.json").write_text(json.dumps({"out": f"build/video/{name}", "frames": 30}))
    shot = lambda name, view=None, *say: {  # noqa: E731
        "name": name,
        "frames": f"build/video/{name}",
        "count": 30,
        "crop": [0, 0, 1, 1],
        **({"view": view} if view else {}),
        **({"say": [{"text": t} for t in say]} if say else {}),
    }
    good = [
        shot("a", "phone", "A real lab is awesome."),
        shot("b", "phone-ground"),
        shot("c", "ground", "…there are houses."),
        shot("d", "above"),
    ]
    assert cp.lines({"parts": good}) == [
        {"text": "A real lab is awesome.", "shots": [("a", "phone"), ("b", "phone-ground")]},
        {"text": "…there are houses.", "shots": [("c", "ground"), ("d", "above")]},
    ]
    assert cp.check_views({"parts": good}) == []
    # one view, three views, two of the same perspective
    one = cp.check_views({"parts": [*good[:3]]})
    assert len(one) == 1 and "“…there are houses.” has 1 view (c (ground))" in one[0]
    three = cp.check_views({"parts": [*good, shot("e", "page")]})
    assert len(three) == 1 and "has 3 views (c (ground), d (above), e (page))" in three[0]
    same = cp.check_views({"parts": [*good[:3], shot("d", "ground")]})
    assert len(same) == 1 and "two views of the same perspective (c (ground), d (ground))" in same[0]
    # two lines typed in one shot: the first of them has that shot alone
    both = cp.check_views({"parts": [shot("a", "phone", "But what if…", "…there are houses."), shot("b", "above")]})
    assert len(both) == 1 and "“But what if…” has 1 view" in both[0]
    # every shot of a plan with lines says its perspective, and it is one of VIEWS
    untagged = cp.check_views({"parts": [good[0], shot("b"), *good[2:]]})
    assert any(p.startswith("b: no `view`") for p in untagged)
    unknown = cp.check_views({"parts": [good[0], shot("b", "drone"), *good[2:]]})
    assert any(p.startswith('b: `view` is "drone"') for p in unknown)
    # a plan without lines (one camera after another, as the terminal card's) is not asked
    assert cp.check_views({"parts": [shot("a"), shot("b"), shot("c")]}) == []
    # --check says it, and fails
    (tmp_path / "ok.json").write_text(json.dumps({"size": [10, 10], "parts": good}))
    assert cp.main([str(tmp_path / "ok.json"), "--check"]) == 0
    assert "2 lines with two views of different perspectives each" in capsys.readouterr().out
    (tmp_path / "bad.json").write_text(json.dumps({"size": [10, 10], "parts": [*good, shot("e", "page")]}))
    assert cp.main([str(tmp_path / "bad.json"), "--check"]) == 1
    assert "every line gets exactly two" in capsys.readouterr().err


def test_the_plans_of_the_repository_keep_the_rule_of_two_views():
    plans = os.path.join(cp.ROOT, "tools", "video", "plans")
    for name in sorted(os.listdir(plans)):
        if not name.endswith(".json"):
            continue
        with open(os.path.join(plans, name), encoding="utf-8") as f:
            plan = json.load(f)
        if "parts" in plan:
            assert cp.check_views(plan) == [], name


def test_compose_takes_a_crop_in_shares_of_the_frame_so_one_plan_fits_frames_of_any_size(tmp_path, monkeypatch):
    monkeypatch.setattr(cp, "ROOT", str(tmp_path))
    frames_dir(tmp_path / "small", 2, (0, 0, 200))  # 200 x 100
    frames_dir(tmp_path / "large", 2, (0, 0, 200), size=(800, 400))  # the full-size copy of the same picture
    crop = [[0, 0, 1, 1], [0.25, 0.25, 0.75, 0.75]]
    small = cp.Part({"frames": "small", "count": 2, "crop": crop}, (100, 50))
    large = cp.Part({"frames": "large", "count": 2, "crop": crop}, (100, 50))
    assert [list(b) for b in small.box] == [[0, 0, 200, 100], [50, 25, 150, 75]]
    assert [list(b) for b in large.box] == [[0, 0, 800, 400], [200, 100, 600, 300]]
