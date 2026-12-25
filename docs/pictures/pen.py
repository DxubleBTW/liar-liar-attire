"""A pen for diagrams that look drawn: every line is a thin shape that wobbles a little, from a fixed seed.

    from pen import Sheet, render, INK, BLUE, ORANGE, GREEN, YELLOW, GRAY, PENCIL

    def flow(p):
        p.title("A takeaway", "One plain line under it.")
        p.card(62, 230, 300, 160, "First", "what happens")
        p.arrow(372, 310, 440, 310)

    render({"flow": flow}, "out")            # writes out/flow.png, 3000 x 2000, and prints layout problems

Standard library only. Needs Chrome, Edge or Chromium to turn the drawing into a PNG.
"""
import json
import math
import random
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from html import escape, unescape
from pathlib import Path

INK, PENCIL, BLUE, ORANGE, GREEN, YELLOW = "#22252b", "#b9bec6", "#1f6fd0", "#f47230", "#00b894", "#f2a600"
GRAY, FADED = "#6c727c", "#8b919b"
FONT = "Segoe Print, Bradley Hand, Comic Neue, cursive"  # the first one comes with Windows, the second with macOS
W, H = 1500, 1000
BROWSERS = [r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "google-chrome", "chromium", "chromium-browser", "microsoft-edge"]

# Runs in the page: finds text that leaves the canvas, is wider than its box, or sits on other text.
CHECK = """<pre id=r></pre><script>document.fonts.ready.then(()=>{const o=[],t=[...document.querySelectorAll('text')].filter(e=>e.textContent.trim()).map(e=>({s:e.textContent,b:e.getBoundingClientRect(),f:+e.dataset.fit}));
t.forEach((a,i)=>{const b=a.b;if(b.left<20||b.right>%d-20||b.top<0||b.bottom>%d)o.push('off the page: '+a.s);if(a.f&&b.width>a.f)o.push('too wide by '+Math.round(b.width-a.f)+': '+a.s);
t.slice(i+1).forEach(c=>{const w=Math.min(b.right,c.b.right)-Math.max(b.left,c.b.left),q=(z,d)=>z.top+z.height*d,h=Math.min(q(b,.75),q(c.b,.75))-Math.max(q(b,.25),q(c.b,.25));if(w>4&&h>2)o.push('overlap: '+a.s+' / '+c.s)})});
document.getElementById('r').textContent='CHECK'+JSON.stringify(o)+'END'})</script>"""


def poly(pts):
    return "M" + "L".join(f"{x:.2f} {y:.2f}" for x, y in pts) + "Z"


class Pen:
    def __init__(self, seed, w=5.0, amp=2.2):
        self.r, self.w, self.amp, self.out = random.Random(seed), w, amp, []

    def noise(self, n, every):
        """n smooth values around 0, with a new random target every few points."""
        k = max(2, n // every + 2)
        t = [self.r.uniform(-1, 1) for _ in range(k + 1)]
        res = []
        for i in range(n):
            a, f = divmod(i / every, 1)
            f = (1 - math.cos(math.pi * f)) / 2
            a = min(int(a), k - 1)
            res.append(t[a] * (1 - f) + t[a + 1] * f)
        return res

    def stroke(self, pts, colour=INK, w=None, amp=None, opacity=.95):
        """A pen line: a thin closed shape whose width and position drift."""
        w, amp = w or self.w, self.amp if amp is None else amp
        step, dense = max(1.5, w), []
        for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
            n = max(1, int(math.dist((x1, y1), (x2, y2)) / step))
            dense += [(x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n) for i in range(n)]
        dense.append(pts[-1])
        n = len(dense)
        dx, dy, dw = self.noise(n, 11), self.noise(n, 11), self.noise(n, 6)
        p = [(x + amp * a, y + amp * b) for (x, y), a, b in zip(dense, dx, dy)]
        left, right = [], []
        for i, (x, y) in enumerate(p):
            (xa, ya), (xb, yb) = p[max(0, i - 1)], p[min(n - 1, i + 1)]
            d = math.hypot(xb - xa, yb - ya) or 1
            h = w / 2 * (1 + .28 * dw[i]) * min(1, .55 + .25 * min(i, n - 1 - i))
            left.append((x - (yb - ya) / d * h, y + (xb - xa) / d * h))
            right.append((x + (yb - ya) / d * h, y - (xb - xa) / d * h))
        self.out.append(f'<path d="{poly(left + right[::-1])}" fill="{colour}" opacity="{opacity}" stroke="{colour}" stroke-width="{w * .12:.2f}" stroke-linejoin="round"/>')

    def line(self, x1, y1, x2, y2, colour=INK, **k):
        d = math.dist((x1, y1), (x2, y2))
        bow = self.r.uniform(-.012, .012) * d
        over = self.r.uniform(0, .5) * (k.get("w") or self.w)
        ux, uy = (x2 - x1) / (d or 1), (y2 - y1) / (d or 1)
        self.stroke([(x1 - ux * over, y1 - uy * over), ((x1 + x2) / 2 - uy * bow, (y1 + y2) / 2 + ux * bow), (x2 + ux * over, y2 + uy * over)], colour, **k)

    def outline(self, pts, colour=INK, corners=True, **k):
        if corners:
            for a, b in zip(pts, pts[1:] + pts[:1]):
                self.line(*a, *b, colour, **k)
        else:
            extra = max(2, len(pts) // 18)
            self.stroke(pts + pts[:extra], colour, **k)

    def round(self, cx, cy, rx, ry=None, n=48):
        ry, a0, e = ry or rx, self.r.uniform(0, 6.28), self.r.uniform(-.02, .02)
        return [(cx + rx * (1 + e) * math.cos(a0 + 2 * math.pi * i / n), cy + ry * (1 - e) * math.sin(a0 + 2 * math.pi * i / n)) for i in range(n)]

    def circle(self, cx, cy, r, colour=INK, ry=None, **k):
        self.outline(self.round(cx, cy, r, ry), colour, corners=False, **k)

    def blob(self, cx, cy, r, colour=INK, opacity=1):
        pts = [(cx + r * self.r.uniform(.86, 1.12) * math.cos(a), cy + r * self.r.uniform(.86, 1.12) * math.sin(a)) for a in (2 * math.pi * i / 9 for i in range(9))]
        mid = [((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) for a, b in zip(pts, pts[1:] + pts[:1])]
        d = f"M{mid[-1][0]:.2f} {mid[-1][1]:.2f}" + "".join(f"Q{p[0]:.2f} {p[1]:.2f} {m[0]:.2f} {m[1]:.2f}" for p, m in zip(pts, mid))
        self.out.append(f'<path d="{d}Z" fill="{colour}" opacity="{opacity}"/>')

    def hatch(self, pts, colour, gap=11, angle=-50, w=None, opacity=.6):
        """Pencil shading: slanted strokes cut off at the edge of the shape."""
        a = math.radians(angle + self.r.uniform(-4, 4))
        c, s = math.cos(a), math.sin(a)
        q = [(x * c + y * s, -x * s + y * c) for x, y in pts]
        v, end = min(p[1] for p in q) + gap * .6, max(p[1] for p in q)
        while v < end:
            xs = sorted(x1 + (v - y1) / (y2 - y1) * (x2 - x1) for (x1, y1), (x2, y2) in zip(q, q[1:] + q[:1]) if (y1 > v) != (y2 > v))
            for x1, x2 in zip(xs[::2], xs[1::2]):
                x1, x2 = x1 + self.r.uniform(0, gap * .25), x2 - self.r.uniform(0, gap * .25)
                if x2 - x1 > gap * .25:
                    self.stroke([(x1 * c - v * s, x1 * s + v * c), (x2 * c - v * s, x2 * s + v * c)], colour, w=w or self.w * .8, amp=self.amp * .5, opacity=opacity)
            v += gap * self.r.uniform(.8, 1.2)

    def box(self, x, y, bw, bh, colour=INK, r=0, **k):
        if r:
            pts = [(cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))) for cx, cy, a0 in
                   ((x + bw - r, y + r, -90), (x + bw - r, y + bh - r, 0), (x + r, y + bh - r, 90), (x + r, y + r, 180)) for a in range(a0, a0 + 91, 15)]
            self.outline(pts, colour, corners=False, **k)
        else:
            pts = [(x, y), (x + bw, y), (x + bw, y + bh), (x, y + bh)]
            self.outline(pts, colour, **k)
        return pts

    def arrow(self, x1, y1, x2, y2, colour=INK, head=26, **k):
        self.line(x1, y1, x2, y2, colour, **k)
        a = math.atan2(y2 - y1, x2 - x1)
        for t in (2.6, -2.6):
            self.line(x2, y2, x2 + head * math.cos(a + t), y2 + head * math.sin(a + t), colour, **k)

    # --- the cast -------------------------------------------------------------------------------
    def face(self, cx, cy, s, colour=PENCIL, w=None):
        w = w or self.w
        self.box(cx - s * .5, cy - s * .36, s, s * .76, colour, r=s * .2, w=w, amp=s * .025)
        self.line(cx, cy - s * .38, cx + self.r.uniform(-.05, .05) * s, cy - s * .62, colour, w=w, amp=s * .01)
        for d in (-.2, .2):
            self.blob(cx + d * s, cy - s * .04, s * .065, colour)
        self.line(cx - s * .13, cy + s * .2, cx + s * .13, cy + s * (.2 + self.r.uniform(-.05, .05)), colour, w=w, amp=s * .015)

    def robot(self, x, y, s, shade=PENCIL, pose="calm"):
        """A robot about 280 x 330 units times s, with its top left corner at x, y."""
        P = lambda a, b: (x + a * s, y + b * s)
        k = dict(w=self.w)
        self.line(*P(140, 62), *P(138, 34), **k)
        self.blob(*P(138, 24), 12 * s, YELLOW)
        self.circle(*P(138, 24), 13 * s, **k)
        body = self.box(*P(72, 192), 136 * s, 90 * s, r=18 * s, w=.01)
        self.out.pop()
        self.hatch(body, shade, gap=self.w * 2.1, opacity=.75)
        self.box(*P(72, 192), 136 * s, 90 * s, r=18 * s, **k)
        self.box(*P(54, 64), 172 * s, 114 * s, r=32 * s, **k)
        for e in (106, 174):
            self.blob(*P(e, 112), 11 * s)
        mouth = {"calm": [(122, 148), (158, 147)], "proud": [(112, 140), (124, 156), (140, 161), (156, 156), (169, 139)]}["proud" if pose == "proud" else "calm"]
        self.stroke([P(*m) for m in mouth], amp=1, **k)
        arms = {"calm": ([(72, 212), (48, 230), (46, 260)], [(208, 212), (233, 230), (234, 260)]), "proud": ([(72, 218), (46, 196), (36, 150)], [(208, 218), (236, 194), (246, 150)]),
                "hold": ([(72, 218), (52, 238), (76, 252)], [(208, 214), (244, 206), (268, 180)])}
        for a in arms["calm" if pose == "calm" else pose]:
            self.stroke([P(*q) for q in a], **k)
        for leg in (113, 167):
            self.line(*P(leg, 283), *P(leg, 314), **k)

    def page(self, x, y, w, h, colour=INK, lines=6, mark=None):
        f = w * .2
        self.stroke([(x, y), (x + w - f, y), (x + w, y + f), (x + w, y + h), (x, y + h), (x, y)])
        self.stroke([(x + w - f, y), (x + w - f, y + f), (x + w, y + f)])
        for i in range(lines):
            yy = y + h * .3 + i * h * .6 / lines
            indent = (.12, .24, .24, .36, .24, .12)[i % 6]
            self.stroke([(x + w * indent, yy), (x + w * min(.86, indent + self.r.uniform(.3, .55)), yy)], colour if i != mark else BLUE, w=self.w * .9)


class Sheet(Pen):
    """A pen that can also write."""

    def write(self, x, y, s, size=26, colour=INK, anchor="start", bold=False, lead=1.38, fit=0):
        """Text with its baseline at y. Use \\n for new lines. fit is the width it must stay inside; render() reports a line that is wider."""
        for i, part in enumerate(str(s).split("\n")):
            turn = self.r.uniform(-.25, .25)
            self.out.append(f'<text data-fit="{fit}" x="{x}" y="{y + i * size * lead:.1f}" font-family="{FONT}" font-size="{size}" fill="{colour}" text-anchor="{anchor}"'
                            f' font-weight="{700 if bold else 400}" transform="rotate({turn:.2f} {x} {y})">{escape(part)}</text>')

    def line(self, x1, y1, x2, y2, colour=INK, **k):
        if math.dist((x1, y1), (x2, y2)) > 500:  # a long line should still pass through the marks on it
            self.stroke([(x1, y1), (x2, y2)], colour, **k)
        else:
            super().line(x1, y1, x2, y2, colour, **k)

    def title(self, s, sub):
        self.write(60, 88, s, 50, bold=True)
        self.write(62, 138, sub, 25, GRAY)

    def card(self, x, y, w, h, label="", notes="", colour=INK, size=30, **k):
        self.box(x, y, w, h, colour, r=14, **k)
        lines = notes.split("\n") if notes else []
        top = y + h / 2 + size * .33 - len(lines) * 15
        self.write(x + w / 2, top, label, size, anchor="middle", bold=True, fit=w - 24)
        self.write(x + w / 2, top + 36, notes, 21, GRAY, "middle", fit=w - 20)

    def shade(self, x, y, w, h, colour, gap=11, opacity=.5, **k):
        self.hatch([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], colour, gap=gap, w=2.4, opacity=opacity, **k)

    def dashes(self, *pts, colour=GRAY, w=2.6):
        for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
            n = max(1, round(math.dist((x1, y1), (x2, y2)) / 20))
            for i in range(n):
                a, b = i / n, (i + .58) / n
                self.line(x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, x1 + (x2 - x1) * b, y1 + (y2 - y1) * b, colour, w=w)

    def number(self, x, y, n):
        self.circle(x, y, 23, w=3)
        self.write(x, y + 10, n, 25, anchor="middle", bold=True)

    def cross(self, x, y, r=15, colour=ORANGE, w=6):
        self.line(x - r, y - r, x + r, y + r, colour, w=w)
        self.line(x + r, y - r, x - r, y + r, colour, w=w)

    def tick(self, x, y, r=15, colour=GREEN, w=6):
        self.stroke([(x - r, y), (x - r * .3, y + r * .8), (x + r, y - r)], colour, w=w)

    def bubble(self, x, y, w, h, tail, colour=BLUE, k=30, thick=None):
        """A speech bubble whose tail ends at the point tail, to the left of the box."""
        m = y + h * .45
        self.stroke([(x, m), (x, y + k), (x + k, y), (x + w - k, y), (x + w, y + k), (x + w, y + h - k), (x + w - k, y + h), (x + k, y + h), (x, y + h - k), (x, m + 50), tail, (x, m)], colour, w=thick)

    def bars(self, x, y, w, rows, colour=BLUE, top=None, row=74, label=230, unit=""):
        """Horizontal bars from zero, for rows of (label, value) or (label, value, colour). The values are written at the ends."""
        top = top or max(r[1] for r in rows)
        for i, (name, value, *c) in enumerate(rows):
            yy, length = y + i * row, (w - label - 110) * value / top
            self.write(x + label - 18, yy + row * .42, name, 25, anchor="end", fit=label - 18)
            if length > 3:
                self.shade(x + label, yy, length, row * .6, c[0] if c else colour, gap=10, opacity=.65)
                self.box(x + label, yy, length, row * .6, r=4, w=3)
            self.write(x + label + length + 16, yy + row * .42, f"{value:g}{unit}", 27, bold=True)
        self.line(x + label, y - 14, x + label, y + len(rows) * row - row * .25, w=4)


def browser():
    found = next((b for b in BROWSERS if Path(b).exists() or shutil.which(b)), None)
    return found or sys.exit("No Chrome, Edge or Chromium found")


def render(drawings, out, size=(W, H), w=4, amp=1.5, transparent=False, scale=2):
    """Draw each {name: function(pen)} to out/name.png and return the layout problems found."""
    out, exe = Path(out).resolve(), browser()
    out.mkdir(parents=True, exist_ok=True)

    def one(item):
        name, draw = item
        p = Sheet(name, w=w, amp=amp)
        draw(p)
        back = "" if transparent else f'<rect width="{size[0]}" height="{size[1]}" fill="#ffffff"/>'
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size[0]} {size[1]}" width="{size[0]}" height="{size[1]}">{back}{"".join(p.out)}</svg>'
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as t:
            style = "<!doctype html><meta charset=utf-8><style>html,body{margin:0}svg{display:block}</style>"
            page, check = Path(t) / "p.html", Path(t) / "c.html"
            page.write_text(style + svg, encoding="utf-8")
            check.write_text(style + svg + CHECK % size, encoding="utf-8")
            common = [exe, "--headless=new", "--disable-gpu", f"--user-data-dir={t}/profile", "--no-first-run"]
            subprocess.run([*common, f"--force-device-scale-factor={scale}", *(["--default-background-color=00000000"] if transparent else []),
                            f"--window-size={size[0]},{size[1]}", f"--screenshot={out / (name + '.png')}", page.as_uri()], check=True, capture_output=True, timeout=60)
            dom = subprocess.run([*common, f"--window-size={size[0]},{size[1]}", "--virtual-time-budget=3000", "--dump-dom", check.as_uri()], capture_output=True, timeout=60).stdout.decode("utf-8", "replace")
        found = re.search(r'id="r">CHECK(.*?)END', dom, re.S)
        return name, json.loads(unescape(found.group(1))) if found else ["the layout check did not run"]

    with ThreadPoolExecutor(4) as pool:
        result = dict(pool.map(one, drawings.items()))
    for name, problems in result.items():
        print(f"{name}.png:", "no layout problems found" if not problems else "")
        for x in problems:
            print("   ", x)
    return result
