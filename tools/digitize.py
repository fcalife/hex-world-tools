"""One-off: turn the painted map (data/map-source.webp) into data/map.json.

Each hex is classified by k-nearest-neighbours on (mean colour, texture),
trained on hand-picked rectangles of known terrain. Expect mistakes near
labels, borders and coasts; the GM paint tool is the source of truth after this.

Usage: python tools/digitize.py [preview.png]
"""
import json, math, sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "map-source.webp"

# Grid fitted to the 2000x1500 image from brightness-profile periodicity.
# Flat-topped hexes, odd columns shifted down half a row ("odd-q").
GRID = {"orientation": "flat", "layout": "odd-q", "cols": 143, "rows": 93,
        "origin": [-0.28, -0.74], "colSpacing": 14.018, "rowSpacing": 16.188, "size": 9.345}

TERRAIN = {"w": "water", "p": "plains", "f": "forest", "j": "jungle", "d": "desert",
           "b": "badlands", "m": "mountains", "s": "snow", "t": "tundra", "x": "blight",
           "v": "volcanic"}

TRAIN = [  # (code, x0, y0, x1, y1) in image pixels
    ("w", 1150, 300, 1450, 450), ("w", 1480, 300, 1560, 370), ("w", 620, 560, 690, 620),
    ("w", 1000, 1360, 1150, 1430), ("w", 20, 880, 90, 980), ("w", 1660, 100, 1720, 160),
    ("w", 560, 1280, 640, 1330),
    ("p", 760, 320, 840, 380), ("p", 1480, 860, 1600, 930), ("p", 650, 1100, 780, 1160), ("p", 160, 860, 230, 960),
    ("f", 380, 450, 480, 520), ("f", 860, 760, 980, 840), ("f", 1880, 600, 1960, 680), ("f", 80, 1160, 170, 1240),
    ("j", 640, 100, 700, 160), ("j", 860, 100, 940, 180),
    ("d", 140, 300, 280, 380), ("d", 480, 260, 600, 340),
    ("b", 430, 100, 500, 150), ("b", 1300, 1100, 1420, 1180), ("b", 640, 950, 700, 990),
    ("m", 1300, 920, 1400, 980), ("m", 1830, 1000, 1940, 1060), ("m", 1000, 1240, 1100, 1290),
    ("s", 800, 880, 880, 940),
    ("t", 1170, 820, 1270, 880), ("t", 1150, 650, 1250, 700),
    ("x", 300, 880, 380, 960), ("x", 480, 920, 540, 960),
    ("v", 1170, 1180, 1220, 1250), ("v", 900, 480, 960, 500),
]


def center(c, r):
    return (GRID["origin"][0] + GRID["colSpacing"] * c,
            GRID["origin"][1] + GRID["rowSpacing"] * (r + (c & 1) * 0.5))


def features(px, w, h, x, y):
    # disc of radius ~0.6 hex size, staying clear of the drawn grid lines
    pts = [px[int(x + dx), int(y + dy)] for dx in range(-6, 7) for dy in range(-6, 7)
           if dx * dx + dy * dy <= 30 and 0 <= x + dx < w and 0 <= y + dy < h]
    if len(pts) < 20:
        return None
    n = len(pts)
    mean = [sum(p[i] for p in pts) / n for i in range(3)]
    lum = [0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2] for p in pts]
    lm = sum(lum) / n
    std = math.sqrt(sum((v - lm) ** 2 for v in lum) / n)
    return mean + [std * 1.5]  # weight texture a bit more than one colour channel


def main():
    im = Image.open(SRC).convert("RGB")
    px, (w, h) = im.load(), im.size
    feats = {}
    for c in range(GRID["cols"]):
        for r in range(GRID["rows"]):
            f = features(px, w, h, *center(c, r))
            if f:
                feats[c, r] = f

    train = [(code, f) for (c, r), f in feats.items()
             for code, x0, y0, x1, y1 in TRAIN if x0 <= center(c, r)[0] <= x1 and y0 <= center(c, r)[1] <= y1]

    def classify(f, k=5):
        near = sorted(train, key=lambda t: sum((a - b) ** 2 for a, b in zip(f, t[1])))[:k]
        codes = [t[0] for t in near]
        return max(set(codes), key=codes.count)

    def code(c, r):
        x, y = center(c, r)
        if (c, r) not in feats or (x < 1000 and y > 1415):  # edge slivers, scale-bar caption
            return "w"
        return classify(feats[c, r])

    rows = ["".join(code(c, r) for c in range(GRID["cols"])) for r in range(GRID["rows"])]
    out = {"image": SRC.name, "grid": GRID, "terrainTypes": TERRAIN, "terrain": rows}
    (ROOT / "data" / "map.json").write_text(json.dumps(out, indent=1))
    print(f"{len(train)} training hexes, {len(feats)} classified")

    if len(sys.argv) > 1:  # preview: terrain colours over the original
        colors = {"w": (40, 90, 160), "p": (170, 190, 60), "f": (30, 100, 30), "j": (0, 140, 120),
                  "d": (230, 200, 120), "b": (220, 100, 70), "m": (120, 80, 50), "s": (240, 240, 250),
                  "t": (215, 205, 170), "x": (140, 60, 180), "v": (200, 30, 20)}
        overlay = Image.new("RGB", im.size)
        d = ImageDraw.Draw(overlay)
        for r, row in enumerate(rows):
            for c, code in enumerate(row):
                d.regular_polygon((*center(c, r), GRID["size"]), 6, fill=colors[code], outline=(0, 0, 0))
        Image.blend(im, overlay, 0.6).save(sys.argv[1])


if __name__ == "__main__":
    main()
