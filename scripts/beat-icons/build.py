# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools==4.69.1", "skia-pathops==0.9.2"]
# ///
"""Builds the app's own icons from drawings.json. Run it after changing a drawing:

    uv run scripts/beat-icons/build.py

One set of drawings makes two outputs, so the app and the widgets can't drift:

- assets/fonts/BeatIcons.ttf and src/theme/beatGlyphs.ts, for the app
- targets/todo-widget/BeatIcons.swift, for the widgets, which draw the same
  outlines as shapes (an extension has no fonts of the app's). It holds the icons
  the widget's own Swift names as `BeatIcon.<name>`, found by reading it.

`src/__tests__/beatIcons.test.ts` fails when an output is older than the drawings.

A drawing is on a 24-unit grid, y down, and is made of:

  shapes     closed outlines, filled in the solid version
  lines      open strokes, the same in both
  details    strokes inside a shape, cut out of the solid version
  marks      small filled shapes inside a shape, cut out of the solid version
  dots       [x, y, r] inside a shape, cut out of the solid version
  outerDots  [x, y, r] outside every shape, the same in both
  weight     stroke width, when the usual 2.3 is wrong for it
  turn       degrees to rotate the whole drawing

A shape is an SVG path, {"rect": [x, y, w, h, r]} or {"circle": [x, y, r]}.
"""
import hashlib
import json
import re
from pathlib import Path

import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.misc.transform import Transform
from fontTools.pens.basePen import BasePen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.svgLib.path import parse_path

ROOT = Path(__file__).resolve().parents[2]
DRAWINGS = Path(__file__).with_name("drawings.json")
FONT = ROOT / "assets/fonts/BeatIcons.ttf"
GLYPHS = ROOT / "src/theme/beatGlyphs.ts"
WIDGET = ROOT / "targets/todo-widget"
SWIFT = WIDGET / "BeatIcons.swift"

WEIGHT = 2.3
UNIT = 100  # font units to one grid unit
EM = 24 * UNIT
# The box sits so its middle is level with the middle of a capital letter, which
# is what lines an icon up with the words when it is drawn inside a line of text.
DESCENT = 360
ASCENT = EM - DESCENT
FIRST_GLYPH = 0xE001


def svg_of(shape):
    if isinstance(shape, str):
        return shape
    if "circle" in shape:
        x, y, r = shape["circle"]
        return f"M{x - r} {y}a{r} {r} 0 1 0 {2 * r} 0a{r} {r} 0 1 0 {-2 * r} 0z"
    x, y, w, h, r = shape["rect"]
    return (
        f"M{x + r} {y}h{w - 2 * r}a{r} {r} 0 0 1 {r} {r}v{h - 2 * r}a{r} {r} 0 0 1 {-r} {r}"
        f"h{-(w - 2 * r)}a{r} {r} 0 0 1 {-r} {-r}v{-(h - 2 * r)}a{r} {r} 0 0 1 {r} {-r}z"
    )


def outline(shape, turn):
    """The path at 100 units to the grid, so rounding and joins are worked out at the font's own size."""
    path = pathops.Path()
    move = Transform().scale(UNIT).translate(12, 12).rotate(turn * 3.141592653589793 / 180).translate(-12, -12)
    parse_path(svg_of(shape), TransformPen(path.getPen(), move))
    return path


def stroked(shape, turn, weight):
    path = outline(shape, turn)
    path.stroke(weight * UNIT, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    path.convertConicsToQuads()
    return path


def join(paths):
    """One at a time, putting the holes' direction right after each. All at once in an
    OpBuilder leaves a ring where a fill meets its own stroke, and a step that
    skips `fix_winding` loses the holes at the next one."""
    joined = paths[0] if paths else pathops.Path()
    for path in paths[1:]:
        joined = pathops.op(joined, path, pathops.PathOp.UNION, fix_winding=True)
    return joined


def versions(drawing):
    turn, weight = drawing.get("turn", 0), drawing.get("weight", WEIGHT)
    dot = lambda d: outline({"circle": d}, turn)
    shapes = drawing.get("shapes", [])
    lines = [stroked(s, turn, weight) for s in [*shapes, *drawing.get("lines", [])]]
    inside = [
        *[stroked(s, turn, weight) for s in drawing.get("details", [])],
        *[outline(s, turn) for s in drawing.get("marks", [])],
        *[dot(d) for d in drawing.get("dots", [])],
    ]
    outside = [dot(d) for d in drawing.get("outerDots", [])]
    plain = join([*lines, *inside, *outside])
    solid = join([*lines, *[outline(s, turn) for s in shapes]])
    if inside:
        solid = pathops.op(solid, join(inside), pathops.PathOp.DIFFERENCE, fix_winding=True)
    return plain, join([solid, *outside])


class WordsPen(BasePen):
    """The outline as "M x y L x y Q cx cy x y C ... Z", every token spaced, for BeatIcons.swift to read."""

    def __init__(self):
        super().__init__(None)
        self.words = []

    def add(self, letter, *points):
        self.words += [letter, *(str(round(v)) for p in points for v in p)]

    def _moveTo(self, p): self.add("M", p)
    def _lineTo(self, p): self.add("L", p)
    def _curveToOne(self, a, b, p): self.add("C", a, b, p)
    def _qCurveToOne(self, a, p): self.add("Q", a, p)
    def _closePath(self): self.add("Z")
    def _endPath(self): self.add("Z")


def words(path):
    pen = WordsPen()
    path.draw(pen)
    return " ".join(pen.words)


def glyph(path):
    pen = TTGlyphPen(None)
    # y up, and TrueType's quadratic curves, turning the other way round.
    path.draw(TransformPen(Cu2QuPen(pen, 1.0, reverse_direction=False), (1, 0, 0, -1, 0, ASCENT)))
    return pen.glyph()


def build_font(icons):
    order = [".notdef", *[name + version for name in icons for version in ("", ".solid")]]
    codes = {name: FIRST_GLYPH + i for i, name in enumerate(order[1:])}
    glyphs = {".notdef": TTGlyphPen(None).glyph()}
    for name, (plain, solid) in icons.items():
        glyphs[name], glyphs[name + ".solid"] = glyph(plain), glyph(solid)
    fb = FontBuilder(EM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({code: name for name, code in codes.items()})
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics({n: (EM, fb.font["glyf"][n].xMin if hasattr(fb.font["glyf"][n], "xMin") else 0) for n in order})
    fb.setupHorizontalHeader(ascent=ASCENT, descent=-DESCENT)
    fb.setupNameTable({"familyName": "BeatIcons", "styleName": "Regular", "psName": "BeatIcons"})
    fb.setupOS2(sTypoAscender=ASCENT, sTypoDescender=-DESCENT, sTypoLineGap=0, usWinAscent=ASCENT, usWinDescent=DESCENT)
    fb.setupPost()
    # A fixed date, so building twice from the same drawings gives the same file.
    fb.font["head"].created = fb.font["head"].modified = 3_849_984_000
    fb.font.recalcTimestamp = False
    fb.save(FONT)
    return codes


def main():
    drawings = json.loads(DRAWINGS.read_text())
    stamp = hashlib.sha256(DRAWINGS.read_bytes()).hexdigest()
    icons = {name: versions(drawings[name]) for name in sorted(drawings)}

    FONT.parent.mkdir(parents=True, exist_ok=True)
    codes = build_font(icons)
    font_stamp = hashlib.sha256(FONT.read_bytes()).hexdigest()
    rows = "\n".join(f"  {name}: [0x{codes[name]:x}, 0x{codes[name + '.solid']:x}]," for name in icons)
    GLYPHS.write_text(
        "// Generated by scripts/beat-icons/build.py. Don't edit: change drawings.json and rebuild.\n"
        f"// drawings {stamp}\n// font {font_stamp}\n\n"
        "/** Each icon's outlined and solid glyph in assets/fonts/BeatIcons.ttf. */\n"
        f"export const BEAT_GLYPHS = {{\n{rows}\n}} as const satisfies Record<string, readonly [number, number]>;\n"
    )

    used = set()
    for file in WIDGET.glob("*.swift"):
        if file != SWIFT:
            used |= set(re.findall(r"\bBeatIcon\.([a-z]\w*)", file.read_text()))
    missing = sorted(used - set(icons))
    if missing:
        raise SystemExit(f"The widget names icons that aren't drawn: {', '.join(missing)}")
    names = sorted(used)
    cases = "\n".join(f"    case {n}" for n in names)
    table = lambda i: "\n".join(f'    .{n}: "{words(icons[n][i])}",' for n in names)
    SWIFT.write_text(
        "// Generated by scripts/beat-icons/build.py. Don't edit: change drawings.json and rebuild.\n"
        f"// drawings {stamp}\n\n"
        "import SwiftUI\n\n"
        "/// The app's own icons, the ones the widgets use. `BeatIconShape` draws one.\n"
        f"enum BeatIcon: String {{\n{cases}\n}}\n\n"
        "/// Outlines on a 2400-unit square, y down: M, L, Q, C and Z, every token spaced.\n"
        f"let beatIconOutlines: [BeatIcon: String] = [\n{table(0)}\n]\n\n"
        f"let beatIconSolids: [BeatIcon: String] = [\n{table(1)}\n]\n"
    )
    print(f"{len(icons)} icons, {len(names)} of them in the widgets")


if __name__ == "__main__":
    main()
