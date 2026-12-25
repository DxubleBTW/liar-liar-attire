"""Fits the recording of the app to the voice. uv run --with pillow python app-cut.py <take folder>"""
import json, pathlib, shutil, sys
from PIL import Image

take, out = pathlib.Path(sys.argv[1]), pathlib.Path("public/app")
d = json.loads((take / "frames.json").read_text())
frames, mark = d["frames"], dict(d["marks"])
done = mark["verdicts"]
# Seconds after the scene starts, and the second of the take that shows then. Only the wait runs faster.
STOPS = [(0, 0), (3.85, 0.3), (4.25, mark["Fern Print Top"]), (4.95, mark["Everyday Tee, Ochre"]), (5.6, mark["Boxy Block Tee"]), (6.45, mark["start"]), (6.75, mark["run page"] + 0.45), (7.75, done - 0.05), (8.8, done + 1)]
FPS, LONG = 30, STOPS[-1][0]
out.mkdir(parents=True, exist_ok=True)
for old in out.glob("*.jpg"): old.unlink()
n = round(LONG * FPS)
for i in range(n):
    t = i / FPS
    k = max(j for j in range(len(STOPS) - 1) if STOPS[j][0] <= t)
    (a, p), (b, q) = STOPS[k], STOPS[k + 1]
    want = p + (q - p) * (t - a) / (b - a)
    f = min(frames, key=lambda x: abs(x[1] - want))[0]
    Image.open(take / f).crop((0, 0, 1280, 735)).save(out / f"{i:04d}.jpg", quality=93)
(out / "app.json").write_text(json.dumps({"count": n}))
print(n, "pictures")
