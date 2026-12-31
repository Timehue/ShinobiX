"""Trace the middle of the painted road through each sector of the world canvas.

    python trace_roads.py REPO_ROOT EXITS_JSON OUT_DIR [PROOF_DIR]

EXITS_JSON lists each sector's exits as [tile, destination], and a village's gate
as one more [tile, 0]. The road the walk
mask marks says roughly where to look; the paint says where the road is.
"""
import hashlib, heapq, json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
root, exits, out = Path(sys.argv[1]), json.load(open(sys.argv[2])), Path(sys.argv[3]); proof = Path(sys.argv[4]) if len(sys.argv) > 4 else None
P, M, N = 24, 1, 12; S = (N + 2 * M) * P
world = root / "shinobij.client/public/world-canvas"; cv = json.load(open(world / "canvas.json")); have = {tuple(x[:2]): "s-" + "".join(f"v{v}-" for v in x[2:]) + f"{x[0]}-{x[1]}.webp" for x in cv["sheets"]}; T = cv["tileSize"]
chunks = {c["sector"]: c for c in json.load(open(root / "shared/continuous-world-layout.json"))["chunks"]}
layouts = json.load(open(root / "shared/sector-floor-layout-data.json"))["layouts"]
def ground(x, y):
    im = Image.new("RGB", (S, S)); x -= M; y -= M
    for sx in range(x // T * T, x + N + 2 * M, T):
        for sy in range(y // T * T, y + N + 2 * M, T):
            if (sx, sy) in have: im.paste(Image.open(world / have[(sx, sy)]).convert("RGB").resize((T * P, T * P), Image.LANCZOS), ((sx - x) * P, (sy - y) * P))
    return im
def search(cost, a, ends):
    best = np.full(cost.shape, np.inf); prev = {}; best[a] = 0; q = [(0, a)]
    while q:
        d, p = heapq.heappop(q)
        if d > best[p]: continue
        if p == ends: break
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                n = (p[0] + dy, p[1] + dx)
                if (dy or dx) and 0 <= n[0] < cost.shape[0] and 0 <= n[1] < cost.shape[1]:
                    t = d + (dy * dy + dx * dx) ** .5 * (cost[p] + cost[n]) / 2
                    if t < best[n]: best[n] = t; prev[n] = p; heapq.heappush(q, (t, n))
    path = [ends]
    while path[-1] != a: path.append(prev[path[-1]])
    return path[::-1]
# The painted villages fill their sectors, so round them the line is set by hand, outside the walls: along the
# painted roads where there are any, and over open ground to the front gate. Three sectors of standing stones are set by hand too, to pass
# beside the stones. Column and row of each turn.
BY_HAND = {
    1: {
        "5-60": [(5.39, -3.07), (1.82, -3.15), (-1.76, -3.24), (-2.71, -2.77), (-2.71, -1.76), (-1.97, -0.08), (-1.13, 1.39), (-0.79, 2.66), (-0.61, 3.92), (-0.12, 4.76)],
        "5-102": [(5.39, -3.07), (1.82, -3.15), (-1.76, -3.24), (-2.71, -2.77), (-2.71, -1.76), (-1.97, -0.08), (-1.13, 1.39), (-0.79, 2.66), (-0.71, 3.92), (-0.61, 5.82), (-0.61, 7.92), (0.03, 8.81), (1.82, 8.97), (4.34, 8.89), (5.35, 8.38)],
        "60-102": [(-0.12, 4.76), (-0.61, 5.82), (-0.61, 7.92), (0.03, 8.81), (1.82, 8.97), (4.34, 8.89), (5.35, 8.38)],
    },
    9: {
        "5-71": [(5.18, -1.76), (8.13, -1.72), (10.66, -1.72), (11.5, -1.45), (11.67, -0.61), (11.63, 1.82), (11.63, 4.76)],
        "5-102": [(5.18, -1.76), (8.13, -1.72), (10.66, -1.72), (11.5, -1.45), (11.67, -0.61), (11.63, 1.82), (11.63, 4.76), (11.44, 5.82), (10.55, 6.87), (9.39, 7.92), (7.92, 8.38), (5.5, 8.3)],
        "71-102": [(11.63, 4.76), (11.44, 5.82), (10.55, 6.87), (9.39, 7.92), (7.92, 8.38), (5.5, 8.3)],
    },
    17: {
        "5-48": [(5.35, -2.44), (3.5, -2.27), (1.61, -1.85), (0.81, -0.82), (0.76, 1.18), (0.26, 2.66), (-0.04, 3.92)],
        "5-60": [(5.35, -2.44), (3.5, -2.27), (1.61, -1.85), (0.81, -0.82), (0.76, 1.18), (0.26, 2.66), (-0.04, 3.92), (-0.46, 5.39)],
        "5-102": [(5.35, -2.44), (7.29, -2.35), (10.03, -2.35), (10.7, -1.55), (10.7, 3.92), (10.7, 7.29), (10.24, 8.59), (7.29, 8.85), (6.15, 8.45)],
        "48-60": [(-0.16, 3.92), (-0.21, 6.87), (-0.04, 7.54), (0.15, 6.87), (0.01, 5.92), (-0.46, 5.39)],
        "48-102": [(-0.04, 3.92), (-0.04, 6.03), (-0.04, 7.71), (0.45, 8.66), (1.82, 8.89), (4.34, 8.85), (6.15, 8.45)],
        "60-102": [(-0.46, 5.39), (-0.04, 6.03), (-0.04, 7.71), (0.45, 8.66), (1.82, 8.89), (4.34, 8.85), (6.15, 8.45)],
    },
    26: {
        "48-60": [(-1.05, 4.45), (-1.13, 5.61), (-1.13, 7.61), (-0.94, 8.17), (-0.75, 7.61), (-0.75, 5.82), (-0.71, 4.76)],
        "48-71": [(-1.05, 4.45), (-1.13, 5.61), (-1.13, 7.61), (-0.04, 8.76), (1.82, 8.93), (4.34, 8.93), (6.87, 8.89), (8.97, 8.89), (11.04, 8.66), (11.63, 7.71), (11.67, 5.82), (11.61, 4.64)],
        "60-71": [(-0.71, 4.76), (-0.75, 5.82), (-0.75, 7.61), (-0.04, 8.76), (1.82, 8.93), (4.34, 8.93), (6.87, 8.89), (8.97, 8.89), (11.04, 8.66), (11.63, 7.71), (11.67, 5.82), (11.61, 4.64)],
        "48-102": [(-1.05, 4.45), (-1.13, 5.61), (-1.13, 7.61), (-0.04, 8.76), (1.82, 8.93), (4.34, 8.93), (5.39, 8.51)],
        "60-102": [(-0.71, 4.76), (-0.75, 5.82), (-0.75, 7.61), (-0.04, 8.76), (1.82, 8.93), (4.34, 8.93), (5.39, 8.51)],
        "71-102": [(11.61, 4.64), (11.75, 5.61), (11.75, 7.71), (11.18, 8.66), (8.97, 8.93), (6.87, 8.93), (5.61, 8.51)],
    },
    23: {
        "5-60": [(4.65, -0.48), (4.8, 1.37), (5.31, 3.25), (4.98, 4.47), (3.65, 5.53), (2.88, 6.28), (2.1, 7.01), (0.89, 7.12), (-0.15, 6.72), (-0.48, 5.04)],
        "60-71": [(-0.48, 5.04), (-0.15, 6.72), (0.89, 7.12), (2.1, 7.01), (2.88, 6.28), (3.65, 5.53), (4.98, 4.69), (6.3, 4.47), (8.51, 4.47), (11.45, 4.91)],
        "60-137": [(-0.48, 5.04), (-0.15, 6.72), (0.89, 7.12), (2.1, 7.01), (2.99, 7.01), (3.47, 7.78), (3.65, 9.11), (4.2, 10.55), (4.98, 11.43)],
    },
    45: {
        "5-60": [(3.72, -0.46), (4.38, 0.87), (3.96, 2.19), (3.58, 3.41), (2.1, 4.14), (0.78, 4.51), (-0.48, 5.06)],
    },
    56: {
        "5-71": [(5.24, -0.48), (6.28, 0.22), (6.83, 1.44), (6.79, 3.21), (7.05, 4.31), (8.16, 4.73), (9.93, 4.71), (11.48, 4.98)],
        "5-137": [(5.24, -0.48), (6.28, 0.22), (6.83, 1.44), (6.79, 3.21), (6.28, 4.87), (5.46, 6.52), (5.51, 8.73), (5.24, 10.06), (5.22, 11.45)],
    },
}
result, sheets = {}, []
for e in exits:
    n = e["sector"]; c = chunks.get(n); lay = layouts.get(str(e["art"]))
    if not c or not lay: print("skip", n); continue
    im = ground(c["x"], c["y"]); a = np.asarray(im).astype(float); road = np.array([[ch == "=" for ch in row] for row in lay["mask"]])
    blocked = np.pad(np.kron(np.array([[ch not in '=.' for ch in row] for row in lay["mask"]]), np.ones((P, P))), M * P, mode="edge") > 0
    near = np.pad(np.kron(road, np.ones((P, P))), M * P, mode="edge") > 0
    away = nd.distance_transform_edt(~near) / P
    smooth = np.stack([nd.gaussian_filter(a[..., k], 2.2) for k in range(3)], -1); lum = a.mean(-1)
    rough = np.sqrt(np.maximum(0, nd.gaussian_filter(lum ** 2, 4) - nd.gaussian_filter(lum, 4) ** 2))
    feat = np.dstack([smooth, rough[..., None] * 1.5])
    # first guess: the smooth, warm, light ground inside the marked band
    warm = smooth[..., 0] - smooth[..., 2]; g = lum * 0 + smooth.mean(-1)
    snow = smooth[..., 2].mean() > 85  # on snow the road is the dark part, so only its warmth tells
    score = (0 if snow else 1) * (g - g[near].mean()) / g[near].std() + (warm - warm[near].mean()) / warm[near].std() * (1.6 if snow else .6) - (rough - rough[near].mean()) / rough[near].std() * .7
    def seat(tile):
        col, row = tile % 12, tile // 12
        return (min(S - 1, round((row + .5 + M) * P)), min(S - 1, round((col + .5 + M) * P)))
    tiles = [t for t, _ in e["exits"]]
    for rnd in range(4):
        sc = nd.gaussian_filter(score, 5); lo, hi = np.percentile(sc[away < 1.2], [15, 95]); r01 = np.clip((sc - lo) / (hi - lo + 1e-6), 0, 1)
        cost = .06 + (1 - r01) ** 2.2 + np.clip(away - .9, 0, 9) * 2 + blocked * 1.5
        seats = []
        for t in tiles:  # the lane the road really meets the edge in, near the exit tile
            col, row = t % 12, t // 12; y, x = seat(t); span = range(-round(1.3 * P), round(1.3 * P) + 1)
            if row in (0, 11): yy = M * P if row == 0 else (M + N) * P - 1; opts = [(cost[yy, np.clip(x + d, 0, S - 1)] + abs(d) / P * .1, (yy, int(np.clip(x + d, 0, S - 1)))) for d in span]
            elif col in (0, 11): xx = M * P if col == 0 else (M + N) * P - 1; opts = [(cost[np.clip(y + d, 0, S - 1), xx] + abs(d) / P * .1, (int(np.clip(y + d, 0, S - 1)), xx)) for d in span]
            else: opts = [(0, (y, x))]
            seats.append(min(opts)[1])
        lines = {}
        for i in range(len(tiles)):
            for j in range(i + 1, len(tiles)):
                if tiles[i] != tiles[j] and seats[i] != seats[j]: lines[(i, j)] = search(cost, seats[i], seats[j])
        pts = np.array([p for l in lines.values() for p in l]) if lines else None
        if pts is None or len(pts) < 40: break
        # learn this road's own colour from the line found, leaving out strays, and look again
        f = feat[pts[:, 0], pts[:, 1]]; mid = np.median(f, 0); d = np.abs(f - mid).sum(1); f = f[d <= np.percentile(d, 70)]
        cov = np.linalg.inv(np.cov(f.T) + np.eye(4) * 30); z = feat - f.mean(0); score = -np.sqrt(np.einsum("...i,ij,...j", z, cov, z))
    # Two exits on one side: he rolls in, turns round and rolls out again, keeping to one side of the road each way.
    def turned(a, b, cost, away):
        ys, xs = np.mgrid[0:S, 0:S]; d = np.hypot(ys - a[0], xs - a[1]) / P
        inside = (ys >= (M + 1) * P) & (ys < (M + N - 1) * P) & (xs >= (M + 1) * P) & (xs < (M + N - 1) * P)
        pick = np.where((away < .3) & ~blocked & inside & (d > 3.2) & (d < 5), cost, np.inf)
        if not np.isfinite(pick.min()): return None
        far = tuple(int(v) for v in np.unravel_index(pick.argmin(), pick.shape)); out = []
        for leg in (search(cost, a, far), search(cost, far, b)):
            q = np.array(leg, float); q = np.stack([nd.gaussian_filter1d(q[:, k], P * .45, mode="nearest") for k in range(2)], 1)
            g = np.gradient(q, axis=0); g /= np.hypot(*g.T)[:, None] + 1e-6; u = np.arange(len(q)) / P; ease = np.clip(np.minimum(u, u[::-1] + 1) / 1, 0, 1)
            out.append(q + np.stack([g[:, 1], -g[:, 0]], 1) * (ease * .34 * P)[:, None])
        return [tuple(v) for v in np.concatenate(out)]
    span = lambda l: sum(np.hypot(p[0] - q[0], p[1] - q[1]) for p, q in zip(l, l[1:])) / P
    for i in range(len(e["exits"])):
        for j in range(i + 1, len(e["exits"])):
            if tiles[i] != tiles[j] and 0 not in (e["exits"][i][1], e["exits"][j][1]) and ((i, j) not in lines or span(lines[(i, j)]) < 3):
                loop = turned(seats[i], seats[j], cost, away) or turned(seats[i], seats[j], .06 + (1 - r01) ** 2.2 + blocked * 1.5, away * 0)  # else the paint alone
                if loop: lines[(i, j)] = loop
                else: print("no room to turn in", n, tiles[i], tiles[j])
    tiny = {}
    for (i, j), l in lines.items():
        q = np.array(l, float)[:, ::-1] / P - M - .5
        for k in range(2): q[:, k] = nd.gaussian_filter1d(q[:, k], P * .45, mode="nearest")
        q[0] = np.array(l[0][::-1]) / P - M - .5; q[-1] = np.array(l[-1][::-1]) / P - M - .5
        at = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]; m = max(2, round(at[-1] / .4))
        u = np.linspace(0, at[-1], m + 1); tiny[f"{tiles[i]}-{tiles[j]}"] = [round(float(v) * 100) for x, y in zip(np.interp(u, at, q[:, 0]), np.interp(u, at, q[:, 1])) for v in (x, y)]
    for key, turns in BY_HAND.get(n, {}).items():
        assert key in tiny, (n, key, "is not a pair of exits any more")
        q = np.array(turns, float); at = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]; u = np.linspace(0, at[-1], round(at[-1] * 20) + 1)
        q = np.stack([nd.gaussian_filter1d(np.interp(u, at, q[:, k]), 9, mode="nearest") for k in range(2)], 1); q[0], q[-1] = turns[0], turns[-1]
        v = np.linspace(0, len(q) - 1, max(2, round(at[-1] / .4)) + 1); tiny[key] = [round(float(np.interp(s, range(len(q)), q[:, k])) * 100) for s in v for k in range(2)]
    result[n] = tiny
    if proof:
        d = ImageDraw.Draw(im)
        for l in tiny.values(): d.line([((l[k] / 100 + M + .5) * P, (l[k + 1] / 100 + M + .5) * P) for k in range(0, len(l), 2)], fill=(255, 0, 80), width=3)
        d.text((8, 8), str(n), fill="white"); sheets.append(im)
sha = lambda t: hashlib.sha256(t.encode()).hexdigest()[:16]
source = {"paint": sha("\n".join(f"{p.name}:{p.stat().st_size}" for p in sorted(world.glob("s-*.webp"), key=lambda p: p.name))),
          "masks": sha("\n".join(f"{k}:{'/'.join(layouts[k]['mask'])}" for k in sorted(layouts)))}
data = json.dumps({"source": source, "roads": result}, separators=(",", ":")).encode(); name = f"roads-{hashlib.sha256(data).hexdigest()[:10]}.json"
for old in out.glob("roads-*.json"): old.unlink()
(out / name).write_bytes(data); print(name, len(data), len(result), "sectors")
if proof:
    for k in range(0, len(sheets), 20):
        o = Image.new("RGB", (5 * 336, 4 * 336))
        for i, im in enumerate(sheets[k:k+20]): o.paste(im, (i % 5 * 336, i // 5 * 336))
        o.save(proof / f"traced-{k // 20}.png")