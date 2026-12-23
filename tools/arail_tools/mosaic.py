"""Join the orthophotos of the linked marker groups into one solid orthophoto (arail-mosaic).

The photo map of the lab (``web/lab-map/data.json``) has an orthophoto for every marker group of the
survey, each in the frame of its group, and the pose of every group in the hall frame. The groups
whose places the survey linked (``approx: false``) are one connected piece of the table. This tool
puts their orthophotos into the frame of a layout and joins them, together with the layout's own
orthophoto (the reference: finer, and in the layout frame already), into one orthophoto for the
flyover::

    arail-mosaic web/lab-map/data.json --reference web/media/ebl-neustadt-ortho.jpg \\
        --bounds -2400 -70 3750 650 --out web/media/ebl-neustadt-linked-ortho.jpg

1. Frame: where the hall frame lies in the layout frame, from features (SIFT) of the groups'
   orthophotos found again in the reference, a similarity (rotation, shift and scale) fitted with
   RANSAC. ``--frame x y deg scale`` gives it instead. With ``--frame-only`` the reference gives the
   frame and the table's colour and nothing else: the result is made of the groups' orthophotos
   alone (when those are the better pictures: without trains, drawn in 3D).
2. Pieces: every orthophoto in the layout frame; the parts the survey did not see (its flat grey)
   are left out.
3. Exposure: each piece's brightness matched to the pieces before it where they overlap (the
   reference first).
4. Seams: for every pixel the piece with the most detail wins (finer pieces, and points farther from
   a piece's edge), with a narrow blend at the seams.
5. The table: only what has the colour of the table is kept, with what lies on it (tracks, trains,
   platforms) and the holes the survey left in it; the rest (the floor, walls, windows and chairs
   the photos show around the table) becomes the flat grey, which the flyover leaves transparent:
   blank space where there is no table. The table is long and straight, so its outline is drawn in
   straight lines along it: its front and back edge, bites into them (a window's glare, a shadow)
   bridged and bumps cut off. The table's colour is the main colour of the reference
   (``--table auto``), or given as a hue (``--table 140``); ``--table none`` keeps everything.
6. Solid: holes and gaps up to ``--close`` mm wide are filled smoothly from their surroundings.
7. The rim sealed: the flyover makes the flat grey transparent by flooding in from the picture's
   border over pixels close to that grey (``clearUncovered`` in ``web/app/flyover.js``). A light grey
   thing that touches the table's rim (a platform, a profile, a marker's paper) would let the flood
   onto the table. Where it would, the outermost pixels of the table are moved out of the grey's
   range; everything behind them stays as it is.

Prints the frame and the ``view.ortho`` entry of the layout (JSON).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from dataclasses import dataclass

import numpy as np

from .aruco import cv2

FORMAT = "arail-lab-map/1"
GREY = (214, 214, 214)  # what the survey did not see (survey.ORTHO_BACKGROUND, BGR)
GREY_TOLERANCE = 8  # JPEG noise around the flat grey
CLEAR_TOLERANCE = (
    10  # the flyover clears what is this close to the border's grey (clearUncovered in web/app/flyover.js)
)
CLEAR_MARGIN = 8  # ... and the table's rim is moved this much farther from it (the JPEG moves colours back a little)
SEAL_PX = 4  # how deep the rim is sealed
# an opening in the table (a gap between two boards) shows the flat grey itself: whole blocks this even, side by side,
OPENING_BLOCK = 8
OPENING_TOLERANCE = 2
OPENING_PX = 400  # at least this large in pixels
OPENING_SHARE = 2e-4  # and as a share of the picture
RAMP_MM = 200.0  # a piece's weight grows from its edge to this far inside
SEAM = 0.04  # width of the blend at a seam, in units of the weight
TABLE_HUE_TOL = 20  # hue within this of the table's (OpenCV units, 2° each) ...
TABLE_SAT_MIN = 36  # ... with at least this saturation (walls and windows are paler) ...
TABLE_VAL_MIN = 32  # ... and brightness (0..255) is table; shadows on it stay in
TABLE_MIN_MM2 = 60_000  # smaller patches of the table's colour are not the table
EDGE_BRIDGE_MM = 500  # the table's edges in straight lines: bites narrower than this are bridged, ...
EDGE_SPUR_MM = 150  # ... bumps narrower than this cut off, ...
EDGE_TOL_MM = 15  # ... and the lines stay within this of the edge
MATCH_PX_PER_MM = 0.27  # scale the features are compared at (that of the photo map's orthophotos)


class MosaicError(Exception):
    pass


@dataclass
class Piece:
    """An orthophoto: its image (BGR) and the map from its pixels to a frame (mm)."""

    name: str
    image: np.ndarray
    to_frame: np.ndarray  # 3x3: pixel (u, v) -> frame (x, y), mm

    @property
    def mm_per_px(self) -> float:
        return float(np.sqrt(abs(np.linalg.det(self.to_frame[:2, :2]))))

    def moved(self, M: np.ndarray) -> Piece:
        """The same piece in another frame (M: 3x3, old frame -> new frame)."""
        return Piece(self.name, self.image, M @ self.to_frame)


def pixels_to_mm(bounds, width: int, height: int) -> np.ndarray:
    """Pixel -> mm of an orthophoto with ``bounds_mm`` (row 0 at ymax, column 0 at xmin)."""
    x0, y0, x1, y1 = (float(v) for v in bounds)
    return np.array([[(x1 - x0) / width, 0, x0], [0, -(y1 - y0) / height, y1], [0, 0, 1]], float)


def similarity(x: float, y: float, deg: float, scale: float = 1.0) -> np.ndarray:
    """3x3: a point of a frame -> the frame it is placed in (rotation, then shift)."""
    c, s = scale * np.cos(np.radians(deg)), scale * np.sin(np.radians(deg))
    return np.array([[c, -s, x], [s, c, y], [0, 0, 1]], float)


def covered(image: np.ndarray) -> np.ndarray:
    """uint8 mask (255) of what the survey saw: not its flat grey, two pixels in from its edge (the
    JPEG fringe of the grey is left out, too)."""
    seen = (np.abs(image.astype(np.int16) - np.array(GREY, np.int16)).max(axis=2) > GREY_TOLERANCE).astype(np.uint8)
    return cv2.erode(seen, np.ones((5, 5), np.uint8)) * 255


def load_groups(data: dict, base: str, ids=None) -> list[Piece]:
    """The orthophotos of the groups of the photo map, in the hall frame (default: the linked groups)."""
    if data.get("format") != FORMAT:
        raise MosaicError(f'not a photo map (expected "format": "{FORMAT}")')
    groups = data.get("groups") or {}
    ids = list(ids) if ids else [g for g, v in groups.items() if v.get("approx") is False and v.get("ortho")]
    out = []
    for gid in ids:
        g = groups.get(gid)
        if not g or not g.get("ortho"):
            raise MosaicError(f"group {gid} has no orthophoto")
        path = os.path.join(base, g["ortho"]["image"])
        img = cv2.imread(path)
        if img is None:
            raise MosaicError(f"cannot read {path}")
        h, w = img.shape[:2]
        out.append(Piece(gid, img, similarity(*g["pose"]) @ pixels_to_mm(g["ortho"]["bounds_mm"], w, h)))
    if not out:
        raise MosaicError("no linked group with an orthophoto")
    return out


def _features(piece: Piece, sift):
    """SIFT keypoints (in the piece's frame, mm) and descriptors, at MATCH_PX_PER_MM."""
    k = min(1.0, MATCH_PX_PER_MM * piece.mm_per_px)
    small = cv2.resize(piece.image, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else piece.image
    grey = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
    mask = cv2.resize(covered(piece.image), (grey.shape[1], grey.shape[0]), interpolation=cv2.INTER_NEAREST)
    kp, desc = sift.detectAndCompute(grey, mask)
    # no features: OpenCV 4 gives no descriptors (None), OpenCV 5 an empty array
    if desc is None or not len(kp):
        return np.zeros((0, 2)), None
    uv = np.array([p.pt for p in kp], float) / k
    xy = (piece.to_frame @ np.column_stack([uv, np.ones(len(uv))]).T).T[:, :2]
    return xy, desc


def register(reference: Piece, pieces: list[Piece], threshold_mm: float = 15.0) -> dict:
    """Where the pieces' frame (the hall) lies in the reference's frame (the layout): a similarity
    from features found in both, fitted with RANSAC. Returns {matrix, x, y, deg, scale, matches,
    inliers, rms_mm}."""
    sift = cv2.SIFT_create(8000)
    ref_xy, ref_desc = _features(reference, sift)
    if ref_desc is None:
        raise MosaicError("no features in the reference orthophoto")
    matcher = cv2.BFMatcher()
    src, dst = [], []
    for p in pieces:
        xy, desc = _features(p, sift)
        if desc is None or len(desc) < 2:
            continue
        for m in matcher.knnMatch(desc, ref_desc, k=2):
            if len(m) == 2 and m[0].distance < 0.75 * m[1].distance:
                src.append(xy[m[0].queryIdx])
                dst.append(ref_xy[m[0].trainIdx])
    if len(src) < 10:
        raise MosaicError(f"only {len(src)} features match the reference: give the frame with --frame")
    src, dst = np.array(src, np.float32), np.array(dst, np.float32)
    A, inl = cv2.estimateAffinePartial2D(
        src, dst, method=cv2.RANSAC, ransacReprojThreshold=threshold_mm, maxIters=20000, confidence=0.999
    )
    ok = inl is not None and A is not None and int(inl.sum()) >= 10
    # both frames are in mm: a fit that shrinks or stretches much matched features that are not the same
    if not ok or not 0.8 < np.hypot(A[0, 0], A[1, 0]) < 1.25:
        raise MosaicError("the pieces do not fit the reference: give the frame with --frame")
    inl = inl[:, 0] > 0
    res = src[inl] @ A[:, :2].T + A[:, 2] - dst[inl]
    M = np.vstack([A, [0, 0, 1]])
    return {
        "matrix": M,
        "x": float(A[0, 2]),
        "y": float(A[1, 2]),
        "deg": float(np.degrees(np.arctan2(A[1, 0], A[0, 0]))),
        "scale": float(np.hypot(A[0, 0], A[1, 0])),
        "matches": len(src),
        "inliers": int(inl.sum()),
        "rms_mm": float(np.sqrt((res**2).sum(axis=1).mean())),
    }


def clear_level(grey=GREY) -> int:
    """The grey the flyover clears around in a picture whose border is ``grey``: that grey rounded as
    ``clearUncovered`` rounds it (to a multiple of 4: 216 for the flat grey 214)."""
    return 4 * int(sum(int(v) for v in grey) / 12 + 0.5)


def border_level(image: np.ndarray) -> int | None:
    """The grey the flyover clears around in this picture, found as ``clearUncovered`` in
    ``web/app/flyover.js`` finds it: the most common neutral grey of the picture's border (its three
    channels within 6 of each other), rounded to a multiple of 4. None where less than a twentieth of
    the border is of one such grey: the flyover clears nothing then."""
    edge = np.concatenate([image[0], image[-1], image[1:-1, 0], image[1:-1, -1]]).astype(np.int32)
    neutral = edge[edge.max(axis=1) - edge.min(axis=1) <= 6]
    if not len(neutral):
        return None
    # (rounded half up, as Math.round does)
    counts = np.bincount((neutral.sum(axis=1) / 12 + 0.5).astype(np.int64))
    k = int(counts.argmax())
    return 4 * k if counts[k] >= 0.05 * len(edge) else None


def cleared(image: np.ndarray, tolerance: int = CLEAR_TOLERANCE) -> np.ndarray:
    """What the flyover leaves transparent in a picture (bool), as ``clearUncovered`` in
    ``web/app/flyover.js`` finds it: the pixels within ``tolerance`` of the border's grey
    (``border_level``: the picture's own border says which) that are reached from the border through
    such pixels; and the openings in the table, whole blocks of OPENING_BLOCK pixels within
    OPENING_TOLERANCE of the mean grey cleared around the table, side by side over a large area
    (OPENING_PX, OPENING_SHARE of the picture), with what they reach."""
    level = border_level(image)
    if level is None:
        return np.zeros(image.shape[:2], bool)
    pixels = image.astype(np.float32)
    near = (np.abs(pixels - level).max(axis=2) <= tolerance).astype(np.uint8)
    _, labels = cv2.connectedComponents(near, connectivity=4)
    border = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    around = np.isin(labels, border[border > 0])
    if not around.any():
        return around
    flat = float(pixels[around].mean())
    k = OPENING_BLOCK
    rows, cols = image.shape[0] // k, image.shape[1] // k
    even = (np.abs(pixels - flat).max(axis=2) <= OPENING_TOLERANCE) & ~around
    blocks = even[: rows * k, : cols * k].reshape(rows, k, cols, k).all(axis=(1, 3))
    _, areas, stats, _ = cv2.connectedComponentsWithStats(blocks.astype(np.uint8), connectivity=4)
    least = max(OPENING_PX, OPENING_SHARE * even.size)
    large = [j for j in range(1, len(stats)) if stats[j, cv2.CC_STAT_AREA] * k * k >= least]
    core = np.isin(areas, large).repeat(k, axis=0).repeat(k, axis=1)
    inside = np.unique(labels[: rows * k, : cols * k][core])
    return around | np.isin(labels, inside[inside > 0])


def seal(image: np.ndarray, table: np.ndarray) -> np.ndarray:
    """The picture with the table's rim sealed against the flyover's flood: where the flood would get
    onto the table (bool mask ``table``; around it the flat grey), the table's outermost SEAL_PX pixels
    are moved out of the grey's range, each the shorter way (darker or brighter). Behind them nothing
    changes: a grey platform keeps its texture. The grey is the one the flyover will find on this
    picture's border (``border_level``); a picture without such a border is cleared nowhere and stays
    as it is."""
    level, reach = border_level(image), CLEAR_TOLERANCE + CLEAR_MARGIN
    if level is None:
        return image
    k = np.ones((3, 3), np.uint8)
    rim = table & (cv2.erode(table.astype(np.uint8), k, iterations=SEAL_PX) == 0)
    out = image.copy()
    for _ in range(3):  # (a rim of several levels of grey: what is behind the first seal is looked at again)
        leak = cleared(out, reach) & rim
        if not leak.any():
            break
        px = out[leak].astype(np.int16)
        up, down = (level + reach + 1) - px.max(axis=1), px.min(axis=1) - (level - reach - 1)
        out[leak] = np.clip(px + np.where(up <= down, up, -down)[:, None], 0, 255).astype(np.uint8)
    return out


def fill_in(image: np.ndarray, known: np.ndarray) -> np.ndarray:
    """A smooth fill of an image's unknown pixels from the known ones (push-pull over an image
    pyramid: each level is filled from the coarser one where it knows little). Returns float32."""
    w = known.astype(np.float32)
    levels = [(image.astype(np.float32) * w[..., None], w)]
    while min(levels[-1][1].shape) > 4:
        a, b = levels[-1]
        levels.append((cv2.pyrDown(a), cv2.pyrDown(b)))
    a, b = levels[-1]
    fill = a.reshape(-1, 3).sum(axis=0) / max(float(b.sum()), 1e-6) * np.ones_like(a)
    for a, b in reversed(levels):
        if fill.shape[:2] != b.shape:
            fill = cv2.pyrUp(fill, dstsize=(b.shape[1], b.shape[0]))
        t = np.clip(b, 0, 1)[..., None]
        fill = a / np.maximum(b, 1e-6)[..., None] * t + fill * (1 - t)
    return fill


def table_hue(image: np.ndarray) -> float:
    """The table's colour: the main hue (degrees) of the saturated pixels the survey saw."""
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    use = (hsv[..., 1] > 40) & (covered(image) > 0)
    if use.sum() < 100:
        raise MosaicError("the reference has no colour to take the table's from: give it with --table")
    hist = np.bincount(hsv[..., 0][use].ravel(), minlength=180).astype(float)
    smooth = np.convolve(np.r_[hist[-6:], hist, hist[:6]], np.ones(13), "valid")
    return 2.0 * float(np.argmax(smooth))


def table_mask(
    image: np.ndarray, known: np.ndarray, holes: np.ndarray, hue_deg: float, mm_per_px: float, close_mm: float
):
    """Where the table is (bool): pixels of its colour, and the survey's holes inside the pieces,
    joined over what lies on it (closing up to ``close_mm``) and filled; small patches left out.
    Its outline is drawn in straight lines along the table (``straight_outline``)."""
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    dh = np.abs((hsv[..., 0].astype(np.int16) - int(round(hue_deg / 2)) + 90) % 180 - 90)
    seed = known & (dh <= TABLE_HUE_TOL) & (hsv[..., 1] >= TABLE_SAT_MIN) & (hsv[..., 2] >= TABLE_VAL_MIN)
    disk = lambda mm: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(3, int(round(mm / mm_per_px)) | 1),) * 2)  # noqa: E731
    seed = cv2.morphologyEx(seed.astype(np.uint8), cv2.MORPH_OPEN, disk(6)) | holes.astype(np.uint8)
    mask = _fill_holes(cv2.morphologyEx(seed, cv2.MORPH_CLOSE, disk(close_mm))) > 0
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    big = [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] * mm_per_px**2 >= TABLE_MIN_MM2]
    straight = np.zeros(mask.shape, np.uint8)
    for i in big:
        cv2.fillPoly(straight, [np.round(straight_outline(labels == i, mm_per_px)).astype(np.int32)], 1)
    return straight > 0


def straight_outline(mask: np.ndarray, mm_per_px: float) -> np.ndarray:
    """The outline of a long table in straight lines (pixels, N x 2): its back and front edge
    along the image's rows, each with the bites narrower than EDGE_BRIDGE_MM bridged and the
    bumps narrower than EDGE_SPUR_MM cut off, then simplified to lines within EDGE_TOL_MM."""
    cols = np.nonzero(mask.any(axis=0))[0]
    u = np.arange(cols[0], cols[-1] + 1)
    rows = np.arange(mask.shape[0])[:, None]
    m = mask[:, u]
    has = m.any(axis=0)
    # the back edge (row 0 is the back) and the front edge of every column; columns without table interpolated
    back = np.where(m, rows, mask.shape[0]).min(axis=0).astype(float)
    front = np.where(m, rows, -1).max(axis=0).astype(float)
    back = np.interp(u, u[has], back[has])
    front = np.interp(u, u[has], front[has])

    def straighten(more_table: np.ndarray) -> np.ndarray:
        """Bumps cut off (opening), then bites bridged (closing), along the table."""
        f = more_table.astype(np.float32)[None, :]
        bumps = np.ones((1, max(1, int(round(EDGE_SPUR_MM / mm_per_px)) | 1)), np.uint8)
        bites = np.ones((1, max(1, int(round(EDGE_BRIDGE_MM / mm_per_px)) | 1)), np.uint8)
        b = cv2.BORDER_REPLICATE
        f = cv2.dilate(cv2.erode(f, bumps, borderType=b), bumps, borderType=b)
        f = cv2.erode(cv2.dilate(f, bites, borderType=b), bites, borderType=b)
        return f[0]

    back, front = -straighten(-back), straighten(front)
    outline = np.vstack([np.column_stack([u, back]), np.column_stack([u, front + 1])[::-1]]).astype(np.float32)
    return cv2.approxPolyDP(outline[:, None, :], EDGE_TOL_MM / mm_per_px, True)[:, 0, :]


def _fill_holes(mask: np.ndarray) -> np.ndarray:
    """The mask with every hole filled (what cannot be reached from the border)."""
    h, w = mask.shape
    pad = np.zeros((h + 2, w + 2), np.uint8)
    pad[1:-1, 1:-1] = mask > 0
    outside = np.zeros((h + 4, w + 4), np.uint8)
    cv2.floodFill(pad, outside, (0, 0), 2)
    return ((pad[1:-1, 1:-1] != 2) * 255).astype(np.uint8)


def compose(
    pieces: list[Piece],
    mm_per_px: float = 2.0,
    close_mm: float = 150.0,
    margin_mm: float = 30.0,
    table_hue_deg: float | None = None,
):
    """Join pieces (all in one frame) into one solid orthophoto; with ``table_hue_deg``, only the table
    (of that colour) is kept. The first piece sets the exposure: it is kept as it is, and every later
    piece is matched to those before it where they overlap. ``run`` puts the layout's own orthophoto
    first; with ``--frame-only`` that one is no piece, and the first group of the photo map sets the
    brightness of the whole picture. Returns (image BGR, bounds_mm [xmin, ymin, xmax, ymax])."""
    # the region they cover
    corners = []
    for p in pieces:
        ys, xs = np.nonzero(covered(p.image))
        if not len(xs):
            continue
        uv = np.array(
            [[xs.min(), ys.min()], [xs.max() + 1, ys.min()], [xs.max() + 1, ys.max() + 1], [xs.min(), ys.max() + 1]]
        )
        corners.append((p.to_frame @ np.column_stack([uv, np.ones(4)]).T).T[:, :2])
    if not corners:
        raise MosaicError("the pieces show nothing")
    c = np.vstack(corners)
    x0, y0 = c.min(axis=0) - margin_mm
    x1, y1 = c.max(axis=0) + margin_mm
    W, H = int(np.ceil((x1 - x0) / mm_per_px)), int(np.ceil((y1 - y0) / mm_per_px))
    to_out = np.linalg.inv(pixels_to_mm([x0, y0, x0 + W * mm_per_px, y1], W, H))
    finest = min(p.mm_per_px for p in pieces)
    warped = []
    holes = np.zeros((H, W), bool)
    for p in pieces:
        img, M = p.image, to_out @ p.to_frame
        shrink = p.mm_per_px / mm_per_px
        if shrink < 0.9:  # anti-aliasing: a finer piece is first scaled down
            img = cv2.resize(img, None, fx=shrink, fy=shrink, interpolation=cv2.INTER_AREA)
            M = M @ np.diag([1 / shrink, 1 / shrink, 1])
        out = cv2.warpAffine(img, M[:2], (W, H), flags=cv2.INTER_LINEAR, borderValue=GREY)
        seen = cv2.warpAffine(covered(img), M[:2], (W, H), flags=cv2.INTER_NEAREST, borderValue=0)
        # (a piece that covers everything has no edge: no distance to it)
        dist = np.minimum(cv2.distanceTransform(seen, cv2.DIST_L2, 5), RAMP_MM / mm_per_px) * mm_per_px
        holes |= (_fill_holes(seen) > 0) & (seen == 0)  # what the survey left grey inside the piece
        score = np.minimum(dist, RAMP_MM) / RAMP_MM * (finest / p.mm_per_px)
        warped.append((p, out.astype(np.float32), seen > 0, score.astype(np.float32)))
    # exposure: each piece matched to those before it where they overlap (the first one is the anchor)
    acc = np.zeros((H, W, 3), np.float32)
    have = np.zeros((H, W), bool)
    for i, (p, img, seen, score) in enumerate(warped):
        both = seen & have
        if i and both.sum() > 500:
            gain = np.median(acc[both], axis=0) / np.maximum(np.median(img[both], axis=0), 1)
            img *= np.clip(gain, 0.8, 1.25)
            warped[i] = (p, img, seen, score)
        new = seen & ~have
        acc[new] = img[new]
        have |= seen
    # seams: the most detail wins, with a narrow blend
    best = np.max([w[3] for w in warped], axis=0)
    total = np.zeros((H, W), np.float32)
    acc[:] = 0
    for _, img, seen, score in warped:
        w = np.where(seen, np.exp((score - best) / SEAM), 0).astype(np.float32)
        acc += img * w[..., None]
        total += w
    union = have
    image = np.empty((H, W, 3), np.uint8)
    image[:] = GREY
    image[union] = np.clip(acc[union] / total[union, None], 0, 255).astype(np.uint8)
    # (a pixel in from the pieces' edges: what their borders blended with the grey is filled, too)
    known = cv2.erode(union.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    if table_hue_deg is not None:
        # only the table: blank space where there is none
        solid = table_mask(image, known, holes & ~known, table_hue_deg, mm_per_px, close_mm)
        if not solid.any():
            raise MosaicError(f"nothing has the table's colour (hue {table_hue_deg:.0f}°): give it with --table")
        solid = solid.astype(np.uint8)
    else:
        # solid: holes and narrow gaps filled from their surroundings
        k = max(3, int(round(close_mm / mm_per_px)) | 1)
        # (beyond the picture there is nothing, so it is closed with a border of nothing as wide as the
        # closing reaches: with the picture's own border, the closing would hold on to it and fill the margin
        # around the pieces, not leave it the flat grey; and a border of nothing given only to the closing
        # would eat into the pieces at their outer edge, where the margin is narrower than the closing)
        pad = k // 2 + 1
        padded = cv2.copyMakeBorder(union.astype(np.uint8) * 255, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=0)
        closed = cv2.morphologyEx(padded, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        solid = _fill_holes(closed[pad:-pad, pad:-pad])
    gaps = (solid > 0) & ~known
    if gaps.any():
        image[gaps] = np.clip(fill_in(image, known)[gaps], 0, 255).astype(np.uint8)
    image[solid == 0] = GREY
    image = seal(image, solid > 0)
    # cropped to the solid table, with a margin of grey
    ys, xs = np.nonzero(solid)
    m = int(round(margin_mm / mm_per_px))
    u0, v0 = max(0, xs.min() - m), max(0, ys.min() - m)
    u1, v1 = min(W, xs.max() + 1 + m), min(H, ys.max() + 1 + m)
    bounds = [x0 + u0 * mm_per_px, y1 - v1 * mm_per_px, x0 + u1 * mm_per_px, y1 - v0 * mm_per_px]
    return image[v0:v1, u0:u1], bounds


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="arail-mosaic", description=__doc__.split("\n\n")[0])
    ap.add_argument("data", help="the photo map (web/lab-map/data.json)")
    ap.add_argument("--reference", required=True, help="the layout's own orthophoto (in the layout frame)")
    ap.add_argument(
        "--bounds", required=True, nargs=4, type=float, metavar=("XMIN", "YMIN", "XMAX", "YMAX"), help="its bounds_mm"
    )
    ap.add_argument("--out", required=True, help="the joined orthophoto (JPEG)")
    ap.add_argument("--groups", help="groups to join, e.g. S01,S02 (default: the linked ones, approx: false)")
    ap.add_argument(
        "--frame",
        nargs=4,
        type=float,
        metavar=("X", "Y", "DEG", "SCALE"),
        help="the hall frame in the layout frame (instead of matching features)",
    )
    ap.add_argument(
        "--frame-only",
        action="store_true",
        help="the reference only gives the frame and the table's colour; the result is made of the groups alone",
    )
    ap.add_argument("--res", type=float, default=2.0, help="mm per pixel of the result (default 2)")
    ap.add_argument("--close", type=float, default=150.0, help="gaps up to this wide are filled (mm, default 150)")
    ap.add_argument(
        "--table",
        default="auto",
        help="the table's colour: auto (the reference's main colour), a hue in degrees, or none (keep everything)",
    )
    ap.add_argument("--image", help="the image's URL in the layout (default: the file name)")
    ap.add_argument("--quality", type=int, default=85, help="JPEG quality (default 85)")
    return ap


def run(args, log) -> dict:
    with open(args.data, encoding="utf-8") as f:
        data = json.load(f)
    groups = load_groups(
        data, os.path.dirname(os.path.abspath(args.data)), args.groups.split(",") if args.groups else None
    )
    ref_img = cv2.imread(args.reference)
    if ref_img is None:
        raise MosaicError(f"cannot read {args.reference}")
    reference = Piece("reference", ref_img, pixels_to_mm(args.bounds, ref_img.shape[1], ref_img.shape[0]))
    if args.frame:
        frame = {
            "matrix": similarity(*args.frame),
            "x": args.frame[0],
            "y": args.frame[1],
            "deg": args.frame[2],
            "scale": args.frame[3],
        }
    else:
        frame = register(reference, groups)
        log(f"frame: {frame['inliers']} of {frame['matches']} features fit, rms {frame['rms_mm']:.1f} mm")
    if args.table == "none":
        hue = None
    elif args.table == "auto":
        hue = table_hue(reference.image)
    else:
        try:
            hue = float(args.table) % 360
        except ValueError as exc:
            raise MosaicError(f"--table must be auto, none or a hue in degrees, not {args.table!r}") from exc
    if hue is not None:
        log(f"table: hue {hue:.0f}°")
    pieces = ([] if args.frame_only else [reference]) + [g.moved(frame["matrix"]) for g in groups]
    image, bounds = compose(pieces, args.res, args.close, table_hue_deg=hue)
    if not cv2.imwrite(args.out, image, [cv2.IMWRITE_JPEG_QUALITY, args.quality]):
        raise MosaicError(f"cannot write {args.out}")
    # what the flyover would clear ON the table in the file as written (the JPEG moves colours): outside the
    # table is the exact flat grey, from the border inwards
    flat = (image == np.array(GREY, np.uint8)).all(axis=2).astype(np.uint8)
    _, labels = cv2.connectedComponents(flat, connectivity=4)
    border = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    outside = np.isin(labels, border[border > 0])
    fringe = cv2.dilate(outside.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    lost = int((cleared(cv2.imread(args.out)) & ~fringe).sum())
    log(f"the flyover would clear {lost} px of the table ({100 * lost / max(1, int((~outside).sum())):.3f} %)")
    made_of = ", ".join(g.name for g in groups) + ("" if args.frame_only else " and the reference")
    log(f"{args.out}: {image.shape[1]} x {image.shape[0]} px, {made_of}")
    out = {
        "frame": {k: round(float(frame[k]), 5 if k == "scale" else 2) for k in ("x", "y", "deg", "scale")},
        "groups": [g.name for g in groups],
        "reference": "frame only" if args.frame_only else "joined",
        "table_hue_deg": None if hue is None else round(hue),
        "table_cleared_px": lost,
        "ortho": {"image": args.image or os.path.basename(args.out), "bounds_mm": [round(float(v), 1) for v in bounds]},
    }
    for k in ("inliers", "rms_mm"):
        if k in frame:
            out["frame"][k] = round(float(frame[k]), 1)
    return out


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    log = lambda *a: print(*a, file=sys.stderr, flush=True)  # noqa: E731
    try:
        print(json.dumps(run(args, log), indent=1))
    except MosaicError as exc:
        raise SystemExit(f"arail-mosaic: {exc}") from exc
    return 0


if __name__ == "__main__":
    sys.exit(main())
