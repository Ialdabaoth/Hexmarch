#!/usr/bin/env python3
"""Hexmarch Atlas traced rivers (ATLAS_FORMAT.md "Rivers"): lay a module's own river courses over its built map.

    python3 -I modules/tools/atlas_rivers.py <module.json> <out>/atlas

atlas_convert.py takes the rivers from the world map's drainage, about 900 ft between points, which can miss a real bend
(the Bóinn at Trim runs on the wrong side of the castle). module.json atlas.rivers lists traced courses:
    {"name": "An Bhóinn", "via": [[53.556, -6.790], [53.555, -6.786], ...], "class": 3}
Each course replaces the stretch of the generated river it lies along: the river nearest both of its ends (one with the
same name first), from the point nearest its first end to the point nearest its last. A course whose ends are both more than
RANGE from any river is added as a river of its own ("class" 1 to 5, default 2). "name" picks the river by name first, and names an unnamed one.
Writes map.json "rivers". Run after atlas_convert.py (and the cache) and before atlas_roads.py, whose crossings read the rivers.
It touches no picture, so a traced course never redraws a map.
"""
import json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dymaxion import Face

RANGE = 3 * 5000  # feet: how far a traced end may lie from the river it splices into
STEP = 50         # feet between the points of a traced course once filled in


def densify(pts, step=STEP):
    """A traced course, filled in every `step` feet along a Catmull-Rom curve through its points (Isle of Mists 2026-11-15):
    the Atlas smooths every line with a moving average of +-2 points, which flattens bends between points 100-250 m apart,
    but barely touches points 50 ft apart. Heph's points stay on the line."""
    if len(pts) < 2: return [list(p) for p in pts]
    P = [pts[0]] + list(pts) + [pts[-1]]; out = [list(pts[0])]
    for k in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[k - 1], P[k], P[k + 1], P[k + 2]
        n = max(1, int(math.hypot(p2[0] - p1[0], p2[1] - p1[1]) // step))
        for s in range(1, n + 1):
            t = s / n; t2, t3 = t * t, t * t * t
            out.append([int(round(.5 * (2 * p1[i] + (p2[i] - p0[i]) * t + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 + (3 * p1[i] - p0[i] + p3[i] - 3 * p2[i]) * t3))) for i in (0, 1)])
    return out


def drawn(r, step=25):
    """A river's line as atlas.html draws it (curve(): moving average +-2 with the ends pinned, then centripetal Catmull-Rom),
    sampled about every `step` feet, so the baked water lies under the drawn line, not under the raw points."""
    n = len(r)
    p = [r[k] if k in (0, n - 1) else [sum(r[t][i] for t in range(max(0, k - 2), min(n, k + 3))) / (min(n, k + 3) - max(0, k - 2)) for i in (0, 1)] for k in range(n)]
    out = [p[0]]
    for q in range(n - 1):
        A, B, C, E = p[max(0, q - 1)], p[q], p[q + 1], p[min(n - 1, q + 2)]
        if q == 0: A = [2 * B[0] - C[0], 2 * B[1] - C[1]]
        if q + 2 > n - 1: E = [2 * C[0] - B[0], 2 * C[1] - B[1]]
        t = lambda u, v: max(1e-6, math.hypot(v[0] - u[0], v[1] - u[1]) ** .5); t1, t2, t3 = t(A, B), t(B, C), t(C, E)
        m1 = [(C[k] - B[k]) / t2 - (C[k] - A[k]) / (t1 + t2) + (B[k] - A[k]) / t1 for k in (0, 1)]
        m2 = [(C[k] - B[k]) / t2 - (E[k] - B[k]) / (t2 + t3) + (E[k] - C[k]) / t3 for k in (0, 1)]
        c1 = [B[k] + m1[k] * t2 / 3 for k in (0, 1)]; c2 = [C[k] - m2[k] * t2 / 3 for k in (0, 1)]
        m = max(1, int(math.hypot(C[0] - B[0], C[1] - B[1]) // step))
        for s in range(1, m + 1):
            u = s / m; v = 1 - u
            out.append([v ** 3 * B[k] + 3 * v * v * u * c1[k] + 3 * v * u * u * c2[k] + u ** 3 * C[k] for k in (0, 1)])
    return out

def anchor(rivers, tol=1):
    """Tributaries stay joined to the river they flow into (Heph 2026-11-29). A generated tributary ends on one of its parent's
    points, but the Atlas draws every river smoothed (drawn()), so the parent's line can pass 500-1700 ft from that point and
    the tributary stops short of it or crosses it. Each river end that lies on an inner point of another river (within `tol`
    feet) moves to the nearest point of that river's drawn line. Bigger rivers go first, so a parent is settled before its
    tributaries. An end already moved lies off the raw points, so running this twice changes nothing."""
    from shapely.geometry import LineString, Point
    order = sorted(range(len(rivers)), key=lambda k: (-rivers[k]['class'], -len(rivers[k]['points'])))
    for k in order:
        P = rivers[k]['points']
        for e in (0, -1):
            x, y = P[e]; best = None
            for j, rv in enumerate(rivers):
                if j == k: continue
                Q = rv['points']
                for q in range(1, len(Q) - 1):
                    d = math.hypot(Q[q][0] - x, Q[q][1] - y)
                    if d <= tol and (best is None or d < best[0]): best = (d, j)
            if best is None: continue
            line = LineString(drawn(rivers[best[1]]['points'])); p = line.interpolate(line.project(Point(x, y)))
            P[e] = [int(round(p.x)), int(round(p.y))]
    return rivers


def splice(rivers, traced, face):
    """Lay each traced course into `rivers` (map.json form, points in feet) and return them. atlas_convert.py calls this too,
    so a module that bakes its rivers into the 100-ft hexes (atlas.bake_rivers) bakes the traced courses."""
    for n, t in enumerate(traced):
        nm = t.get('name') if isinstance(t, dict) else None; label = f'module.json atlas.rivers {nm or n}'
        via = t.get('via') if isinstance(t, dict) else None
        if not (isinstance(via, list) and len(via) >= 2 and all(isinstance(v, list) and len(v) == 2 and all(isinstance(q, (int, float)) for q in v) for v in via)):
            sys.exit(f'{label}: "via" is a list of at least two [lat, lon] points')
        cls = t.get('class')
        if cls is not None and cls not in (1, 2, 3, 4, 5): sys.exit(f'{label}: "class" is 1 to 5')
        pts = densify([[int(round(c)) for c in face.forward(la, lo)] for la, lo in via])
        def near(p, rv):  # (squared distance, index) of the river point nearest p
            return min(((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2, k) for k, q in enumerate(rv['points']))
        best = None
        for r, rv in enumerate(rivers):
            if len(rv.get('points') or []) < 2: continue
            (da, ia), (db, ib) = near(pts[0], rv), near(pts[-1], rv)
            if max(da, db) > RANGE ** 2: continue
            score = (0 if nm and rv.get('name') == nm else 1, da + db)
            if best is None or score < best[0]: best = (score, r, ia, ib)
        if best is None:
            rivers.append(dict(**({'name': nm} if nm else {}), **{'class': cls or 2}, points=pts)); print(f'{label}: added as a river of its own'); continue
        _, r, ia, ib = best; rv = rivers[r]; seg = pts
        if ia > ib: ia, ib, seg = ib, ia, pts[::-1]
        rv['points'] = rv['points'][:ia] + seg + rv['points'][ib + 1:]
        if nm and not rv.get('name'): rv['name'] = nm
        if cls: rv['class'] = cls
        print(f'{label}: spliced into river {rv.get("name", r)} in place of {ib - ia + 1} points')
    return rivers


def main(modp, adir):
    MOD = json.load(open(modp, encoding='utf-8')); A = MOD['atlas']; traced = A.get('rivers') or []
    if traced and not isinstance(traced, list): sys.exit('module.json atlas.rivers: a list of {name?, class?, via: [[lat, lon], ...]}')
    mp = os.path.join(adir, 'map.json'); J = json.load(open(mp, encoding='utf-8'))
    J['rivers'] = anchor(splice(J.get('rivers') or [], traced, Face(*A['centroid'][1:3])))
    json.dump(J, open(mp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    return 0


if __name__ == '__main__':
    if len(sys.argv) != 3: sys.exit(__doc__)
    sys.exit(main(sys.argv[1], sys.argv[2]))
