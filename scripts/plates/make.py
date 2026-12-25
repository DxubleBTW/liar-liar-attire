"""
Turns a photo of a blank T-shirt into a "plate": for every pixel of the shirt, which point of the flat garment drawing sits
there and how much light falls on it. src/sim/wear.ts then prints any garment onto the photo, with the photo's own folds.
Usage: python scripts/plates/make.py [name ...]   (needs numpy, scipy and pillow)
"""
import json
import struct
import sys
import zlib
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import splu

HERE = Path(__file__).parent
OUT = Path("assets/plates")
MARKS = json.loads((HERE / "landmarks.json").read_text(encoding="utf-8"))
CENTER, WIDTH = 650, 1300
INSET = 4

# ------------------------------------------------------------------ the flat drawing (src/core/shirt/shapes.ts)
def curve(a, c, b, n=60):
    t = np.linspace(0, 1, n)[:, None]
    a, b, c = map(np.asarray, (a, b, c))
    return (1 - t) ** 2 * a + 2 * t * (1 - t) * c + t * t * b

def flip(line):
    return np.stack([WIDTH - line[:, 0], line[:, 1]], 1)

DRAWN = {
    "neck": curve([526, 92 + INSET], [650, 294 + INSET], [774, 92 + INSET]),
    "collar": curve([500, 96 + INSET], [650, 344], [800, 96 + INSET]),
    "slope": curve([774, 92 + INSET], [822, 102 + INSET], [872, 122 + INSET]),
    "sleeve": curve([872, 122 + INSET], [988, 163 + INSET], [1221, 393]),
    "cuff": curve([1221, 393], [1164, 464], [1106, 531]),
    "under": curve([1106, 531], [1064, 486], [1040, 440]),
    "side": curve([1040 - INSET, 440], [1034 - INSET, 850], [1040 - INSET, 1329]),
    "seam": curve([872, 122 + INSET], [978, 270], [1040 - INSET, 440]),
    "hem": np.stack([np.linspace(1040 - INSET, 260 + INSET, 60), np.full(60, 1329.0)], 1),
}

def along(line, t):
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
    d /= d[-1]
    return np.stack([np.interp(t, d, line[:, 0]), np.interp(t, d, line[:, 1])], 1)

# ------------------------------------------------------------------ masks
def inside(points, shape):
    from PIL import ImageDraw
    im = Image.new("L", (shape[1], shape[0]))
    ImageDraw.Draw(im).polygon([tuple(map(float, p)) for p in points], fill=1)
    return np.asarray(im).astype(bool)

def biggest(mask):
    lab, n = nd.label(mask)
    if n == 0:
        raise SystemExit("Nothing left of the mask")
    return lab == 1 + np.argmax(nd.sum(mask, lab, range(1, n + 1)))

def key_blue(rgb):
    """1 on the shirt and the hanger, 0 on the blue backdrop, in between on their edges."""
    r, g, b = [rgb[..., i].astype(float) for i in range(3)]
    return np.clip(1 - (b - np.maximum(r, g) - 18) / 95, 0, 1)

def key_grey(rgb, m):
    """The grey shirt of a person in front of a pale wall: a hard mask, a little too small rather than too big."""
    r, g, b = [rgb[..., i].astype(float) for i in range(3)]
    top, low = np.maximum(np.maximum(r, g), b), np.minimum(np.minimum(r, g), b)
    near = np.array([m["neck"][0], m["neck"][1], m["neck"][2], [m["shoulder"][1][0] + 4, m["shoulder"][1][1] - 26], [m["cuffTop"][1][0] + 40, m["cuffTop"][1][1] - 90], [m["cuffTop"][1][0] + 14, m["cuffTop"][1][1] + 14],
                     [m["cuffBottom"][1][0] + 4, m["cuffBottom"][1][1] + 6], [m["hem"][2][0] + 26, m["hem"][2][1] - 60], [m["hem"][2][0] + 12, m["hem"][2][1] + 5], [m["hem"][1][0], m["hem"][1][1] + 14], [m["hem"][0][0] - 12, m["hem"][0][1] + 5],
                     [m["hem"][0][0] - 26, m["hem"][0][1] - 60], [m["cuffBottom"][0][0] - 4, m["cuffBottom"][0][1] + 6], [m["cuffTop"][0][0] - 14, m["cuffTop"][0][1] + 14], [m["cuffTop"][0][0] - 40, m["cuffTop"][0][1] - 90], [m["shoulder"][0][0] - 4, m["shoulder"][0][1] - 26]])
    x0, y0 = int(m["collar"][1][0]), int(m["collar"][1][1])
    cloth = np.median(top[y0 + 60:y0 + 260, x0 - 90:x0 + 90])
    wall = np.median(top[40:200, 30:200])
    smooth = nd.gaussian_filter(top, 1.0)
    tee = inside(near, r.shape) & (nd.gaussian_filter(top - low, 1.0) < 26) & (smooth < cloth + 0.62 * (wall - cloth)) & (top > 34)
    # Trousers are darker than any fold of the shirt.
    ys = np.arange(r.shape[0])[:, None]
    hx, hy = m["hem"][1]
    trousers = np.percentile(top[hy + 24:hy + 70, hx - 90:hx + 90], 60)
    last = np.percentile(top[hy - 44:hy - 12, hx - 90:hx + 90], 30)
    tee &= ~((smooth < trousers + 0.5 * (last - trousers)) & (ys > m["hem"][0][1] - 14))
    # Just above the hem everything is shirt, however dark its folds are.
    hem = quad(*m["hem"])
    band = np.concatenate([hem[6:-6] - [0, 5], hem[6:-6][::-1] - [0, 46]])
    tee |= inside(band, r.shape) & inside(near, r.shape)
    ball = np.hypot(*np.mgrid[-4:5, -4:5]) <= 4.2
    tee = nd.binary_opening(nd.binary_fill_holes(nd.binary_closing(tee, iterations=2)), ball)
    return nd.binary_fill_holes(biggest(tee))

def matte(rgb, hard):
    """How much of each edge pixel is shirt, and what is behind it, from the colors just inside and just outside."""
    rgb = rgb.astype(float)
    sure, out = nd.binary_erosion(hard, iterations=3), ~nd.binary_dilation(hard, iterations=3)
    calm = nd.gaussian_filter(rgb, (0.8, 0.8, 0))
    front, back = extend(calm, sure), extend(calm, out)
    d = front - back
    a = np.clip(((rgb - back) * d).sum(2) / np.maximum((d * d).sum(2), 60), 0, 1)
    a = np.where(sure, 1, np.where(out, 0, a))
    a = np.clip((nd.gaussian_filter(a, 1.0) - 0.06) / 0.86, 0, 1)
    return a, back

def folds(light, size):
    """The light on the cloth without the speckle of its yarn: smooth where it is smooth, sharp where it folds."""
    def box(a, r): return nd.uniform_filter(a, 2 * r + 1, mode="nearest")
    r, eps = max(2, round(5 * size)), 0.0035
    guide = nd.gaussian_filter(light, 1.3 * size)
    mean = box(guide, r)
    var = np.maximum(box(guide * guide, r) - mean * mean, 0)
    k = var / (var + eps)
    return box(k, r) * guide + box(mean * (1 - k), r)

# ------------------------------------------------------------------ outline of a region, in order
def trace(mask):
    pad = np.pad(mask, 1)
    y, x = np.argwhere(pad)[0]
    ring = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]
    start, at, back, out = (y, x), (y, x), 6, []
    while True:
        out.append(at)
        for k in range(1, 9):
            d = (back + k) % 8
            n = (at[0] + ring[d][0], at[1] + ring[d][1])
            if pad[n]:
                back = (d + 4) % 8
                at = n
                break
        if at == start and len(out) > 2:
            break
        if len(out) > 60000:
            raise SystemExit("Lost the outline")
    line = np.array(out)[:, ::-1] - 1
    area = np.sum(line[:, 0] * np.roll(line[:, 1], -1) - np.roll(line[:, 0], -1) * line[:, 1])
    return line if area > 0 else line[::-1]  # clockwise on screen

def pin(mask, corners, targets):
    """Boundary pixels and the drawing points they hold. corners and targets run clockwise."""
    line = trace(mask)
    at = [int(np.argmin(np.hypot(line[:, 0] - cx, line[:, 1] - cy))) for cx, cy in corners]
    pts, vals = [], []
    for i, target in enumerate(targets):
        a, b = at[i], at[(i + 1) % len(at)]
        if b <= a:
            b += len(line)
        part = line[np.arange(a, b) % len(line)]
        d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(part, axis=0).T))]) if len(part) > 1 else np.zeros(1)
        pts.append(part)
        vals.append(along(target, d / max(d[-1], 1e-6)))
    return np.concatenate(pts), np.concatenate(vals)

def spread(mask, pts, vals):
    """The smoothest map inside the region that keeps the pinned pixels (Laplace's equation)."""
    ids = -np.ones(mask.shape, int)
    ys, xs = np.nonzero(mask)
    ids[ys, xs] = np.arange(len(ys))
    fixed = np.zeros(len(ys), bool)
    known = np.zeros((len(ys), 2))
    k = ids[pts[:, 1], pts[:, 0]]
    good = k >= 0
    known[k[good]] = vals[good]
    fixed[k[good]] = True
    rows, cols, data = [np.arange(len(ys))], [np.arange(len(ys))], []
    count = np.zeros(len(ys))
    for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0)):
        yy, xx = np.clip(ys + dy, 0, mask.shape[0] - 1), np.clip(xs + dx, 0, mask.shape[1] - 1)
        n = np.where(((yy != ys) | (xx != xs)), ids[yy, xx], -1)
        ok = (n >= 0) & ~fixed
        rows.append(np.nonzero(ok)[0]); cols.append(n[ok]); count += ok
    diag = np.where(fixed, 1.0, np.maximum(count, 1))
    data = np.concatenate([diag] + [-np.ones(len(r)) for r in rows[1:]])
    lu = splu(coo_matrix((data, (np.concatenate(rows), np.concatenate(cols)))).tocsc())
    out = np.full(mask.shape + (2,), np.nan)
    out[ys, xs] = np.stack([lu.solve(np.where(fixed, known[:, i], 0.0)) for i in (0, 1)], 1)
    return out

def quad(p, m, q, n=80):
    """A curve through three points."""
    p, m, q = map(np.asarray, (p, m, q))
    return curve(p, 2 * m - (p + q) / 2, q, n)

def nearest(line, c):
    return int(np.argmin(np.hypot(line[:, 0] - c[0], line[:, 1] - c[1])))

ROWS_FROM = 268

def level(torso, p, kind, s):
    """Rows of the drawing run straight across the chest and sag a little towards the hem, as they do on a body."""
    h, w = torso.shape
    ys, xs = np.nonzero(torso)
    first, last = ys.min(), ys.max()
    left = np.array([xs[ys == y].min() if (ys == y).any() else np.nan for y in range(h)])
    right = np.array([xs[ys == y].max() if (ys == y).any() else np.nan for y in range(h)])
    pit = int(p["armpit"][:, 1].max())
    chest = slice(pit + int(6 * s), pit + int(40 * s))
    wide = np.nanmedian(right[chest] - left[chest]) / 2 + 0.5
    mid = (left + right) / 2
    mid[:pit] = np.nanmedian(mid[chest]); mid[last - 3:] = np.nanmedian(mid[last - 40:last - 10])
    mid = nd.gaussian_filter1d(np.nan_to_num(mid, nan=np.nanmedian(mid[chest])), 30 * s)
    half = (right - left) / 2 + 0.5
    half[:pit] = wide; half[last - 6:] = np.nanmedian(half[last - 40:last - 10])
    half = nd.gaussian_filter1d(np.nan_to_num(half, nan=wide), 14 * s)
    # Loose cloth does not shrink where the body does. The rest of it goes round the side.
    if kind == "flat":
        half[:], mid[:] = wide, np.median(mid[chest])
    else:
        half = np.maximum(half, 0.45 * half + 0.55 * wide)
    y, x = np.mgrid[0:h, 0:w].astype(float)
    side = (x + 0.5 - mid[:, None]) / half[:, None]
    collar_low, hem_low = p["collar"][1][1], (p["hem"][1][1] or np.nanmax(ys))
    hem_side = (p["hem"][0][1] + p["hem"][2][1]) / 2
    drop = np.clip((y - pit) / (hem_low - pit), 0, 1.2) * max(hem_low - hem_side, 0) * np.clip(side, -1, 1) ** 2
    gy = np.minimum(222 + (y + 0.5 + drop - collar_low) / (hem_low - collar_low) * (1329 - 222), 1328)
    turn = {"worn": 0.3, "hung": 0.1, "flat": 0}[kind] * np.clip((y - pit + 60 * s) / (140 * s), 0, 1)
    one = np.clip(side, -1, 1)
    gx = CENTER + 386 * ((1 - turn) * side + turn * np.arcsin(one) / (np.pi / 2))
    return np.stack([gx, gy], 2)

def extend(uv, mask):
    i = nd.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    return uv[i[0], i[1]]

# ------------------------------------------------------------------ one plate
def build(name, m):
    photo = Image.open(m["photo"]).convert("RGB")
    size, s = photo.size, 1
    full = np.asarray(photo)
    if m["kind"] == "worn":
        alpha_full, back_full = matte(full, key_grey(full, m))
        hem = quad(*m["hem"])
        sure = inside(np.concatenate([hem[4:-4] - [0, 7], hem[4:-4][::-1] - [0, 44]]), alpha_full.shape)
        alpha_full = np.maximum(alpha_full, nd.gaussian_filter(sure.astype(float), 1.0))
        alpha, back = alpha_full, back_full
        hanger = np.zeros_like(alpha)
    else:
        a = key_blue(full)
        lum = full.max(2)
        dark = nd.binary_dilation((lum < 96) & (a > 0.5), iterations=2) & (np.arange(full.shape[0])[:, None] < m["neck"][0][1] + 14)
        if m["kind"] == "flat":
            dark[:] = False
        hanger = np.where(dark, a, 0)
        alpha = np.where(dark, 0, a)
    img = full.astype(float)
    p = {k: (np.array(v, float) * s if v is not None else None) for k, v in m.items() if k not in ("photo", "kind", "frame")}
    tee = biggest(alpha > 0.5)
    ys, xs = np.nonzero(tee)
    if p["hem"] is None:
        low = ys > ys.max() - 0.25 * (ys.max() - ys.min())
        l = np.argmin((xs - ys * 1.0)[low]); r = np.argmax((xs + ys * 1.0)[low])
        p["hem"] = np.array([[xs[low][l], ys[low][l]], [0, 0], [xs[low][r], ys[low][r]]], float)
    h, w = tee.shape
    alpha = np.where(nd.binary_dilation(tee, iterations=4), alpha, 0)
    neck = quad(*p["neck"])
    hole = tee & inside(np.concatenate([neck, [[p["neck"][2][0], 0], [p["neck"][0][0], 0]]]), tee.shape)
    front = tee & ~hole

    work = 1 if m["kind"] == "worn" else 0.5
    def small(mask):
        return mask if work == 1 else np.asarray(Image.fromarray(mask).resize((int(w * work), int(h * work)), Image.NEAREST))
    uv = np.zeros((h, w, 2))
    part = np.zeros((h, w), np.uint8)
    arm_masks = []
    for side in (0, 1):
        o = -1 if side == 0 else 1
        seam = quad(p["shoulder"][side], p["seam"][side], p["armpit"][side])
        reach = 400 * s
        around = np.concatenate([seam, [p["cuffBottom"][side] + [0, 2]], [p["cuffTop"][side] + [o * 3, 3]], [p["cuffTop"][side] + [o * reach, 0]], [p["shoulder"][side] + [o * reach, -reach]], [p["shoulder"][side] + [0, -30]]])
        sleeve = biggest(front & inside(around, front.shape))
        arm_masks.append(sleeve)
        S = small(sleeve)
        S = biggest(nd.binary_opening(S))
        corners = [p["shoulder"][side], p["cuffTop"][side], p["cuffBottom"][side], p["armpit"][side]]
        targets = [DRAWN["sleeve"], DRAWN["cuff"], DRAWN["under"], DRAWN["seam"][::-1]]
        if side == 0:  # clockwise on the left runs the other way
            corners = [corners[0], corners[3], corners[2], corners[1]]
            targets = [flip(DRAWN["seam"]), flip(DRAWN["under"][::-1]), flip(DRAWN["cuff"][::-1]), flip(DRAWN["sleeve"][::-1])]
        pts, vals = pin(S, [c * work for c in corners], targets)
        got = extend(spread(S, pts, vals), S)
        if work != 1:
            got = np.stack([np.asarray(Image.fromarray(got[..., i].astype(np.float32)).resize((w, h), Image.BILINEAR)) for i in (0, 1)], 2)
        uv[sleeve] = got[sleeve]
        part[sleeve] = 2 + side
    torso = biggest(front & ~arm_masks[0] & ~arm_masks[1])
    got = level(torso, p, m["kind"], s)
    # Around the collar the print bends with the neckline. A little below it, rows run straight.
    chest_line = got[..., 1] > ROWS_FROM
    top = small(torso & ~chest_line)
    top = biggest(top)
    edge = top & nd.binary_dilation(small(torso & chest_line), iterations=1)
    ey, ex = np.nonzero(edge)
    half = got[(ey / work).astype(int), (ex / work).astype(int)]
    T = top
    corners = [p["neck"][0], p["neck"][2], p["shoulder"][1], p["shoulder"][0]]
    line = trace(T)
    keep = [nearest(line, c * work) for c in corners]
    pts = [np.stack([ex, ey], 1)]
    vals = [half]
    for i, target in ((0, DRAWN["neck"]), (1, DRAWN["slope"]), (3, flip(DRAWN["slope"][::-1]))):
        x, y = keep[i], keep[(i + 1) % 4]
        if y <= x:
            y += len(line)
        q = line[np.arange(x, y) % len(line)]
        d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(q, axis=0).T))])
        pts.append(q); vals.append(along(target, d / max(d[-1], 1e-6)))
    c = quad(*p["collar"], n=400) * work
    t = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))])
    pts.append(np.round(c[8:-8]).astype(int)); vals.append(along(DRAWN["collar"], t[8:-8] / t[-1]))
    near_neck = extend(spread(T, np.concatenate(pts), np.concatenate(vals)), T)
    if work != 1:
        near_neck = np.stack([np.asarray(Image.fromarray(near_neck[..., i].astype(np.float32)).resize((w, h), Image.BILINEAR)) for i in (0, 1)], 2)
    got = np.where(chest_line[..., None], got, near_neck)
    uv[torso] = got[torso]
    part[torso] = 1
    part[hole] = 4

    # ---- light
    linear = np.where(img / 255 <= 0.04045, img / 255 / 12.92, ((img / 255 + 0.055) / 1.055) ** 2.4)
    lum = linear @ [0.2126, 0.7152, 0.0722]
    chest = (part == 1) & (uv[..., 1] > 330) & (np.abs(uv[..., 0] - CENTER) < 260)
    filled = part > 0
    if m["kind"] == "worn":
        # These shirts were dark. On pale cloth the same folds are softer, because the cloth lights itself.
        solid = nd.binary_erosion(alpha > 0.98, iterations=1) & filled
        raw = nd.gaussian_filter(lum, 1.2)
        lum = extend(lum[..., None], solid)[..., 0]
        lum = folds(lum / np.percentile(lum[chest], 72), 1)
        shade = 0.95 * lum ** 0.85
        over = shade > 0.9
        shade[over] = 0.9 + 0.1 * np.tanh((shade[over] - 0.9) / 0.1)
        # Under the arm the cloth is really dark.
        yy, xx = np.mgrid[0:h, 0:w]
        for pit in p["armpit"]:
            near_pit = np.exp(-((xx - pit[0]) ** 2 + (yy - pit[1] - 14 * s) ** 2) / (2 * (26 * s) ** 2))
            dark = np.minimum(shade, 0.1 + 0.9 * (raw / np.percentile(raw[chest], 72)) ** 0.85)
            shade = shade * (1 - near_pit) + dark * near_pit
        rng = np.random.default_rng(7)
        shade *= 1 + nd.gaussian_filter(rng.normal(0, 1, shade.shape), 0.6) * 0.012
    else:
        shade = lum / np.percentile(lum[chest], 88)
        shade = extend(shade[..., None], nd.binary_erosion(filled, iterations=2))[..., 0]
    # A print follows the small folds: shift it a little towards the dark side of each one.
    soft = nd.gaussian_filter(np.where(filled, shade, 1), 5 * size[0] / 768)
    gy, gx = np.gradient(soft)
    push = {"worn": 70, "hung": 150, "flat": 0}[m["kind"]] * size[0] / 768
    fade = np.clip(nd.distance_transform_edt(part == 1) / 24, 0, 1)
    uv[..., 0] += np.clip(gx * push, -6, 6) * fade
    uv[..., 1] += np.clip(gy * push, -6, 6) * fade
    # The inside of the back has the color of the collar.
    uv[hole] = [CENTER, 214]
    uv = extend(uv, filled)
    parts = extend(part[..., None], filled)[..., 0]
    parts[alpha <= 0.004] = 0

    # ---- what is behind the shirt
    behind = None
    if m["kind"] == "worn":
        gone = nd.binary_dilation(alpha > 0.004, iterations=1)
        deep = np.clip(nd.distance_transform_edt(alpha > 0.5) / 8, 0, 1)[..., None]
        behind = back * (1 - deep) + nd.gaussian_filter(back, (6, 6, 0)) * deep
        behind = waist(behind, img, part, p, gone)
        below = (np.arange(h)[:, None] > p["hem"][:, 1].min()) & (np.arange(h)[:, None] < p["hem"][:, 1].max() + 44)
        q = np.where((gone | below)[..., None], behind, img)
        # From the neck down. A garment check needs nobody's face.
        x, y, fw, fh = m["frame"]
        cut = np.s_[y:y + fh, x:x + fw]
        Image.fromarray(np.clip(q[cut], 0, 255).astype(np.uint8)).save(OUT / f"{name}.jpg", quality=92, subsampling=0)
        Image.fromarray(full[cut]).save(OUT / f"{name}-photo.jpg", quality=90)
        size, parts, alpha, uv, shade = (fw, fh), parts[cut], alpha[cut], uv[cut], shade[cut]
    save(name, size, parts, alpha, uv, shade)
    if m["kind"] == "hung":
        Image.fromarray((np.clip(hanger, 0, 1) * 255).astype(np.uint8)).save(OUT / f"{name}-hanger.png")
    print(name, size, "parts", [int((parts == k).sum()) for k in range(5)], "drawing", uv[parts == 1].min(0).round(), uv[parts == 1].max(0).round())

def waist(behind, img, part, p, gone):
    """Trousers that go on above the hem, for a try-on that wrongly cuts a shirt short."""
    out = np.where(gone[..., None], behind, img)
    h, w = part.shape
    hem = int(p["hem"][:, 1].max())
    top = int(p["armpit"][:, 1].max() + 0.25 * (hem - p["armpit"][:, 1].max()))
    row, end = hem + 7, hem + 44
    dark = nd.gaussian_filter(img.max(2), 1)[row] < 80
    mid = int(p["hem"][1][0])
    left, right = mid, mid
    while dark[left - 1]: left -= 1
    while dark[right + 1]: right += 1
    cloth = nd.gaussian_filter(img[end - 8:end + 14].mean(0), (2, 0))
    cloth[left:right] = 0.45 * cloth[left:right] + 0.55 * np.median(cloth[left:right], axis=0)
    rng = np.random.default_rng(3)
    grain = nd.gaussian_filter(rng.normal(0, 1, (h, w)), 0.7) * 2.2
    ends = np.array([[xs[0], xs[-1]] if len(xs := np.nonzero(part[y] == 1)[0]) else [left, right] for y in range(top - 40, end)], float)
    ends = nd.gaussian_filter1d(ends, 9, axis=0, mode="nearest")[40:]
    for y in range(top, end):
        a, b = ends[y - top]
        k = np.clip((row - y) / 60, 0, 1)
        k = k * k * (3 - 2 * k)
        inset = 0.035 * (b - a)
        l = left * (1 - k) + (a + inset) * k
        r = right * (1 - k) + (b - inset) * k
        x = np.arange(w)
        cover = np.clip(np.minimum(x + 0.5 - l, r - x + 0.5), 0, 1) * np.maximum(gone[y], y > hem) * np.clip((end - y) / 28, 0, 1)
        src = np.clip(left + (x - l) / max(r - l, 1) * (right - left), 0, w - 1)
        tone = np.stack([np.interp(src, np.arange(w), cloth[:, c]) for c in range(3)], 1) + grain[y][:, None]
        out[y] = out[y] * (1 - cover[:, None]) + tone * cover[:, None]
    return out

def save(name, size, parts, alpha, uv, shade):
    w, h = size
    on = parts > 0
    u = np.where(on, np.clip(np.round(uv[..., 0] * 16), 0, 65535), 0).astype(np.uint16)
    v = np.where(on, np.clip(np.round(uv[..., 1] * 16), 0, 65535), 0).astype(np.uint16)
    sh = np.where(on, np.clip(np.round(shade * 128), 0, 255), 0).astype(np.uint8)
    al = np.clip(np.round(alpha * 255), 0, 255).astype(np.uint8) * on
    def delta(a):
        d = a.copy(); d[:, 1:] = a[:, 1:] - a[:, :-1]
        return d
    planes = [parts.astype(np.uint8), al.astype(np.uint8), delta(sh)]
    for a in (u, v):
        d = delta(a)
        planes += [(d & 255).astype(np.uint8), (d >> 8).astype(np.uint8)]
    body = b"".join(a.tobytes() for a in planes)
    co = zlib.compressobj(9, zlib.DEFLATED, -15)
    (OUT / f"{name}.plate").write_bytes(b"PLT1" + struct.pack("<HH", w, h) + co.compress(body) + co.flush())

OUT.mkdir(parents=True, exist_ok=True)
if __name__ == "__main__":
    from multiprocessing import Pool
    with Pool(4) as pool:
        pool.starmap(build, [(name, MARKS[name]) for name in sys.argv[1:] or MARKS], chunksize=1)
