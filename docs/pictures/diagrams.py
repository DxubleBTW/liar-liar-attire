"""The drawings for the project page. Numbers come from eval/results, so they change when the results do.

    python docs/pictures/diagrams.py        writes public/pictures/<name>.png

Colors keep one job in every drawing: blue is what the AI preview shows, yellow is the test shirt,
orange is a fib, green is a match.
"""
import json
import sys
from pathlib import Path

from pen import BLUE, GRAY, GREEN, INK, ORANGE, PENCIL, YELLOW, render

ROOT = Path(__file__).resolve().parents[2]
RESULTS = {n: json.loads((ROOT / f"eval/results/{n}.json").read_text(encoding="utf-8"))["summary"]
           for n in ("shirts-first-set-b", "shirts-now", "products-first-set-b", "products-now")}

TEE = [(62, 20), (80, 33), (100, 37), (120, 33), (138, 20), (192, 62), (170, 98), (148, 80), (150, 220), (50, 220), (52, 80), (30, 98), (8, 62)]


def tee(p, x, y, s, colour=INK, stripes=0, squares=False, w=None, ink=INK, wrong=()):
    """A T-shirt 200 x 220 units times s. stripes is how many it has. squares prints the 28 test squares."""
    if stripes:
        top, gap = 62, 142 / (stripes - 1) if stripes > 1 else 0
        for i in range(stripes):
            yy = y + (top + i * gap) * s
            p.stroke([(x + 58 * s, yy), (x + 143 * s, yy)], ink, w=5.4 * s, amp=.7 * s, opacity=.9)
    if squares:
        for i in range(28):
            cx, cy = x + (63 + i % 4 * 21) * s, y + (52 + i // 4 * 22) * s
            if i + 1 in wrong:
                p.box(cx, cy, 14 * s, 14 * s, ORANGE, w=max(2, 2.4 * s))
            else:
                p.hatch([(cx, cy), (cx + 14 * s, cy), (cx + 14 * s, cy + 14 * s), (cx, cy + 14 * s)], YELLOW, gap=4.2 * s, w=2 * s, opacity=.95)
                if s > .8:
                    p.box(cx, cy, 14 * s, 14 * s, INK, w=1.4 * s)
    p.outline([(x + a * s, y + b * s) for a, b in TEE], colour, w=w)


def person(p, x, y, s, colour=INK, w=None, below=222):
    """Head and legs around a tee drawn at the same x, y, s."""
    p.circle(x + 100 * s, y - 16 * s, 26 * s, colour, ry=31 * s, w=w)
    for leg in ((66, 62), (92, 90), (108, 110), (134, 138)):
        p.line(x + leg[0] * s, y + below * s, x + leg[1] * s, y + 330 * s, colour, w=w)


def skirt(p, x, y, s, w=None):
    """The test shirt, worn from the waist down."""
    a = [(56, 150), (144, 150), (172, 300), (28, 300)]
    for i in range(12):
        cx, cy = x + (54 + i % 4 * 25) * s, y + (172 + i // 4 * 40) * s
        p.hatch([(cx, cy), (cx + 17 * s, cy), (cx + 17 * s, cy + 17 * s), (cx, cy + 17 * s)], YELLOW, gap=4.6 * s, w=2 * s, opacity=.95)
    p.outline([(x + q * s, y + r * s) for q, r in a], ORANGE, w=w)


def thumbnail(p):
    p.write(70, 168, "Liar Liar Attire", 112, bold=True)
    p.write(76, 250, "Catch AI try-on fibs before your customers do.", 42, GRAY)
    tee(p, 150, 300, 2.25, stripes=11)
    tee(p, 890, 300, 2.25, BLUE, stripes=10)
    p.write(750, 590, "≠", 130, ORANGE, "middle", bold=True)
    for x, n, word, colour in ((375, "11 stripes", "the real shirt", INK), (1115, "10 stripes", "the AI preview", ORANGE)):
        p.write(x, 890, n, 76, colour, "middle", bold=True)
        p.write(x, 952, word, 42, GRAY, "middle")


def glance(p):
    p.title("Liar Liar Attire, at a glance", "First a shirt we know by heart. Then the real products. Same people both times.")
    steps = [("Make", "A shirt with 28 numbered\nsquares. We drew it, so we\nknow every right answer."),
             ("Dress", "Clothsy puts the shirt on\neach person. One try-on\ntakes 15 to 26 seconds."),
             ("Read", "Which squares stayed,\nmoved, changed or\ndisappeared?"),
             ("Compare", "Now your product, on the\nsame person. The test shirt\nhas become the ruler."),
             ("Decide", "Show it, label it, or keep\nit back. With one plain\nreason and a next step."),
             ("Check again", "New engine? New photo?\nSee what got better and\nwhat got worse.")]
    for i, (name, text) in enumerate(steps):
        x, y = 62 + i % 3 * 476, 190 + i // 3 * 350
        if i == 3:
            p.shade(x + 6, y + 6, 412, 278, YELLOW, gap=20, opacity=.2)
        p.box(x, y, 424, 290, r=18)
        p.write(x + 28, y + 56, name, 34, bold=True)
        p.number(x + 382, y + 44, i + 1)
        p.write(x + 28, y + 196, text, 23, GRAY, fit=384)
        if i == 0:
            tee(p, x + 226, y + 48, .52, squares=True, w=3)
            for j, n in enumerate(("1", "2", "3")):
                p.box(x + 34 + j * 58, y + 88, 46, 46, w=3)
                p.write(x + 57 + j * 58, y + 121, n, 26, anchor="middle", bold=True)
        elif i == 1:
            for j in range(3):
                p.circle(x + 58 + j * 66, y + 110, 20, w=3, ry=24)
                p.stroke([(x + 34 + j * 66, y + 156), (x + 40 + j * 66, y + 142), (x + 76 + j * 66, y + 142), (x + 82 + j * 66, y + 156)], w=3)
            p.arrow(x + 240, y + 122, x + 290, y + 122, head=14)
            tee(p, x + 300, y + 74, .43, BLUE, squares=True, w=3)
        elif i == 2:
            for j in range(6):
                bx = x + 34 + j * 60
                if j == 2:
                    p.dashes((bx, y + 92), (bx + 44, y + 92), (bx + 44, y + 136), (bx, y + 136), (bx, y + 92), colour=ORANGE, w=3)
                    p.write(bx + 22, y + 124, "?", 30, ORANGE, "middle", bold=True)
                else:
                    p.shade(bx, y + 92, 44, 44, ORANGE if j == 4 else YELLOW, gap=8, opacity=.8)
                    p.box(bx, y + 92 + (12 if j == 4 else 0), 44, 44, ORANGE if j == 4 else INK, w=3)
        elif i == 3:
            tee(p, x + 44, y + 70, .43, stripes=5, w=3)
            tee(p, x + 234, y + 70, .43, BLUE, stripes=5, w=3)
            p.line(x + 176, y + 78, x + 176, y + 162, w=4)
            for j in range(5):
                p.line(x + 176, y + 82 + j * 19, x + (198 if j % 2 == 0 else 190), y + 82 + j * 19, w=3)
        elif i == 4:
            p.tick(x + 58, y + 114, 20)
            p.write(x + 128, y + 134, "!", 58, YELLOW, "middle", bold=True)
            p.cross(x + 198, y + 114, 18)
            p.box(x + 250, y + 90, 140, 50, w=3, r=8)
            p.write(x + 320, y + 124, "why: ...", 24, anchor="middle", fit=130)
        else:
            p.stroke([(x + 130, y + 92), (x + 96, y + 80), (x + 58, y + 84), (x + 38, y + 112), (x + 56, y + 142), (x + 96, y + 148), (x + 128, y + 134)], w=4)
            p.line(x + 130, y + 92, x + 126, y + 72, w=4)
            p.line(x + 130, y + 92, x + 110, y + 98, w=4)
            p.write(x + 176, y + 126, "before | now", 27, fit=230)
        if i % 3 < 2:
            p.arrow(x + 432, y + 145, x + 468, y + 145, head=14)
    p.stroke([(1226, 484), (1226, 511), (274, 511), (274, 532)], w=4)
    p.line(274, 534, 262, 520, w=4)
    p.line(274, 534, 286, 520, w=4)
    p.dashes((62, 876), (1438, 876), (1438, 950), (62, 950), (62, 876))
    p.write(750, 924, "“We could not check it” never counts as a pass.", 30, anchor="middle", fit=1330)


def ruler(p):
    p.title("Why dress people in a test shirt first?", "A real case from December 24, 2026. The green top came out too light.")
    p.write(62, 236, "With only the product", 34, bold=True)
    p.box(62, 262, 620, 480, r=18)
    p.shade(116, 330, 190, 190, GREEN, gap=9, opacity=.95)
    p.box(116, 330, 190, 190, w=3.4)
    p.arrow(330, 425, 408, 425)
    p.shade(434, 330, 190, 190, GREEN, gap=24, opacity=.55)
    p.box(434, 330, 190, 190, BLUE, w=3.4)
    p.write(211, 562, "product photo", 24, GRAY, "middle")
    p.write(529, 562, "AI preview", 24, GRAY, "middle")
    p.write(372, 640, "Is it the light in the room?", 27, anchor="middle", fit=590)
    p.write(372, 684, "The photo? The AI? Nobody knows.", 27, anchor="middle", fit=590)

    p.write(818, 236, "With the test shirt, same person", 34, bold=True)
    p.shade(824, 268, 608, 468, YELLOW, gap=24, opacity=.16)
    p.box(818, 262, 620, 480, r=18)
    for i, (name, c) in enumerate((("white", PENCIL), ("blue", BLUE), ("yellow", YELLOW), ("green", GREEN))):
        x = 862 + i * 140
        faded = name == "green"
        for y, gap in ((318, 8), (428, 20 if faded else 8)):
            if name != "white":
                p.shade(x, y, 84, 84, c, gap=gap, opacity=.6 if faded and y > 400 else .95)
            p.box(x, y, 84, 84, ORANGE if faded and y > 400 else INK, w=3.4)
        p.write(x + 42, 552, name, 23, ORANGE if faded else GRAY, "middle", bold=faded)
        (p.cross if faded else p.tick)(x + 42, 584, 13)
    p.write(1128, 648, "White is still white. Only green is", 27, anchor="middle", fit=600)
    p.write(1128, 692, "lighter. So it is not the room.", 27, anchor="middle", fit=600)

    p.write(60, 838, "The ruler showed it before we tried the green top.", 38, bold=True)
    p.write(62, 888, "On both people the green squares were already lighter. The Orchard Check Top then came out lighter too.", 24, GRAY)
    p.write(62, 926, "Drawing, not to scale. Top row: as printed. Bottom row: as it came back.", 21, GRAY)


def one_check(p):
    p.title("One real check, start to finish", "Real Clothsy try-ons of one adult who agreed, in a normal room at home. Drawn here, not shown.")
    cols = [("1", "First go", "We sent a flat drawing\nof the test shirt. It\ncame back as a skirt."),
            ("2", "Second go", "We redrew it like a\nshop photo. Now it is\nworn as a shirt."),
            ("3", "The product", "The Harbor Stripe Tee,\nsame person. At first\nglance it looks fine.")]
    for i, (n, name, text) in enumerate(cols):
        x = 62 + i * 320
        p.box(x, 190, 290, 560, r=18)
        p.write(x + 24, 246, name, 30, bold=True)
        p.number(x + 252, 236, n)
        p.write(x + 24, 646, text, 21.5, GRAY, fit=258)
        fx, fy, s = x + 45, 318, .88
        person(p, fx, fy, s, w=3, below=304 if i == 0 else 222)
        if i == 0:
            cut = [(51, 146), *TEE[10:], *TEE[:8], (149, 146)]
            p.stroke([(fx + a * s, fy + b * s) for a, b in cut], w=3)
            skirt(p, fx, fy, s, w=4)
        elif i == 1:
            tee(p, fx, fy, s, squares=True, w=3)
        else:
            tee(p, fx, fy, s, BLUE, stripes=10, w=3)
        if i < 2:
            p.arrow(x + 294, 460, x + 316, 460, head=10)
    p.arrow(996, 460, 1018, 460, head=10)
    p.shade(1032, 196, 400, 548, ORANGE, gap=26, opacity=.13)
    p.box(1026, 190, 412, 560, r=18)
    p.write(1050, 246, "Count the stripes", 30, bold=True, fit=310)
    p.number(1400, 236, "4")
    for j in range(11):
        y = 318 + j * 27
        p.stroke([(1066, y), (1196, y)], w=9, amp=1)
        if j < 10:
            p.stroke([(1268, y + j * 2.7), (1398, y + j * 2.7)], BLUE, w=9, amp=1)
    p.write(1131, 648, "11", 54, anchor="middle", bold=True)
    p.write(1333, 648, "10", 54, ORANGE, "middle", bold=True)
    p.write(1131, 688, "product", 23, GRAY, "middle")
    p.write(1333, 688, "AI preview", 23, GRAY, "middle")
    p.write(1232, 728, "to the same hem", 21, GRAY, "middle")
    p.write(60, 832, "“The preview shows 10 stripes. The product has 11.”  Check by hand.", 35, bold=True)
    p.write(62, 884, "The checker got this wrong at first. We fixed it on this very picture, so it is an example and not a score.", 23.5, GRAY)
    p.write(62, 922, "All 28 squares were in place on the second go. One small number still changed, and the checker missed that.", 23.5, GRAY)


def system(p):
    p.title("How it runs", "Next.js and TypeScript. One app, one checker, one way to spend money.")
    p.box(62, 200, 250, 170, r=14)
    p.write(187, 250, "shop worker", 28, anchor="middle", bold=True)
    p.write(187, 290, "picks products\nand people", 22, GRAY, "middle", fit=230)
    p.arrow(320, 285, 376, 285)
    p.box(388, 200, 270, 170, r=14)
    p.write(523, 250, "engine", 30, anchor="middle", bold=True)
    p.write(523, 290, "test shirt first,\nthen the products", 22, GRAY, "middle", fit=250)
    p.arrow(666, 285, 722, 285)
    p.shade(738, 204, 292, 162, YELLOW, gap=20, opacity=.24)
    p.box(734, 200, 300, 170, r=14)
    p.write(884, 250, "credit ledger", 30, anchor="middle", bold=True)
    p.write(884, 290, "budget left? already\npaid? a typed yes?", 22, GRAY, "middle", fit=280)
    p.arrow(1042, 285, 1098, 285)
    p.box(1110, 170, 328, 230, BLUE, r=14)
    p.write(1274, 220, "Clothsy API", 32, anchor="middle", bold=True)
    p.write(1274, 260, "upload 2 pictures\ncreate try-on + key\npoll, then download", 22, GRAY, "middle", fit=300)
    p.write(1274, 376, "15 to 26 s", 22, BLUE, "middle", bold=True)

    p.arrow(1274, 408, 1274, 484)
    p.box(1110, 496, 328, 150, r=14)
    p.write(1274, 546, "saved picture", 30, anchor="middle", bold=True)
    p.write(1274, 584, "unchanged, named\nby its SHA-256", 22, GRAY, "middle", fit=300)
    p.arrow(1102, 571, 1046, 571)
    p.shade(708, 470, 322, 202, GREEN, gap=20, opacity=.2)
    p.box(704, 466, 330, 210, r=14)
    p.write(869, 516, "checker", 32, anchor="middle", bold=True)
    p.write(869, 556, "place, color, length,\noutline, print, emblem.\nPlain math, no AI model", 22, GRAY, "middle", fit=310)
    p.arrow(696, 571, 640, 571)
    p.box(388, 496, 240, 150, r=14)
    p.write(508, 546, "verdict", 30, anchor="middle", bold=True)
    p.write(508, 584, "one of three, with\na plain reason", 22, GRAY, "middle", fit=226)
    p.arrow(380, 571, 324, 571)
    p.box(62, 466, 250, 210, r=14)
    p.write(187, 516, "TryOnGate", 28, anchor="middle", bold=True)
    p.write(187, 556, "in the shop: shows\nthe preview or the\nnormal photo", 22, GRAY, "middle", fit=236)

    p.dashes((62, 736), (1438, 736), (1438, 862), (62, 862), (62, 736))
    p.write(92, 786, "free ways in", 25, bold=True)
    p.write(300, 786, "Simulated: our own drawings with planted fibs.", 24, GRAY, fit=1100)
    p.write(300, 830, "Replay: real Clothsy results, saved unchanged. Both skip the ledger and never call Clothsy.", 24, GRAY, fit=1130)
    p.write(60, 936, "No AI judges the AI. If a check cannot be done, it says so.", 36, bold=True)


def crying_wolf(p):
    p.title("The checker used to cry wolf", "40 honest pictures in each row. Orange ones were wrongly called a fib. Simulated pictures.")
    rows = [("test shirt", "first run", "shirts-first-set-b"), ("", "now", "shirts-now"), ("products", "first run", "products-first-set-b"), ("", "now", "products-now")]
    for i, (kind, when, name) in enumerate(rows):
        r = RESULTS[name]["honest"]["falseAlarm"]
        assert r["of"] == 40, name
        y = 214 + i * 122 + (i // 2) * 34
        if kind:
            p.write(62, y + 42, kind, 30, bold=True)
        p.write(382, y + 42, when, 26, GRAY, "end")
        for j in range(40):
            x = 410 + j % 20 * 43
            yy = y - 6 + j // 20 * 43
            if j < r["hits"]:
                p.shade(x, yy, 32, 32, ORANGE, gap=6, opacity=.9)
            p.box(x, yy, 32, 32, ORANGE if j < r["hits"] else PENCIL, w=2.6)
        p.write(1300, y + 48, f"{r['hits']} of 40", 36, ORANGE if when == "first run" else INK, bold=True)
    now, first = RESULTS["shirts-now"]["fibs"]["wronglyPassed"], RESULTS["shirts-first-set-b"]["fibs"]["wronglyPassed"]
    p.write(60, 806, "A checker that shouts at everything is useless, so this came first.", 34, bold=True)
    p.write(62, 856, f"What did not get better: on the test shirt it still misses {now['hits']} of {now['of']} fibs. The first run missed {first['hits']} of {first['of']}.", 23.5, GRAY)
    p.write(62, 894, "Each run used pictures nobody had drawn before. We had studied the first ones by then, so the kind of", 23.5, GRAY)
    p.write(62, 928, "picture was no longer new to us. These numbers describe our checker, not Clothsy.", 23.5, GRAY)


def one_credit(p):
    p.title("One credit, spent once", "What happens between “Start” and a paid try-on.")
    p.box(62, 300, 262, 200, r=14)
    p.write(193, 352, "the request", 29, anchor="middle", bold=True)
    p.write(193, 392, "photo + garment\n+ title + try", 22, GRAY, "middle", fit=250)
    p.write(193, 472, "→ one SHA-256 key", 22, anchor="middle", fit=252)
    p.arrow(332, 400, 372, 400, head=13)
    asks = [("Paid for it before?", "yes: use the saved picture", "0 credits", GREEN), ("Still being made?", "yes: wait for that one", "0 credits", GREEN), ("Over the budget?", "yes: send nothing", "0 credits", GREEN)]
    for i, (q, a, cost, c) in enumerate(asks):
        x = 382 + i * 284
        p.box(x, 300, 226, 200, r=14)
        p.write(x + 113, 384, "\n".join(q.rsplit(" ", 1)), 25, anchor="middle", bold=True, fit=216)
        p.write(x + 255, 384, "no", 21, GRAY, "middle")
        p.arrow(x + 113, 508, x + 113, 566, GREEN)
        p.write(x + 113, 604, "\n".join((a.split(": ")[0] + ":", *a.split(": ")[1].rsplit(" ", 1 if i != 1 else 2)[:1], a.split(": ")[1][len(a.split(": ")[1].rsplit(" ", 1 if i != 1 else 2)[0]) + 1:])), 22, GRAY, "middle", fit=236)
        p.write(x + 113, 716, cost, 25, GREEN, "middle", bold=True)
        p.arrow(x + 234, 402, x + 276, 402, head=13)
    p.shade(1238, 304, 196, 192, YELLOW, gap=18, opacity=.3)
    p.box(1234, 300, 204, 200, r=14)
    p.write(1336, 376, "create the\ntry-on", 28, anchor="middle", bold=True, fit=194)
    p.write(1336, 472, "1 credit", 26, anchor="middle", bold=True)
    p.dashes((1336, 508), (1336, 640), colour=ORANGE, w=3)
    p.write(1336, 676, "line drops?", 23, ORANGE, "middle", bold=True)
    p.write(1336, 712, "same key again", 22, GRAY, "middle", fit=220)
    p.write(60, 838, "29 real try-ons, 29 credits, no double charge.", 38, bold=True)
    p.write(62, 888, "From the command line, a person must also type “yes” after seeing the price. The public site has no key at all.", 23.5, GRAY)


SET = {"glance": glance, "ruler": ruler, "one-real-check": one_check, "system": system, "crying-wolf": crying_wolf, "one-credit": one_credit}

if __name__ == "__main__":
    out = ROOT / "public/pictures"
    only = sys.argv[1:]
    render({k: v for k, v in SET.items() if not only or k in only}, out)
    if not only or "thumbnail" in only:
        render({"thumbnail": thumbnail}, out, w=7, amp=2.4)
