"""
Writes src/core/shirt/numeral-outlines.ts: the digits printed on the test shirt, as plain polygons.
The outlines come from Special Gothic Condensed One (SIL Open Font License, see node_modules/@fontsource).
Baking them means the shirt is drawn the same on every machine, with no font file. Usage: python scripts/bake-numerals.py
"""
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont

FONT = "node_modules/@fontsource/special-gothic-condensed-one/files/special-gothic-condensed-one-latin-400-normal.woff2"
OUT = "src/core/shirt/numeral-outlines.ts"
STEPS = 5

font = TTFont(FONT)
glyphs, cmap, cap = font.getGlyphSet(), font.getBestCmap(), font["OS/2"].sCapHeight


def contours(char):
    pen = DecomposingRecordingPen(glyphs)
    glyphs[cmap[ord(char)]].draw(pen)
    out, points = [], []
    for op, args in pen.value:
        if op == "moveTo":
            points = [args[0]]
        elif op == "lineTo":
            points.append(args[0])
        elif op == "qCurveTo":
            offs, end = list(args[:-1]), args[-1]
            for i, c in enumerate(offs):
                a = points[-1]
                b = end if i == len(offs) - 1 else ((c[0] + offs[i + 1][0]) / 2, (c[1] + offs[i + 1][1]) / 2)
                for s in range(1, STEPS + 1):
                    t = s / STEPS
                    points.append(tuple((1 - t) ** 2 * a[k] + 2 * t * (1 - t) * c[k] + t * t * b[k] for k in (0, 1)))
        elif op in ("closePath", "endPath"):
            if points[0] == points[-1]:
                points.pop()
            out.append(points)
        else:
            raise SystemExit(f"Unexpected {op}")
    return out


lines = []
for char in "0123456789":
    shape = contours(char)
    xs = [x for c in shape for x, _ in c]
    left, right = min(xs), max(xs)
    ys = [y for c in shape for _, y in c]
    low, high = min(ys), max(ys)
    # One height for every digit: the round ones lose their small overshoot.
    norm = [[[round((x - left) / cap, 4), round((high - y) / (high - low), 4)] for x, y in c] for c in shape]
    lines.append(f'  "{char}": {{ width: {round((right - left) / cap, 4)}, contours: {str(norm).replace(" ", "")} }},')

with open(OUT, "w", encoding="utf-8", newline="\n") as f:
    f.write("/** Made by scripts/bake-numerals.py from Special Gothic Condensed One (SIL Open Font License). Do not edit by hand. */\n")
    f.write("/** Outlines of one digit. Heights run from 0 (top) to 1 (bottom); widths use the same unit. */\n")
    f.write("export interface DigitOutline { width: number; contours: readonly (readonly (readonly [number, number])[])[] }\n\n")
    f.write("export const DIGITS: Readonly<Record<string, DigitOutline>> = {\n" + "\n".join(lines) + "\n};\n")
print("wrote", OUT)
