"""The drawings for the project page: pen on white paper. Counts come from eval/results, so they change when the results do.

    npm run build:project-page -- <address of the site>      all of it, screens included
    python docs/pictures/diagrams.py <folder> [names]        only the drawings, as PNG files in that folder

Colors keep one job in every drawing: blue is what a try-on says, orange is a fib or a note on a screen, green is a match and
pink means a person has to look.
"""
import json
import math
import sys
import tempfile
from pathlib import Path

from pen import BLUE, GRAY, GREEN, INK, LEAF, ORANGE, PENCIL, PINK, ROOT, SKY, VIOLET, render

RESULTS = {n: json.loads((ROOT / f"eval/results/{n}-now.json").read_text(encoding="utf-8"))["summary"] for n in ("shirts", "products")}
CUTS = Path(tempfile.gettempdir()) / "liar-liar-attire-cuts"  # the screens that scripts/build-project-page.ts takes
INKS = [VIOLET, PINK, SKY, INK, PENCIL, INK, LEAF, VIOLET, LEAF, SKY, PENCIL, INK, VIOLET, INK, PINK, LEAF, LEAF, INK, VIOLET, SKY, PINK, SKY, LEAF, INK, PENCIL, VIOLET, PINK, INK]
PAPER, NAVY, GREY = "#ffffff", "#27408f", "#a4a9b2"


def curve(*p, n=9):
    """Points on a bent line through three control points."""
    (ax, ay), (bx, by), (cx, cy) = p
    return [((1 - t) ** 2 * ax + 2 * t * (1 - t) * bx + t * t * cx, (1 - t) ** 2 * ay + 2 * t * (1 - t) * by + t * t * cy) for t in (i / n for i in range(n + 1))]


NECK = curve((74, 13), (100, 52), (126, 13))


def shape(hem=216):
    return [*NECK, *curve((126, 13), (142, 16), (156, 27)), *curve((156, 27), (178, 48), (197, 78)), (170, 100), (148, 80), *curve((148, 80), (146, 140), (151, hem)),
            *curve((151, hem), (100, hem + 9), (49, hem)), *curve((49, hem), (54, 140), (52, 80)), (30, 100), (3, 78), *curve((3, 78), (22, 48), (44, 27)), *curve((44, 27), (58, 16), (74, 13))]


def tee(p, x, y, s, stripes=0, band=None, squares=False, emblem=0, check=0, faint=False, hem=216, w=None, wide=12):
    """A T-shirt 200 x 220 units times s. stripes is how many it has, squares prints the test shirt, check is the size of its checks, hem is where it ends."""
    at = lambda pts: [(x + a * s, y + b * s) for a, b in pts]
    w = w or max(2.6, min(p.w, 5 * s))
    p.fill(at(shape(hem)), PAPER)
    if check:
        start = len(p.out)
        for i in range(int(200 / check) + 1):
            p.stroke(at([(i * check, 8), (i * check, hem + 10)]), LEAF, w=check * .42 * s, amp=.5 * s, opacity=.2 if faint else .5)
        for i in range(int((hem - 8) / check) + 1):
            p.stroke(at([(0, 12 + i * check), (200, 12 + i * check)]), LEAF, w=check * .42 * s, amp=.5 * s, opacity=.2 if faint else .5)
        p.clip(start, at(shape(hem)))
    if emblem:
        p.hatch(at(shape(hem)), LEAF, gap=max(5, 9 * s), w=max(1.8, 3.4 * s), opacity=.6)
        moon = at([(100 + (a - 100) * emblem, b) for a, b in [*curve((100, 72), (58, 94), (100, 116), n=12), (100, 72)]])
        p.fill(moon, PAPER)
        p.outline(moon, corners=False, w=w * .8)
        p.stroke(at([(100 - 24 * emblem, 134), (100 + 24 * emblem, 134)]), w=w * .9)
    if stripes:
        gap = (hem - 72) / (stripes - 1)
        for i in range(stripes):
            yy = 58 + i * gap
            p.stroke(at(curve((54, yy), (100, yy + 5), (146, yy), n=6)), NAVY, w=5.4 * s, amp=.7 * s)
    if squares:
        for i in range(28):
            p.fill([(a, b) for a, b in at([(60 + i % 4 * 21 + dx, 52 + i // 4 * 21.5 + dy) for dx, dy in ((0, 0), (15, .6), (14.4, 15), (.6, 14.4))])], INKS[i], .85)
    if band:
        p.stroke(at([(72, 14), *[(a, b + 5) for a, b in NECK[1:-1]], (128, 14)]), band, w=wide * s, amp=.6 * s)
        p.stroke(at([(a, b + wide) for a, b in NECK[1:-1]]), w=w * .7)
    p.outline(at(shape(hem)), corners=False, w=w)


def hanger(p, x, y, s, w=None):
    """Drawn before the tee, so that the tee hangs on it."""
    at = lambda pts: [(x + a * s, y + b * s) for a, b in pts]
    w = w or max(2.4, min(p.w, 4.4 * s))
    p.stroke(at([(100, 34), (100, -4), *curve((100, -4), (118, -12), (112, -26), n=6), *curve((112, -26), (98, -36), (90, -22), n=6)]), w=w)
    p.stroke(at([(64, 40), (100, 14), (136, 40)]), w=w)


def wearer(p, x, y, s, w=None):
    """The neck and arms of whoever wears the tee. Drawn before the tee."""
    w = w or max(2.4, min(p.w, 4.4 * s))
    for m in (1, -1):
        for pts in ([(114, 26), (114, -14)], [(192, 78), (203, 128), (200, 178)], [(174, 96), (182, 134), (184, 176)]):
            p.stroke([(x + (100 + m * (a - 100)) * s, y + b * s) for a, b in pts], w=w)


def liar(p, x, y, s):
    """The shirt that fibs: ten stripes, a long nose, and a hem that has caught fire."""
    at = lambda pts: [(x + a * s, y + b * s) for a, b in pts]
    w = min(p.w, 3.6 * s)
    hanger(p, x, y, s, w)
    p.fill(at(shape()), PAPER)
    for i in range(10):
        yy = 103 + i * 11
        p.stroke(at(curve((54, yy), (100, yy + 5), (146, yy), n=6)), NAVY, w=4.8 * s, amp=.5 * s)
    p.outline(at(shape()), corners=False, w=w)
    for e in (80, 118):
        p.blob(*at([(e, 55)])[0], 5 * s)
    p.stroke(at(curve((72, 82), (90, 99), (116, 90), n=8)), w=w)
    nose = [*curve((98, 64), (150, 67), (213, 55)), *curve((213, 55), (225, 61), (214, 70)), *curve((214, 70), (150, 86), (98, 80)), (98, 64)]
    p.fill(at(nose), PAPER)
    p.hatch(at(nose), ORANGE, gap=4.4 * s, w=2.3 * s, opacity=.8)
    p.outline(at(nose), corners=False, w=w * .85)
    fire = [*curve((0, 60), (-14, 34), (8, 10)), *curve((8, 10), (12, 26), (20, 28)), *curve((20, 28), (20, 4), (38, -18)), *curve((38, -18), (40, 10), (54, 22)), *curve((54, 22), (62, 14), (62, 2)), *curve((62, 2), (80, 34), (62, 60)), (0, 60)]
    fire = at([(118 + a * .62, 182 + b * .62) for a, b in fire])
    p.fill(fire, PAPER)
    p.hatch(fire, ORANGE, gap=4.4 * s, w=2.3 * s, opacity=.8)
    p.outline(fire, corners=False, w=w * .85)


def last(p, bold, note="", y=908):
    p.write(60, y, bold, 34, bold=True, fit=1384)
    if note:
        p.write(60, y + 48, note, 24, GRAY, fit=1384)


def thumbnail(p):
    p.write(66, 150, "Liar Liar Attire", 118, bold=True)
    p.write(74, 234, "Catch AI try-on fibs before your customers do.", 42, GRAY, fit=1360)
    liar(p, 56, 384, 2.42)
    p.bubble(690, 330, 740, 226, (626, 536), k=40, thick=7)
    p.write(1060, 466, "Same shirt. Promise!", 56, anchor="middle", bold=True, fit=700)
    for cx, n, word, c in ((800, "11", "stripes sold", PENCIL), (1066, "10", "stripes shown", BLUE), (1320, "1", "fib", ORANGE)):
        p.write(cx, 768, n, 130, anchor="middle", bold=True)
        p.write(cx, 836, word, 34, GRAY, "middle")
        p.line(cx - 95, 870, cx + 95, 870, c, w=11)


def why(p):
    p.title("Why a shop needs this", "The customer orders the picture. The shop ships the shirt.")
    grey, navy = dict(stripes=8, band=GREY, wide=22, hem=180), dict(stripes=8, band=NAVY, wide=22, hem=180)
    rows = [("without a check", None, [("the AI try-on", "with a navy neckband"), ("the order", "“I like the navy one”"), ("the box", "the real one is grey"), ("the return", "wrong one, back it goes")]),
            ("with Liar Liar Attire", GREEN, [("the AI try-on", "with a navy neckband"), ("the check", "that is not our shirt"), ("the product page", "keeps the normal photo"), ("the box", "just what was ordered")])]
    for r, (head, c, cards) in enumerate(rows):
        y = 238 + r * 334
        p.write(62, y - 24, head, 32, bold=True)
        for i, (name, note) in enumerate(cards):
            x = 62 + i * 360
            cx = x + 148
            if c and i == 1:
                p.shade(x + 6, y + 6, 284, 230, c, gap=20, opacity=.2)
            p.box(x, y, 296, 242, r=18)
            p.write(cx, y + 44, name, 27, anchor="middle", bold=True, fit=280)
            p.write(cx, y + 220, note, 22, GRAY, "middle", fit=280)
            kind = (r, i)
            if i == 0:
                wearer(p, cx - 62, y + 66, .62)
                tee(p, cx - 62, y + 66, .62, **navy)
                p.circle(cx, y + 86, 40, ORANGE, ry=24, w=4)
            elif kind == (0, 1):
                p.box(cx - 74, y + 88, 148, 66, r=14)
                p.write(cx, y + 132, "Buy", 32, anchor="middle", bold=True)
                p.stroke([(cx + 44, y + 186), (cx + 36, y + 142), (cx + 68, y + 166), (cx + 54, y + 168), (cx + 44, y + 186)], w=3.4)
            elif kind == (0, 2) or kind == (1, 3):
                parcel(p, cx - 78, y + 70)
                tee(p, cx - 58, y + 60, .58, **grey)
                p.stroke([(cx - 78, y + 128), (cx - 78, y + 186), (cx + 78, y + 186), (cx + 78, y + 128)])
                p.fill([(cx - 74, y + 132), (cx + 74, y + 132), (cx + 74, y + 182), (cx - 74, y + 182)], PAPER)
                p.line(cx - 78, y + 130, cx + 78, y + 130)
                if r:
                    p.tick(cx, y + 158, 17)
            elif kind == (0, 3):
                p.box(cx - 20, y + 86, 104, 90, r=4)
                p.line(cx - 20, y + 112, cx + 84, y + 112, w=3)
                p.cross(cx + 32, y + 144, 15)
                p.arrow(cx - 36, y + 132, cx - 104, y + 132, ORANGE, head=20)
            elif kind == (1, 1):
                for k, (c2, word) in enumerate(((GREY, "sold"), (NAVY, "shown"))):
                    bx = cx - 92 + k * 118
                    p.stroke(curve((bx, y + 84), (bx + 33, y + 136), (bx + 66, y + 84)), c2, w=15)
                    p.write(bx + 33, y + 176, word, 23, GRAY, "middle")
                p.cross(cx, y + 104, 13)
            elif kind == (1, 2):
                p.box(cx - 62, y + 62, 124, 130, r=6, w=3)
                hanger(p, cx - 50, y + 82, .5)
                tee(p, cx - 50, y + 82, .5, **grey)
            if i < 3:
                p.arrow(x + 304, y + 121, x + 350, y + 121, head=15)
    last(p, "The shop finds the fib before a customer does.", "The navy neckband is a real try-on from December 24, 2026. The order is an example.", y=896)


def parcel(p, x, y):
    """The open flaps of a box."""
    p.line(x, y + 58, x - 28, y + 34)
    p.line(x + 156, y + 58, x + 184, y + 34)


def steps(p):
    p.title("How a fib gets caught", "First a shirt with known answers. Then the real products, on the same people.")
    said = [("Make", "A picture of a shirt with\n28 numbered squares.\nEvery answer is known."),
            ("Dress", "Clothsy puts it on each\nperson in your photos.\n15 to 26 seconds each."),
            ("Read", "Which squares stayed,\nmoved, changed or\nvanished?"),
            ("Compare", "Your products go on the\nsame people. The shirt is\nnow the ruler."),
            ("Decide", "Show it, add a note or\nhold it back. Each time\nwith a plain reason."),
            ("Check again", "New engine? New photo?\nSee what got better and\nwhat got worse.")]
    for i, (name, text) in enumerate(said):
        x, y = 62 + i % 3 * 476, 196 + i // 3 * 340
        if name == "Decide":
            p.shade(x + 6, y + 6, 412, 268, GREEN, gap=20, opacity=.16)
        p.box(x, y, 424, 280, r=20)
        p.write(x + 28, y + 56, name, 36, bold=True)
        p.number(x + 382, y + 44, i + 1)
        p.write(x + 28, y + 194, text, 23, GRAY, lead=1.36, fit=376)
        dx, dy = x + 30, y + 78
        if name == "Make":
            for j, n in enumerate((26, 2, 16)):
                p.tile(dx + j * 66, dy + 14, 54, INKS[n - 1], str(n))
            tee(p, dx + 226, dy - 14, .44, squares=True)
        elif name == "Dress":
            for j in range(3):
                wearer(p, dx + j * 122, dy, .4)
                tee(p, dx + j * 122, dy, .4, squares=True)
        elif name == "Read":
            for j, n in enumerate((13, 14, 0, 15, 16)):
                bx = dx + j * 70
                if n:
                    p.tile(bx, dy + (28 if n == 15 else 14), 54, INKS[n - 1], str(n), edge=ORANGE if n == 15 else INK)
                else:
                    p.dashes((bx, dy + 14), (bx + 54, dy + 14), (bx + 54, dy + 68), (bx, dy + 68), (bx, dy + 14), colour=ORANGE)
                    p.write(bx + 27, dy + 52, "?", 32, ORANGE, "middle", bold=True)
        elif name == "Compare":
            hanger(p, dx + 6, dy + 2, .4)
            tee(p, dx + 6, dy + 2, .4, stripes=6, band=GREY)
            p.box(dx + 126, dy + 2, 32, 86, w=3)
            for j in range(6):
                p.line(dx + 127, dy + 14 + j * 12.4, dx + (146 if j % 2 else 139), dy + 14 + j * 12.4, w=2.4)
            wearer(p, dx + 196, dy + 2, .4)
            tee(p, dx + 196, dy + 2, .4, stripes=6, band=NAVY)
            p.circle(dx + 236, dy + 11, 22, ORANGE, ry=12, w=3.4)
        elif name == "Decide":
            for j, sign in enumerate(("tick", "!", "?")):
                p.mark(dx + 4 + j * 86, dy + 12, 60, sign)
        else:
            for j, n in enumerate((1, 0)):
                hanger(p, dx + 6 + j * 176, dy + 2, .4)
                tee(p, dx + 6 + j * 176, dy + 2, .4, emblem=n)
                if not n:
                    p.hatch([(dx + 182 + a * .4, dy + 2 + b * .4) for a, b in shape()], LEAF, gap=5, w=1.8, opacity=.6)
            p.arrow(dx + 104, dy + 44, dx + 162, dy + 44, head=14)
            p.cross(dx + 300, dy + 44, 13)
        if i % 3 < 2:
            p.arrow(x + 432, y + 140, x + 466, y + 140, head=14)
    p.stroke([(1226, 484), (1226, 506), (274, 506), (274, 526)], w=3.4, amp=1)
    p.stroke([(262, 514), (274, 528), (286, 514)], w=3.4, amp=1)
    p.dashes((62, 862), (1438, 862), (1438, 950), (62, 950), (62, 862))
    p.write(750, 916, "If a check cannot be done, a person looks. That never counts as a pass.", 26, anchor="middle", fit=1340)


def eight(p):
    p.title("Eight fibs from real try-ons", "The shop’s garment hangs on the left. The AI try-on is worn on the right.")
    one = dict(stripes=11, band=GREY)
    cells = [("a missing stripe", "11 became 10", one, dict(one, stripes=10), (100, 204, 62, 18)), ("a new neckband", "grey became navy", one, dict(one, band=NAVY), (100, 24, 48, 27)),
             ("a wider emblem", "by 17 percent", dict(emblem=1), dict(emblem=1.4), (92, 98, 48, 42)), ("a lighter color", "and only the green", dict(check=13), dict(check=13, faint=True), None),
             ("a redrawn print", "with bigger checks", dict(check=13), dict(check=24), None), ("a shorter top", "by 22 percent", dict(check=13), dict(check=13, hem=170), (100, 172, 66, 17)),
             ("a swapped number", "a 6 became a 9", None, None, None), ("a shirt as a skirt", "from a flat drawing", dict(squares=True), None, None)]
    s = .64
    for i, (name, note, a, b, ring) in enumerate(cells):
        x, y = 62 + i % 4 * 350, 190 + i // 4 * 340
        p.box(x, y, 326, 312, r=18)
        if name == "a swapped number":
            p.tile(x + 38, y + 62, 104, INK, "6")
            p.tile(x + 184, y + 62, 104, INK, "9", edge=ORANGE)
        else:
            hanger(p, x + 18, y + 46, s)
            tee(p, x + 18, y + 46, s, **a)
            if b:
                wearer(p, x + 178, y + 46, s)
                tee(p, x + 178, y + 46, s, **b)
            else:
                skirt(p, x + 178, y + 46, s)
        if ring:
            cx, cy, rx, ry = ring
            p.circle(x + 178 + cx * s, y + 46 + cy * s, rx * s, ORANGE, ry=ry * s, w=4.4)
        p.write(x + 163, y + 246, name, 27, anchor="middle", bold=True, fit=312)
        p.write(x + 163, y + 284, note, 23, GRAY, "middle", fit=310)
    last(p, "All eight are from 31 real try-ons. The checker now catches seven.", "The small number still gets past it. It was fixed on these same pictures, so this is no score.", y=904)


def skirt(p, x, y, s):
    """The test shirt, worn from the waist down, under the old top."""
    at = lambda pts: [(x + a * s, y + b * s) for a, b in pts]
    wearer(p, x, y, s)
    p.outline(at(shape(118)), PENCIL, corners=False, w=3)
    p.fill(at([(56, 116), (144, 116), (166, 218), (34, 218)]), PAPER)
    for i in range(12):
        p.fill(at([(52 + i % 4 * 26 + dx, 126 + i // 4 * 29 + dy) for dx, dy in ((0, 0), (18, 0), (18, 18), (0, 18))]), INKS[i], .85)
    p.outline(at([(56, 116), (144, 116), (166, 218), (34, 218)]), ORANGE, w=4)


def one_try_on(p):
    p.title("One real try-on, from start to finish", "The Harbor Stripe Tee on an adult who agreed, in a normal room at home.")
    y = 290
    p.line(80, y, 1420, y, w=4)
    for x, a, b, c in ((170, "test shirt", "28 of 28 squares\nin place", GREEN), (460, "striped tee", "sent as a\nshop photo", INK), (740, "try-on", "looks right at\nfirst glance", BLUE), (1010, "check", "counts the\nstripes", INK), (1300, "shop", "holds the\npicture back", ORANGE)):
        p.blob(x, y, 12, c)
        p.write(x, y - 34, a, 31, anchor="middle", bold=True)
        p.write(x, y + 54, b, 23, GRAY, "middle", fit=290)
    liar(p, 60, 494, 1.44)
    p.bubble(424, 480, 552, 326, (392, 584))
    p.write(456, 536, "the try-on", 23, GRAY)
    p.write(456, 598, "Same shirt. Promise!", 38, bold=True, fit=506)
    p.write(456, 662, "The ten stripes are spread\nout to fill the space, so the\nmissing one is easy to miss.", 26, GRAY, fit=506)
    p.arrow(996, 640, 1048, 640)
    p.box(1070, 480, 372, 326, r=18)
    p.shade(1078, 488, 356, 60, GREEN, opacity=.35)
    p.write(1256, 530, "the checker", 30, anchor="middle", bold=True)
    for i, (word, n) in enumerate((("stripes sold", "11"), ("stripes shown", "10"))):
        p.write(1096, 604 + i * 56, word, 25, GRAY)
        p.write(1418, 606 + i * 56, n, 38, INK, "end", bold=True)
    p.line(1096, 692, 1418, 692, PENCIL, w=2.5)
    p.cross(1118, 744)
    p.write(1150, 754, "check by hand", 28, bold=True)
    last(p, "Nobody at the shop had to count the stripes.", "Read with today’s checker, which was fixed on this same picture. It is an example and not a score.")


def light_or_ai(p):
    p.title("Is it the light, or the AI?", "A real case from December 24, 2026. The green top came back too light.")
    p.write(62, 222, "with only the product", 32, bold=True)
    p.box(62, 250, 560, 530, r=18)
    for x, faint, word in ((102, False, "shop photo"), (358, True, "AI try-on")):
        start = len(p.out)
        for k in range(7):
            p.stroke([(x + 14 + k * 34, 296), (x + 14 + k * 34, 524)], LEAF, w=15, amp=1, opacity=.2 if faint else .5)
            p.stroke([(x, 314 + k * 34), (x + 226, 314 + k * 34)], LEAF, w=15, amp=1, opacity=.2 if faint else .5)
        p.clip(start, [(x, 298), (x + 224, 298), (x + 224, 522), (x, 522)])
        p.box(x, 298, 224, 224, ORANGE if faint else INK)
        p.write(x + 112, 568, word, 25, GRAY, "middle")
    p.write(342, 664, "Is it the room? The photo?\nThe AI? You cannot tell.", 28, anchor="middle", bold=True, fit=530)
    p.write(690, 222, "with the test shirt, same person", 32, bold=True)
    p.box(690, 250, 748, 530, r=18)
    p.write(714, 344, "sent", 25, GRAY)
    p.write(714, 440, "came\nback", 25, GRAY)
    for i, (n, c, word) in enumerate(((26, VIOLET, "violet"), (15, PINK, "pink"), (10, SKY, "blue"), (14, INK, "black"), (11, "#d9ae00", "yellow"), (23, LEAF, "green"))):
        x, off = 812 + i * 102, word == "green"
        p.tile(x, 296, 78, c, str(n))
        p.tile(x, 404, 78, "#8fd3ab" if off else c, str(n), edge=ORANGE if off else INK)
        p.write(x + 39, 526, word, 24, INK if off else GRAY, "middle", bold=off)
        (p.cross if off else p.tick)(x + 39, 566, 14)
    p.write(1064, 664, "Five inks came back right. Only\ngreen is off, so it is not the room.", 28, anchor="middle", bold=True, fit=720)
    last(p, "The shirt showed it before the green top was tried on.", "Each ink is measured against the white fabric beside it, which takes out the light.", y=880)


def gate(p):
    p.title("What the customer sees", "Three product pages in the sample shop, and three different answers from the checker.")
    for i, (sign, word, note) in enumerate((("tick", "Safe to show", "the preview goes out"), ("!", "Show with a warning", "the preview gets a note"), ("?", "Check by hand", "the normal photo stays"))):
        x = 62 + i * 478
        p.box(x + 40, 186, 340, 530, r=16)
        p.box(x + 62, 208, 296, 340, PENCIL, r=6, w=3)
        if i == 0:
            wearer(p, x + 98, 276, 1.12)
            tee(p, x + 98, 276, 1.12, emblem=1)
        elif i == 1:
            wearer(p, x + 98, 276, 1.12)
            tee(p, x + 98, 276, 1.12, hem=176)
            p.shade(x + 160, 420, 102, 52, SKY, gap=8, opacity=.6)
            p.fill([(x + 72, 486), (x + 348, 486), (x + 348, 538), (x + 72, 538)], PAPER)
            p.box(x + 72, 486, 276, 52, BLUE, r=8, w=3)
            p.write(x + 210, 520, "The length may differ", 21, anchor="middle", fit=262)
        else:
            hanger(p, x + 98, 276, 1.12)
            tee(p, x + 98, 276, 1.12, check=13)
        p.line(x + 66, 584, x + 236, 584, PENCIL, w=6)
        p.line(x + 66, 612, x + 156, 612, PENCIL, w=6)
        p.box(x + 62, 640, 296, 54, r=10)
        p.write(x + 210, 677, "Add to bag", 25, anchor="middle", bold=True)
        p.mark(x, 746, 60, sign)
        p.write(x + 78, 772, word, 28, bold=True, fit=350)
        p.write(x + 78, 808, note, 23, GRAY, fit=350)
    last(p, "If the checker is slow or broken, the normal product photo stays.", "A shop adds one component around the photo it already has.", y=900)


def results(p):
    fibs, honest = RESULTS["products"]["fibs"], RESULTS["products"]["honest"]
    total, fine = fibs["caught"]["of"], honest["passed"]["of"]
    p.title(f"All {total + fine} test pictures of clothes", "One square is one simulated picture. Another AI agent drew them without seeing the checker.")
    def grid(y, kinds, wide):
        for i, kind in enumerate(kinds):
            x, yy = 62 + i % wide * 41.7, y + i // wide * 41
            if kind == "fib":
                p.shade(x + 1, yy + 1, 30, 30, GREEN, gap=7, opacity=.55)
            p.box(x, yy, 32, 32, INK if kind == "fib" else {"person": PINK, "alarm": ORANGE}.get(kind, PENCIL), w=2.6)
            if kind == "person":
                p.write(x + 16, yy + 25, "?", 23, PINK, "middle", bold=True)
            elif kind == "alarm":
                p.cross(x + 16, yy + 16, 8, w=3.6)
            elif kind == "fine":
                p.circle(x + 16, yy + 16, 6, GRAY, w=2.4)
    p.write(62, 214, f"{total} with a hidden fib", 30, bold=True)
    grid(238, ["fib"] * fibs["caught"]["hits"] + ["person"] * fibs["byHand"]["hits"] + ["missed"] * fibs["wronglyPassed"]["hits"], 33)
    p.write(62, 548, f"{fine} with nothing wrong", 30, bold=True)
    grid(572, ["fine"] * honest["passed"]["hits"] + ["person"] * honest["byHand"]["hits"] + ["alarm"] * honest["falseAlarm"]["hits"], 33)
    y = 716
    for x, kind, text in ((62, "fib", f"fib caught: {fibs['caught']['hits']}"), (360, "person", f"sent to a person: {fibs['byHand']['hits'] + honest['byHand']['hits']}"), (742, "fine", f"passed: {honest['passed']['hits']}"), (984, "alarm", f"false alarm: {honest['falseAlarm']['hits']}")):
        if kind == "fib":
            p.shade(x + 1, y + 1, 30, 30, GREEN, gap=7, opacity=.55)
        p.box(x, y, 32, 32, {"fib": INK, "person": PINK, "alarm": ORANGE}.get(kind, PENCIL), w=2.6)
        if kind == "person":
            p.write(x + 16, y + 25, "?", 23, PINK, "middle", bold=True)
        elif kind == "alarm":
            p.cross(x + 16, y + 16, 8, w=3.6)
        elif kind == "fine":
            p.circle(x + 16, y + 16, 6, GRAY, w=2.4)
        p.write(x + 46, y + 25, text, 24)
    s = RESULTS["shirts"]["fibs"]["wronglyPassed"]
    p.dashes((62, 786), (1438, 786), (1438, 858), (62, 858), (62, 786))
    p.write(750, 831, f"On the test shirt it still misses {s['hits']} of {s['of']} fibs. Real pictures may be harder.", 25, anchor="middle", fit=1340)
    assert fibs["wronglyPassed"]["hits"] == 0
    last(p, f"It caught {fibs['caught']['hits']} of {total} fibs, and no fib was called safe.", "This is the last of several runs, so by then I knew how the generator draws.", y=914)


def system(p):
    p.title("How it runs", "Next.js and TypeScript. One checker, and one way to spend a credit.")
    p.card(62, 210, 270, 210, "the shop", "picks its products\nand its people", size=32)
    p.arrow(344, 315, 398, 315)
    p.box(412, 210, 322, 210, r=16)
    p.shade(418, 216, 310, 58, BLUE, opacity=.3)
    p.write(573, 256, "credit ledger", 30, anchor="middle", bold=True)
    p.write(573, 312, "paid for it? reuse it\nover budget? stop\ncut off? pick it up", 22, GRAY, "middle", fit=300)
    p.arrow(746, 315, 800, 315)
    p.box(814, 210, 624, 210, BLUE, r=16)
    p.write(1126, 256, "Clothsy API", 30, anchor="middle", bold=True)
    for i, (word, sub) in enumerate((("upload", "2 pictures"), ("create", "with a key"), ("poll", "until done"), ("save", "unchanged"))):
        x = 896 + i * 154
        p.number(x, 304, i + 1)
        p.write(x, 362, word, 25, anchor="middle", bold=True)
        p.write(x, 394, sub, 21, GRAY, "middle")
        if i < 3:
            p.arrow(x + 40, 304, x + 112, 304, head=13, w=3)
    p.arrow(1230, 432, 1230, 500)
    p.write(1206, 474, "15 to 26 seconds", 22, GRAY, "end")
    p.box(1022, 516, 416, 226, r=16)
    p.shade(1028, 522, 404, 58, GREEN, opacity=.35)
    p.write(1230, 562, "checker", 30, anchor="middle", bold=True)
    p.write(1230, 618, "place, color, length,\noutline, print, emblem\nplain code, no AI in it", 22, GRAY, "middle", fit=390)
    p.arrow(1010, 629, 956, 629)
    p.box(560, 516, 384, 226, r=16)
    p.write(752, 562, "verdict", 30, anchor="middle", bold=True)
    for i, sign in enumerate(("tick", "!", "?")):
        p.mark(646 + i * 76, 586, 56, sign)
    p.write(752, 686, "with a plain reason\nand a next step", 22, GRAY, "middle", fit=360)
    p.arrow(548, 629, 494, 629)
    p.box(62, 516, 420, 226, r=16)
    p.write(272, 562, "TryOnGate", 30, anchor="middle", bold=True)
    p.write(272, 618, "in the product page: shows\nthe preview, adds a note or\nkeeps the normal photo", 22, GRAY, "middle", fit=400)
    p.dashes((62, 792), (1438, 792), (1438, 868), (62, 868), (62, 792))
    p.write(750, 839, "The public site has no key. Its simulated and saved pictures go straight to the checker.", 24, anchor="middle", fit=1340)
    p.write(60, 938, "No AI judges the AI. The same picture always gets the same verdict.", 34, bold=True, fit=1384)


def spot(p):
    """Two real pictures: the shop photo that was sent, and what came back."""
    p.title("Spot the fib", "A real try-on, made with Clothsy on December 24, 2026.")
    p.photo(74, 204, 600, 600, ROOT / "assets/garments/harbor-stripe-tee.png", (66, -8, 868), -1)
    p.photo(826, 204, 600, 600, ROOT / "assets/replay/fc24e5e1275e794168a2d4dee1edaddee47150521394f9c99a9aaccfd6f9f290.jpg", (293, 229, 415), .9)
    p.circle(374, 292, 108, GREEN, ry=50, w=8)
    p.circle(1122, 266, 156, ORANGE, ry=68, w=8)
    p.write(750, 268, "grey", 32, anchor="middle", bold=True)
    p.arrow(734, 286, 500, 304, head=20)
    p.write(750, 430, "navy", 32, anchor="middle", bold=True)
    p.arrow(776, 400, 952, 316, head=20)
    p.write(374, 856, "what the shop sells", 28, GRAY, "middle")
    p.write(1126, 856, "what the AI showed", 28, GRAY, "middle")
    p.write(60, 942, "All 11 stripes came through. The neckband did not.", 36, bold=True, fit=1384)


def notes(p, cut, said):
    """A page of the app with notes beside it. said holds (y, heading, text, where the arrow points)."""
    p.photo(66, 200, 984, 656, CUTS / f"{cut}.png", (0, 0, 1000), -.4)
    for y, head, text, to in said:
        p.write(1112, y, head, 32, bold=True, fit=340)
        p.write(1112, y + 40, text, 23, GRAY, fit=340)
        p.arrow(1098, y - 10, *to, ORANGE, head=20)


def held(p):
    p.title("One preview, held back", "A page of the app. The try-on is simulated, and the fib is planted.")
    notes(p, "held", ((330, "the verdict", "one of three, with\na plain reason", (770, 372)), (500, "what to do", "the next step for\nwhoever checks it", (906, 462)), (670, "the checks", "one by one, marked\non the picture", (906, 654))))
    p.write(60, 936, "The shop knows what is wrong and what to do about it.", 34, bold=True, fit=1384)


def first_page(p):
    p.title("28 loose squares, one shirt", "The first page of the app. It is drawn in 3D while you scroll.")
    notes(p, "home", ((320, "scroll", "and the loose squares\nfly into place", (890, 366)), (520, "jump", "to any scene with\nthese small squares", (1036, 500)), (720, "go on", "and the shirt meets\na try-on that fibs", (606, 812))))
    p.write(60, 936, "You can try all of it without a key or an account.", 34, bold=True, fit=1384)


def phones(p):
    p.title("The whole app fits a phone", "Four of its pages, 390 pixels wide.")
    for i, (cut, word) in enumerate((("tel-home", "the first page"), ("tel-check", "a check"), ("tel-held", "one held back"), ("tel-shop", "the sample shop"))):
        x = 74 + i * 352
        p.photo(x, 192, 300, 649, CUTS / f"{cut}.png", (0, 0, 1000), (-.8, .6, -.5, .8)[i])
        p.write(x + 150, 906, word, 29, anchor="middle", bold=True)


DRAWINGS = {"why-it-matters": why, "six-steps": steps, "eight-fibs": eight, "one-try-on": one_try_on, "spot-the-fib": spot, "light-or-ai": light_or_ai, "held-back": held,
            "shop-gate": gate, "results": results, "how-it-runs": system, "first-page": first_page, "on-a-phone": phones}

if __name__ == "__main__":
    out, only = sys.argv[1], sys.argv[2:]
    wanted = {k: v for k, v in DRAWINGS.items() if not only or k in only}
    problems = render(wanted, out) if wanted else {}
    if not only or "thumbnail" in only:
        problems |= render({"thumbnail": thumbnail}, out, w=8, amp=2.5)
    sys.exit(any(problems.values()))
