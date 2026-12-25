"""Takes everything but the shirt out of a real Clothsy picture, so that the film shows the cloth and nobody who wears it.
uv run --with opencv-python-headless --with numpy python cutout.py
Writes public/real/clothsy.jpg (made by Clothsy, saved in ../assets/replay) and public/real/shop.jpg (the product photo that was sent).
The shirt itself is not changed. Only the skin around it is covered with the color of the wall."""
import cv2, numpy as np, pathlib
OUT = pathlib.Path("public/real"); OUT.mkdir(parents=True, exist_ok=True)
MADE = "../assets/replay/fc24e5e1275e794168a2d4dee1edaddee47150521394f9c99a9aaccfd6f9f290.jpg"
SENT = "../assets/garments/harbor-stripe-tee.png"
WIDE, HIGH, GROW = 1560, 1080, 4


def crop(img, x, y, w):
    h = round(w * HIGH / WIDE)
    return img[y : y + h, x : x + w]


img = cv2.imread(MADE)
x0, y0, w0 = 272, 234, 484
big = cv2.resize(crop(img, x0, y0, w0), None, fx=GROW, fy=GROW, interpolation=cv2.INTER_LANCZOS4)
b, g, r = [c.astype(np.int32) for c in cv2.split(cv2.bilateralFilter(big, 9, 22, 7))]
h, w = b.shape
P = lambda pts: np.array([[(x - x0) * GROW, (y - y0) * GROW] for x, y in pts], np.int32)
area = lambda pts: cv2.fillPoly(np.zeros((h, w), np.uint8), [P(pts)], 1)
navy = b - r > 26
# The neck and the hair: all that is above the band.
neck = area([(438, 180), (586, 180), (586, 262), (560, 284), (512, 290), (464, 284), (438, 262)])
top = np.zeros((h, w), np.uint8)
edge = {x: c[0] for x in range(w) if len(c := np.flatnonzero(neck[:, x] & navy[:, x]))}
xs = np.array(sorted(edge)); ys = cv2.GaussianBlur(np.array([[edge[x] for x in xs]], np.float32), (0, 0), 11)[0]
for x, y in zip(xs, ys): top[: int(y) + 6, x] = 1
top &= area([(441, 100), (583, 100), (583, 300), (441, 300)])
# The arms: skin below the sleeves.
arms = (area([(272, 440), (398, 470), (380, 640), (272, 640)]) | area([(756, 440), (626, 470), (650, 640), (756, 640)])) & ((r - b > 26) & (r > 60) | ((r + g + b < 260) & (r >= b - 4))).astype(np.uint8)
arms = cv2.morphologyEx(arms, cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))
n, lab, stat, _ = cv2.connectedComponentsWithStats(arms)
arms = np.isin(lab, [i for i in range(1, n) if stat[i, 4] > 9000]).astype(np.uint8)
under = area([(272, 463), (302, 462), (335, 467), (384, 475), (384, 482), (376, 527), (370, 580), (272, 580)]) | area([(756, 474), (713, 473), (675, 475), (634, 479), (631, 486), (636, 531), (641, 580), (756, 580)])
gone = cv2.dilate(arms, np.ones((9, 9), np.uint8)) | top | under
soft = cv2.GaussianBlur(gone.astype(np.float32), (0, 0), 1.8)[..., None]
# The wall behind, as if nobody stood there.
wall = ((abs(r - g) < 6) & (b - r > -2) & (b - r < 14) & (r > 205) & (r < 236)).astype(np.float32) * (1 - cv2.dilate(gone, np.ones((25, 25), np.uint8)))
sm = lambda a: cv2.resize(cv2.GaussianBlur(cv2.resize(a, (w // 8, h // 8), interpolation=cv2.INTER_AREA), (0, 0), 45), (w, h), interpolation=cv2.INTER_CUBIC)
back = np.dstack([sm(big[..., c].astype(np.float32) * wall) / np.maximum(sm(wall), 1e-4) for c in range(3)])
done = np.clip(big * (1 - soft) + back * soft, 0, 255).astype(np.uint8)
cv2.imwrite(str(OUT / "clothsy.jpg"), cv2.resize(done, (WIDE, HIGH), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 93])
shop = crop(cv2.imread(SENT), 8, 20, 1024)
cv2.imwrite(str(OUT / "shop.jpg"), cv2.resize(shop, (WIDE, HIGH), interpolation=cv2.INTER_CUBIC), [cv2.IMWRITE_JPEG_QUALITY, 93])
