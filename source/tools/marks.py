#!/usr/bin/env python3
"""Draw the five suite marks as siblings of the logo, and the ascent line that climbs every mountain.

In the logo (src/lib/logo.json) a flask is the snow-capped summit of a mountain range. Each suite puts
its own object in the flask's place, as one solid white shape cut by the same snow line:

  lab-notebook      a ring-bound notebook
  literature-hub    an open book
  hpc-workbench     a microscope
  structure-studio  a double helix
  paper-kit         a pen nib

The range below is the logo's own path, so all six marks share one ground and one size; its colours are
the suite's, so the launcher icons can be told apart at a glance. Needs shapely. Every shape is
reduced to a single filled path (even-odd), which works as an icon, a mask or a one-colour glyph.

The ascent line is a trail that starts wide at the foot and narrows up to the snow. It is written into
src/lib/logo.json: "route" (the trail over the logo's range), "cut" (the range with the trail left out, for
one-colour marks), "hubRoute" (on the mountains of the project map, in units of their radius) and
"landRoute" (on the landscape behind the pages, in the units of RIDGES in src/suite-theme.js).

  python tools/marks.py                                  # rewrite both files in src/lib
  python tools/marks.py --out /tmp/marks.json --tolerance 0.02
"""
import argparse
import json
import math
import re
from pathlib import Path

from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
# the flask's own snow line, right to left; outside the teeth it goes on at the same slope
SNOW = [(69.2, 52), (60.4, 60.2), (55.2, 52.6), (50, 60.4), (44.8, 52.6), (39.6, 60.2), (30.8, 52)]
ABOVE = Polygon([(0, 0), (122, 0), (122, 2.8)] + SNOW + [(0, 23.3)])


def rbox(x0, y0, x1, y1, r):
    return box(x0 + r, y0 + r, x1 - r, y1 - r).buffer(r, quad_segs=24)


def line(pts, w, cap="round"):
    return LineString(pts).buffer(w / 2, quad_segs=24, cap_style=cap, join_style="round")


def bez(p0, p1, p2, p3, n=40):
    return [tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d
                  for a, b, c, d in zip(p0, p1, p2, p3)) for t in (i / n for i in range(n + 1))]


def mirror(g):
    return affinity.scale(g, xfact=-1, origin=(50, 0))


def notebook():
    body = rbox(33, 13.5, 69.2, 70, 4.5)
    rings = [rbox(26.6, y, 38, y + 4.2, 2.1) for y in (20.2, 30.2, 40.2)]
    lines = [line([(47.5, 24.5), (60.5, 24.5)], 4.6), line([(47.5, 34), (56, 34)], 4.6)]
    return unary_union([body] + rings).difference(unary_union(lines))


def book():
    page = Polygon(bez((50, 23.5), (44.5, 18.2), (36.5, 16.4), (27.5, 16.4)) + [(27.5, 70), (50, 70)])
    page = page.buffer(-1.6).buffer(1.6, quad_segs=24)
    slit = line([(50, 18), (50, 45.5)], 4.4)
    return unary_union([page, mirror(page), box(48, 26, 52, 70)]).difference(slit)


def microscope():
    tube = rbox(34.5, 17.6, 48.5, 34.4, 2.6)
    eye = rbox(38, 13.5, 45, 22, 1.2)
    lens = rbox(38.4, 30, 44.6, 39, 1.4)
    c, r = (45.6, 40.6), 17
    arm = line([(c[0] + r * math.cos(a), c[1] + r * math.sin(a)) for a in (math.radians(-96 + 3.1 * i) for i in range(50))], 7, "flat")
    stage = rbox(32, 42, 50.5, 46, 1.6)
    foot = rbox(30.8, 49.2, 69.2, 70, 1.6)
    return unary_union([tube, eye, lens, arm, stage, foot])


def helix():
    amp, half, top = 13.6, 24.5, 15.2
    ys = [top + i * .5 for i in range(int((52 - top) / .5) + 1)]
    strand = lambda s: LineString([(50 + s * amp * math.cos(math.pi * (y - top) / half), y) for y in ys])
    a, b = strand(1), strand(-1)
    fat = lambda l, x: l.buffer(x / 2, quad_segs=24, cap_style="round")
    front, back = fat(a, 5.4), fat(b, 5.4).difference(fat(a, 5.4 + 5.6).intersection(box(0, 0, 122, 38)))
    rungs = [line([(50 - x, y), (50 + x, y)], 3, "flat") for y, x in ((18.4, 11), (39.6, 12))]
    snow = Polygon([(35.5, 48.5), (64.5, 48.5), (69.2, 52), (69.2, 70), (30.8, 70), (30.8, 52)])
    return unary_union([front, back, snow] + rungs)


def nib():
    side = bez((50, 13.2), (53.6, 25), (67.4, 32), (69.2, 52)) + [(69.2, 70), (50, 70)]
    half = Polygon(side)
    slit = unary_union([line([(50, 23), (50, 39)], 3.8), Point(50, 39.5).buffer(5, quad_segs=32)])
    return unary_union([half, mirror(half)]).difference(slit)


# object, drawing, and the three colours of its range (the logo's own is cyan, blue, violet)
MARKS = {
    "lab-notebook": ("a ring-bound notebook", notebook, ("#7CCBFF", "#3F86FF", "#4A55FF")),
    "literature-hub": ("an open book", book, ("#C9FF3D", "#3DF58B", "#1FD6C1")),
    "hpc-workbench": ("a microscope", microscope, ("#FFE45C", "#FFB02E", "#FF7A3D")),
    "structure-studio": ("a double helix", helix, ("#FF6AE0", "#C653FF", "#7A5CFF")),
    "paper-kit": ("a pen nib", nib, ("#FFA36B", "#FF5F7E", "#E33FA0")),
}


def trail(pts, w0, w1, n=30):
    """A closed shape along a chain of cubic curves, w0 wide at its start and w1 at its end."""
    q, p0 = [], pts[0]
    for i in range(1, len(pts), 3):
        q += bez(p0, *pts[i:i + 3], n=n)[: None if i + 3 >= len(pts) else -1]
        p0 = pts[i + 2]
    run = [0]
    for a, b in zip(q, q[1:]):
        run.append(run[-1] + math.dist(a, b))
    left, right = [], []
    for i, (x, y) in enumerate(q):
        a, b = q[max(0, i - 1)], q[min(len(q) - 1, i + 1)]
        d = math.dist(a, b) or 1
        w = (w0 + (w1 - w0) * (run[i] / run[-1]) ** .9) / 2
        nx, ny = -(b[1] - a[1]) / d * w, (b[0] - a[0]) / d * w
        left.append((x + nx, y + ny))
        right.append((x - nx, y - ny))
    return Polygon(left + right[::-1]).buffer(0)


def shape(d):
    """A path made of M, L, H, Q and Z as a polygon."""
    pts, cur = [], None
    for c, nums in re.findall(r"([MLHQ])([^MLHQZ]+)", d):
        v = [float(x) for x in re.findall(r"-?[\d.]+", nums)]
        if c == "Q":
            (ax, ay), (bx, by), (ex, ey) = cur, v[:2], v[2:]
            pts += [((1 - u) ** 2 * ax + 2 * (1 - u) * u * bx + u * u * ex, (1 - u) ** 2 * ay + 2 * (1 - u) * u * by + u * u * ey) for u in (k / 12 for k in range(1, 13))]
        elif c == "H":
            pts.append((v[0], cur[1]))
        else:
            pts += list(zip(v[::2], v[1::2]))
        cur = pts[-1]
    return Polygon(pts)


def routes(logo, tol):
    ground = shape(logo["range"]).buffer(logo["stroke"] / 2, quad_segs=12)          # as it is drawn, with its outline
    line = trail([(40, 84), (52, 80), (66, 78.5), (63.5, 74.3), (61, 70.6), (43, 72), (44, 68.4), (44.8, 65.8), (50, 66.5), (50, 59.6)], 5.2, 2.1)
    line = line.intersection(unary_union([ground, box(46, 59, 54, 70)]))             # it crosses the gap and meets the snow
    hub = trail([(-.2, 1.1), (.1, .8), (.62, .78), (.5, .52), (.4, .3), (-.42, .42), (-.34, .16), (-.3, .02), (-.18, .06), (-.19, -.12)], .2, .07)
    land = trail([(560, 344), (470, 330), (440, 318), (470, 296), (500, 276), (566, 282), (552, 256), (540, 236), (492, 244), (503, 218), (508, 204), (521, 206), (520, 175)], 9, 1.6)
    out = lambda g, k=1: path(affinity.scale(g, k, k, origin=(0, 0)), tol, None)
    return {"route": out(line), "cut": out(ground.difference(line.buffer(.15))), "hubRoute": path(hub, .004, None, 3), "landRoute": path(land, .12, None, 1)}


def path(g, tol, clip=ABOVE, digits=2):
    g = (g.intersection(clip) if clip is not None else g).simplify(tol)
    fmt = lambda v: (f"{v:.{digits}f}".rstrip("0").rstrip(".") or "0").replace("-0.", "-.")
    out = []
    for p in (g.geoms if hasattr(g, "geoms") else [g]):
        if p.area < (.5 if clip is not None else 1e-3):
            continue
        for ring in [p.exterior, *p.interiors]:
            out.append("M" + "L".join(f"{fmt(x)} {fmt(y)}" for x, y in list(ring.coords)[:-1]) + "Z")
    return "".join(out)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=ROOT / "src" / "lib" / "suite-marks.json", help="file for the suite marks (default src/lib/suite-marks.json)")
    ap.add_argument("--logo", type=Path, default=ROOT / "src" / "lib" / "logo.json", help="file with the logo, where the ascent line is written (default src/lib/logo.json)")
    ap.add_argument("--tolerance", type=float, default=.03, help="how far the paths may leave the drawn curves, in logo units (default 0.03)")
    a = ap.parse_args()
    data = {k: {"name": f"Suite mark: {n} as the snow-capped summit", "colours": list(c), "cap": path(f(), a.tolerance)}
            for k, (n, f, c) in MARKS.items()}
    a.out.write_text(json.dumps(data, indent=1) + "\n", encoding="utf-8")
    print("wrote", a.out, {k: len(v["cap"]) for k, v in data.items()})
    logo = json.loads(a.logo.read_text(encoding="utf-8"))
    r = routes(logo, a.tolerance)
    logo.update(r)
    a.logo.write_text(json.dumps(logo, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print("wrote", a.logo, {k: len(v) for k, v in r.items()})


if __name__ == "__main__":
    main()
