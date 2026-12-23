"""Joining orthophotos (arail-mosaic): the frame found from features, seams, holes filled, the command."""

import json
import os

import numpy as np
import pytest

cv2 = pytest.importorskip("cv2")
from arail_tools import mosaic as mo  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
GREY = np.array(mo.GREY, np.uint8)
# the "table": 4000 x 1200 mm at 2 mm/px in the hall frame, origin at its lower left
TABLE = (0.0, 0.0, 4000.0, 1200.0)
MM = 2.0


def texture(seed=1):
    """A table with detail everywhere (features to match): smooth colour blobs and small squares."""
    rng = np.random.default_rng(seed)
    w, h = int(TABLE[2] / MM), int(TABLE[3] / MM)
    base = cv2.resize(rng.integers(40, 220, (12, 40, 3), dtype=np.uint8), (w, h), interpolation=cv2.INTER_CUBIC)
    for _ in range(900):
        x, y, s = int(rng.integers(0, w - 12)), int(rng.integers(0, h - 12)), int(rng.integers(3, 12))
        base[y : y + s, x : x + s] = rng.integers(0, 255, 3)
    return base


def cut(img, box_mm, hole=None):
    """A piece of the table (bounds in hall mm), the rest grey; a grey disc (hole: centre, radius mm)."""
    x0, y0, x1, y1 = box_mm
    piece = img[int((TABLE[3] - y1) / MM) : int((TABLE[3] - y0) / MM), int(x0 / MM) : int(x1 / MM)].copy()
    if hole:
        (cx, cy), r = hole
        cv2.circle(piece, (int((cx - x0) / MM), int((y1 - cy) / MM)), int(r / MM), mo.GREY, -1)
    return piece


def test_pieces_join_into_a_solid_orthophoto_in_the_layout_frame():
    img = texture()
    # two groups of the hall frame overlapping by 400 mm, one with a hole; a reference in another frame
    a = mo.Piece(
        "A", cut(img, (0, 0, 2400, 1200), hole=((1000, 600), 60)), mo.pixels_to_mm((0, 0, 2400, 1200), 1200, 600)
    )
    b = mo.Piece("B", cut(img, (2000, 0, 4000, 1200)), mo.pixels_to_mm((2000, 0, 4000, 1200), 1000, 600))
    hall_in_layout = mo.similarity(-1500.0, 40.0, 0.6)
    ref_img = cut(img, (500, 100, 3000, 1100))
    ref_hall = mo.pixels_to_mm((500, 100, 3000, 1100), ref_img.shape[1], ref_img.shape[0])
    reference = mo.Piece("ref", ref_img, hall_in_layout @ ref_hall)
    frame = mo.register(reference, [a, b])
    assert frame["inliers"] >= 30
    assert abs(frame["x"] + 1500) < 6 and abs(frame["y"] - 40) < 6 and abs(frame["deg"] - 0.6) < 0.2
    assert abs(frame["scale"] - 1) < 0.005
    image, bounds = mo.compose(
        [reference, a.moved(frame["matrix"]), b.moved(frame["matrix"])], mm_per_px=MM, close_mm=100
    )
    # the joined table: no grey inside, and the hole filled; grey only in the margin around it
    to_px = np.linalg.inv(mo.pixels_to_mm(bounds, image.shape[1], image.shape[0]))
    inner = np.array([[100, 100], [3900, 100], [3900, 1100], [100, 1100]], float)
    uv = (to_px @ hall_in_layout @ np.column_stack([inner, np.ones(4)]).T).T[:, :2].astype(np.int32)
    mask = np.zeros(image.shape[:2], np.uint8)
    cv2.fillPoly(mask, [uv], 1)
    grey = (np.abs(image.astype(int) - GREY.astype(int)).max(axis=2) <= 3) & (mask > 0)
    assert grey.sum() == 0
    # the picture is the table's: compared with the texture moved into the layout frame
    truth = cv2.warpAffine(
        img,
        (to_px @ hall_in_layout @ mo.pixels_to_mm(TABLE, img.shape[1], img.shape[0]))[:2],
        (image.shape[1], image.shape[0]),
    )
    diff = np.abs(image.astype(int) - truth.astype(int)).mean(axis=2)[mask > 0]
    assert np.median(diff) < 12
    # bounds: the table in the layout frame, with the margin
    corners = (hall_in_layout @ np.array([[0, 0, 1], [4000, 1200, 1], [0, 1200, 1], [4000, 0, 1]], float).T).T
    assert bounds[0] < corners[:, 0].min() and bounds[2] > corners[:, 0].max()
    assert bounds[1] < corners[:, 1].min() and bounds[3] > corners[:, 1].max()


def test_a_solid_picture_keeps_what_lies_at_the_pieces_outer_edge():
    """With --table none the margin stays grey, but the closing must not eat into the pieces from there: beyond
    the picture there is nothing, and a wide closing (150 mm: far more than the 30 mm margin) reaches past it."""
    img = texture()
    a = mo.Piece("A", cut(img, (0, 0, 2400, 1200)), mo.pixels_to_mm((0, 0, 2400, 1200), 1200, 600))
    b = mo.Piece("B", cut(img, (2000, 0, 4000, 1200)), mo.pixels_to_mm((2000, 0, 4000, 1200), 1000, 600))
    image, bounds = mo.compose([a, b], mm_per_px=MM, close_mm=150)
    to_px = np.linalg.inv(mo.pixels_to_mm(bounds, image.shape[1], image.shape[0]))

    def grey_in(box):
        x0, y0, x1, y1 = box
        (u0, v0, _), (u1, v1, _) = (to_px @ np.array([[x0, y1, 1], [x1, y0, 1]], float).T).T.round().astype(int)
        part = image[v0:v1, u0:u1].astype(int)
        return (np.abs(part - GREY.astype(int)).max(axis=2) <= 3).mean()

    # 4 to 10 mm inside each of the four outer edges, and the corners: the table's, not grey
    for box in [(4, 4, 10, 1196), (3990, 4, 3996, 1196), (4, 4, 3996, 10), (4, 1190, 3996, 1196), (4, 4, 40, 40)]:
        assert grey_in(box) < 0.02, box
    # and outside, the margin: grey
    assert grey_in((-25, 100, -8, 1100)) > 0.98 and grey_in((4008, 100, 4025, 1100)) > 0.98


def test_only_the_table_is_kept_in_straight_lines():
    """A teal table on a brown floor, a wall behind it, glare biting into its edge: the floor and the
    wall become the flat grey, the bite is bridged, the edges are straight lines."""
    w, h = 1500, 500  # 3000 x 1000 mm at 2 mm/px
    img = np.zeros((h, w, 3), np.uint8)
    img[:] = (40, 70, 120)  # the floor (BGR, brown)
    img[:60] = (150, 150, 145)  # a pale wall at the back
    table = (slice(100, 400), slice(100, 1400))  # 2600 x 600 mm
    img[table] = (160, 165, 60)  # teal (hue about 180°)
    for y in range(140, 380, 40):
        img[y : y + 8, 100:1400] = (40, 40, 40)  # tracks
    img[100:160, 600:700] = (245, 245, 245)  # glare at the back edge, 200 mm wide
    img[350:400, 1000:1040] = (40, 70, 120)  # a 80 mm notch of floor colour into the front edge
    rng = np.random.default_rng(3)
    img = np.clip(img.astype(int) + rng.integers(-6, 7, img.shape), 0, 255).astype(np.uint8)
    piece = mo.Piece("p", img, mo.pixels_to_mm((0, 0, w * MM, h * MM), w, h))
    hue = mo.table_hue(img[100:400, 100:1400])
    assert abs(hue - 180) < 10
    out, bounds = mo.compose([piece], mm_per_px=MM, table_hue_deg=hue, margin_mm=0)
    to_px = np.linalg.inv(mo.pixels_to_mm(bounds, out.shape[1], out.shape[0]))
    grey = np.abs(out.astype(int) - GREY.astype(int)).max(axis=2) <= 3

    def px(x, y):
        u, v, _ = to_px @ [x, y, 1]
        return int(v), int(u)

    # the floor and the wall are blank, the table is not
    assert out.shape[0] * MM < 700 and out.shape[1] * MM < 2700  # cropped to the table
    assert not grey[px(1500, 600)] and not grey[px(250, 300)]
    # the glare is bridged (the table's white is kept), and so is the notch
    assert not grey[px(1300, 750)] and (out[px(1300, 750)] > 200).all()
    assert not grey[px(2040, 220)]
    # straight edges: the table's back and front rows are the same along it
    rows = [np.nonzero(~grey[:, u])[0] for u in range(10, out.shape[1] - 10, 50)]
    assert max(r[0] for r in rows) - min(r[0] for r in rows) <= 8
    assert max(r[-1] for r in rows) - min(r[-1] for r in rows) <= 8


def test_fill_in_is_smooth_and_keeps_what_is_known():
    img = np.zeros((64, 64, 3), np.uint8)
    img[:, :32] = (200, 0, 0)
    img[:, 32:] = (0, 0, 200)
    known = np.ones((64, 64), bool)
    known[20:44, 20:44] = False
    out = mo.fill_in(img, known)
    assert np.allclose(out[known], img[known], atol=1)
    row = out[32, 20:44, 0]
    assert row[0] > row[-1] and np.all(np.diff(row) <= 1)  # from the red side to the blue one, without steps back


def test_the_command_joins_the_linked_groups_of_the_photo_map(tmp_path):
    out = tmp_path / "linked.jpg"
    data = os.path.join(ROOT, "web/lab-map/data.json")
    ref = os.path.join(ROOT, "web/media/ebl-neustadt-ortho.jpg")
    args = mo.build_parser().parse_args(
        [
            data,
            "--reference",
            ref,
            "--bounds",
            "-2400",
            "-70",
            "3750",
            "650",
            "--out",
            str(out),
            "--res",
            "6",
            "--image",
            "x.jpg",
        ]
    )
    result = mo.run(args, lambda *a: None)
    assert result["groups"] == ["S01", "S02", "S03", "S04", "S10"]  # the linked ones (approx: false)
    assert 120 < result["table_hue_deg"] < 160  # the lab's mint green tables
    assert (
        result["frame"]["rms_mm"] < 15 and abs(result["frame"]["deg"]) < 2 and abs(result["frame"]["scale"] - 1) < 0.03
    )
    # the layout's Bf Neustadt and Waldhof south beside it
    x0, _, x1, _ = result["ortho"]["bounds_mm"]
    assert x0 < -2400 and x1 > 10000
    assert result["ortho"]["image"] == "x.jpg" and cv2.imread(str(out)) is not None


def test_frame_only_keeps_the_reference_out_of_the_picture(tmp_path, monkeypatch):
    """The reference may be the worse picture (trains on it): then it only says where the hall frame lies.
    The picture the command writes is sealed: the flyover would clear nothing of its table."""
    img = texture()
    # a light grey thing at the table's back rim (a platform): a grey the survey saw (more than 8 from its flat
    # 214), and one the flyover clears (within 10 of the border's 216)
    rng = np.random.default_rng(7)
    img[0:60, 300:900] = (224 + rng.integers(-1, 2, (60, 600, 1))).astype(np.uint8)
    os.makedirs(tmp_path / "ortho")
    cv2.imwrite(str(tmp_path / "ortho/A.png"), cut(img, (0, 0, 2400, 1200)))
    cv2.imwrite(str(tmp_path / "ortho/B.png"), cut(img, (2000, 0, 4000, 1200)))

    def group(name, bounds):
        return {
            "pose": [0, 0, 0],
            "approx": False,
            "ortho": {"image": f"ortho/{name}.png", "bounds_mm": bounds},
        }

    data = {
        "format": mo.FORMAT,
        "groups": {
            "A": group("A", [0, 0, 2400, 1200]),
            "B": group("B", [2000, 0, 4000, 1200]),
        },
    }
    (tmp_path / "data.json").write_text(json.dumps(data))
    # the reference: the same table, finer (so it wins where it is joined), with a "train" (a red bar) on it,
    # in a frame of its own
    ref = cv2.resize(
        cut(img, (500, 100, 3000, 1100)),
        None,
        fx=2,
        fy=2,
        interpolation=cv2.INTER_CUBIC,
    )
    cv2.rectangle(ref, (600, 400), (1800, 520), (0, 0, 255), -1)
    cv2.imwrite(str(tmp_path / "ref.png"), ref)

    def join(*more):
        out = tmp_path / "out.png"
        args = [
            str(tmp_path / "data.json"),
            "--reference",
            str(tmp_path / "ref.png"),
            "--bounds",
            "-1000",
            "140",
            "1500",
            "1140",
        ]
        result = mo.run(
            mo.build_parser().parse_args([*args, "--out", str(out), "--table", "none", *more]),
            lambda *a: None,
        )
        picture = cv2.imread(str(out))
        red = (picture[..., 2] > 200) & (picture[..., 0] < 60) & (picture[..., 1] < 60)
        return result, cv2.erode(red.astype(np.uint8), np.ones((9, 9), np.uint8)).sum()

    joined, train = join()
    assert joined["reference"] == "joined" and train > 10000  # as before: the reference is part of the picture
    alone, left = join("--frame-only")
    assert alone["reference"] == "frame only" and left < train / 100  # (the texture has a few red squares of its own)
    # the frame is found all the same, and the picture covers the two groups
    assert abs(alone["frame"]["x"] + 1500) < 5 and abs(alone["frame"]["y"] - 40) < 5
    x0, _, x1, _ = alone["ortho"]["bounds_mm"]
    assert x0 < -1450 and x1 > 2450
    # sealed, joined or not: the flood stops at the grey thing's rim
    assert joined["table_cleared_px"] == 0 and alone["table_cleared_px"] == 0
    # (and the figure would say so if the command left the seal out: the flood takes the grey thing)
    monkeypatch.setattr(mo, "seal", lambda image, table: image)
    unsealed, _ = join("--frame-only")
    assert unsealed["table_cleared_px"] > 5000


def test_the_flyover_does_not_flood_onto_the_table_through_a_grey_thing_at_its_rim():
    """The flyover clears the flat grey from the border inwards, over pixels within 10 of the border's grey (216
    for 214: `clearUncovered`). A platform of such a grey that reaches the table's rim would be cleared with it."""
    assert mo.clear_level() == 216
    assert mo.clear_level((200, 200, 200)) == 200 and mo.clear_level((203, 203, 203)) == 204
    table_img = texture()[:600, :1300].copy()
    rng = np.random.default_rng(5)
    rim_platform = (slice(0, 120), slice(300, 900))  # reaches the back rim of the table; grey 214 +- 5, textured
    inner_platform = (slice(250, 350), slice(300, 900))  # the same grey, inside the table
    for where in (rim_platform, inner_platform):
        table_img[where] = (214 + rng.integers(-5, 6, (where[0].stop - where[0].start, 600, 1))).astype(np.uint8)
    v, u = 40, 50  # the table's upper left corner in the picture; around it the flat grey
    unsealed = np.full((680, 1400, 3), GREY, np.uint8)
    unsealed[v : v + 600, u : u + 1300] = table_img
    table = np.zeros(unsealed.shape[:2], bool)
    table[v : v + 600, u : u + 1300] = True
    # the grey cleared around is read from the picture's border, as the flyover reads it
    assert mo.border_level(unsealed) == mo.clear_level() == 216
    # without the seal the flood takes the platform at the rim
    assert mo.cleared(unsealed)[v + 10 : v + 110, u + 310 : u + 890].mean() > 0.5
    picture = mo.seal(unsealed, table)
    as_jpeg = cv2.imdecode(cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 85])[1], 1)
    for name, image in (("as sealed", picture), ("as a JPEG", as_jpeg)):
        gone = mo.cleared(image)
        assert gone[0, 0] and gone[-1, -1], name  # around the table: cleared, as it must be
        # of the platform at the rim nothing is cleared behind the seal, and nothing of the one inside
        assert gone[v + mo.SEAL_PX + 2 : v + 120, u + 300 : u + 900].sum() == 0, name
        assert gone[v + 250 : v + 350, u + 300 : u + 900].sum() == 0, name
    # only the rim changed: behind the seal the grey is as it was, its texture too
    changed = (picture != unsealed).any(axis=2)
    assert (
        changed.any()
        and not changed[v + mo.SEAL_PX : v + 600 - mo.SEAL_PX, u + mo.SEAL_PX : u + 1300 - mo.SEAL_PX].any()
    )
    assert not changed[~table].any()


def test_an_opening_in_the_table_is_cleared_and_a_grey_thing_on_it_is_not():
    """A gap between two boards of the table shows the flat grey but has no way to the picture's border: the
    flyover clears it when it is large and even (``clearUncovered``)."""
    rng = np.random.default_rng(7)
    picture = np.full((400, 900, 3), GREY, np.uint8)
    picture[40:360, 50:850] = (90, 150, 70)
    picture[100:140, 200:500] = GREY  # an opening
    picture[200:215, 200:215] = GREY  # a small label of that very grey: 225 px
    picture[250:320, 200:500] = (214 + rng.integers(-5, 6, (70, 300, 1))).astype(np.uint8)  # a platform
    as_jpeg = cv2.imdecode(cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 85])[1], 1)
    for name, image in (("as made", picture), ("as a JPEG", as_jpeg)):
        gone = mo.cleared(image)
        assert gone[0, 0] and gone[-1, -1], name
        assert gone[104:136, 204:496].all(), name
        assert not gone[196:219, 196:219].any() and not gone[246:324, 196:504].any(), name
        assert not gone[44:96, 54:846].any(), name  # and the table round it stays


def test_the_seal_follows_the_grey_of_the_picture_s_own_border():
    """Seal and flood are measured against the grey the flyover will find on the border of the picture it is
    given, not against a constant: another background, and both follow it."""
    rng = np.random.default_rng(3)
    picture = np.full((300, 500, 3), 180, np.uint8)  # a darker background than the survey's
    table = np.zeros(picture.shape[:2], bool)
    table[40:260, 50:450] = True
    picture[table] = texture()[:220, :400][..., :3].reshape(-1, 3)
    picture[40:100, 150:350] = (182 + rng.integers(-3, 4, (60, 200, 1))).astype(np.uint8)  # of that grey, at the rim
    assert mo.border_level(picture) == 180
    assert mo.cleared(picture)[50:95, 160:340].mean() > 0.5  # the flood takes it
    sealed = mo.seal(picture, table)
    gone = mo.cleared(sealed)
    assert gone[0, 0] and gone[40 + mo.SEAL_PX + 2 : 100, 150:350].sum() == 0
    # a border of no one grey (a photo to its edges): nothing is cleared, nothing sealed
    photo = texture()[:300, :500].copy()
    assert mo.border_level(photo) is None
    assert not mo.cleared(photo).any()
    assert mo.seal(photo, table) is photo
    # a border that is coloured, not grey: the same
    blue = np.full((60, 80, 3), (200, 120, 40), np.uint8)
    assert mo.border_level(blue) is None


def test_the_layout_uses_the_joined_orthophoto():
    with open(os.path.join(ROOT, "web/layouts/ebl-neustadt.json"), encoding="utf-8") as f:
        layout = json.load(f)
    o = layout["view"]["ortho"]
    assert o["image"] == "../media/ebl-neustadt-linked-ortho.jpg"
    img = cv2.imread(os.path.join(ROOT, "web/layouts", o["image"]))
    x0, y0, x1, y1 = o["bounds_mm"]
    assert abs((x1 - x0) / img.shape[1] - (y1 - y0) / img.shape[0]) < 0.01  # square pixels
    # only the table: its corners (the lab's floor and walls) are the flat grey the flyover leaves blank
    for v, u in [(0, 0), (0, -1), (-1, 0), (-1, -1)]:
        assert (np.abs(img[v, u].astype(int) - GREY.astype(int)) <= 8).all()


def test_register_refuses_a_fit_that_is_no_similarity():
    """The container train's close-up and the coarse orthophoto of its marker group share no
    features that agree: refused, rather than a frame shrunk to a point."""
    with open(os.path.join(ROOT, "web/lab-map/data.json"), encoding="utf-8") as f:
        groups = mo.load_groups(json.load(f), os.path.join(ROOT, "web/lab-map"), ["S12"])
    img = cv2.imread(os.path.join(ROOT, "web/media/ebl-container-train-ortho.jpg"))
    train = mo.Piece("train", img, mo.pixels_to_mm((-950, -30, 1310, 1100), img.shape[1], img.shape[0]))
    with pytest.raises(mo.MosaicError, match="do not fit"):
        mo.register(train, groups)


def test_errors_are_explained(tmp_path):
    with pytest.raises(mo.MosaicError, match="not a photo map"):
        mo.load_groups({"format": "x"}, str(tmp_path))
    with pytest.raises(mo.MosaicError, match="no linked group"):
        mo.load_groups({"format": mo.FORMAT, "groups": {"S1": {"approx": True, "ortho": {}}}}, str(tmp_path))
    blank = mo.Piece("blank", np.full((100, 100, 3), 214, np.uint8), mo.pixels_to_mm((0, 0, 100, 100), 100, 100))
    with pytest.raises(mo.MosaicError):
        mo.register(blank, [blank])
