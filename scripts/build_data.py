import csv, heapq, json, math, re, sys
from shapely.geometry import shape, box, Point, LineString, MultiLineString, mapping
from shapely.ops import unary_union, linemerge
from shapely import affinity

OUT = sys.argv[1]
D = sys.argv[2].rstrip('/') + '/'

LON0, LAT0 = 29.0236, 40.9912
KX = math.cos(math.radians(LAT0)) * 111320
KY = 110574
SCALE = 0.1
C = 270

def to_m(lon, lat):
    return ((lon - LON0) * KX, (LAT0 - lat) * KY)

def to_u(lon, lat):
    x, y = to_m(lon, lat)
    return (C + x * SCALE, C + y * SCALE)

def proj(g):
    from shapely.ops import transform
    return transform(lambda x, y, z=None: (C + (x - LON0) * KX * SCALE, C + (LAT0 - y) * KY * SCALE), g)

def load(p):
    s = open(p, encoding='utf-8').read()
    if s.startswith('var'):
        s = s[s.index('=') + 1:].strip().rstrip(';')
    return json.loads(s)

CLIP = box(C - 205, C - 205, C + 205, C + 205)
WCLIP = box(C - 260, C - 260, C + 260, C + 260)

def fmt(v):
    s = f'{v:.1f}'
    return s[:-2] if s.endswith('.0') else s

def lines_d(geoms):
    out = []
    for g in geoms:
        for ls in (g.geoms if hasattr(g, 'geoms') else [g]):
            if ls.geom_type != 'LineString' or ls.length < 0.05:
                continue
            cs = list(ls.coords)
            out.append('M' + 'L'.join(f'{fmt(x)} {fmt(y)}' for x, y in cs))
    return ''.join(out)

def poly_d(g):
    out = []
    polys = g.geoms if hasattr(g, 'geoms') else [g]
    for p in polys:
        if p.geom_type != 'Polygon' or p.area < 0.5:
            continue
        for ring in [p.exterior, *p.interiors]:
            cs = list(ring.coords)[:-1]
            if len(cs) < 3:
                continue
            out.append('M' + 'L'.join(f'{fmt(x)} {fmt(y)}' for x, y in cs) + 'Z')
    return ''.join(out)

mah = load('/home/claude/work/mahalle.json')['features']
bb_ll = box(LON0 - 0.04, LAT0 - 0.03, LON0 + 0.04, LAT0 + 0.03)
land = []
for f in mah:
    g = shape(f['geometry'])
    if g.intersects(bb_ll):
        land.append(proj(g).buffer(0))
land = unary_union(land).buffer(1.2, join_style=2).buffer(-1.2, join_style=2)
nat = load(D + 'kadikoy-map/data/natural_0.js')['features']
lu = load(D + 'kadikoy-map/data/landuse_1.js')['features']
ponds = [proj(shape(f['geometry'])).buffer(0) for f in nat if f['properties']['type'] == 'water']
sea = WCLIP.difference(land)
water = unary_union([sea] + [p.intersection(CLIP) for p in ponds]).simplify(0.12)

PARK_N = {'park', 'forest'}
PARK_L = {'grass', 'cemetery', 'recreation_groun', 'meadow', 'allotments', 'sport', 'plant_nursery'}
parks = [proj(shape(f['geometry'])).buffer(0) for f in nat if f['properties']['type'] in PARK_N]
parks += [proj(shape(f['geometry'])).buffer(0) for f in lu if f['properties']['type'] in PARK_L]
parks = unary_union(parks).intersection(CLIP).intersection(land.buffer(2)).simplify(0.12)
squares = [proj(shape(f['geometry'])).buffer(0) for f in lu if f['properties']['type'] in ('pedestrian',)]
squares = unary_union(squares).intersection(CLIP).simplify(0.1) if squares else None

roads = load(D + 'kadikoy-map/data/roads_3.js')['features']
CLASS = {
    'MINOR': {'residential', 'living_street', 'unclassified', 'pedestrian', 'service_main'},
    'TERTIARY': {'tertiary', 'tertiary_link'},
    'SECONDARY': {'secondary', 'secondary_link'},
    'PRIMARY': {'primary', 'primary_link', 'trunk', 'trunk_link', 'motorway', 'motorway_link'},
}
layers = {k: [] for k in CLASS}
WALK_SKIP = {'motorway', 'motorway_link', 'construction', 'proposed', 'busway', 'platform', 'bus_stop'}
edges = []
for f in roads:
    t = f['properties']['type']
    g = proj(shape(f['geometry']))
    for k, v in CLASS.items():
        if t in v:
            c = g.intersection(CLIP)
            if not c.is_empty:
                layers[k].append(c.simplify(0.1))
    if t not in WALK_SKIP:
        edges.append(g)

routes = json.load(open(D + 'Istanbul-Accessibility-Map-15minwalk/docs/routes.geojson'))['features']
def route(line):
    for f in routes:
        if f['properties']['line'] == line:
            return proj(shape(f['geometry'])).intersection(WCLIP).simplify(0.08)
metro = [route('M4'), route('B1')]
tram = [route('T3')]
brt = [route('34')]

piers = {'karakoy': (29.0204, 40.9930), 'besiktas': (29.0219, 40.9937)}
dest = {'Karaköy': (28.9770, 41.0216), 'Eminönü': (28.9733, 41.0170), 'Beşiktaş': (29.0044, 41.0412)}
ferry = []
land_g = land.buffer(2.5)
def smooth(pts, n=6):
    for _ in range(n):
        out=[pts[0]]
        for a,b in zip(pts,pts[1:]):
            out += [(0.75*a[0]+0.25*b[0],0.75*a[1]+0.25*b[1]),(0.25*a[0]+0.75*b[0],0.25*a[1]+0.75*b[1])]
        out.append(pts[-1]); pts=out
    return pts
for name, (lon, lat) in dest.items():
    a = to_u(*(piers['besiktas'] if name == 'Beşiktaş' else piers['karakoy']))
    b = to_u(lon, lat)
    a2 = (a[0] - 9, a[1] - 2)
    best = None
    for gx in range(-260, 260, 4):
        for gy in range(-260, 260, 4):
            w = (C + gx, C + gy)
            if land_g.contains(Point(w)): continue
            L = LineString([a2, w, b])
            if L.intersects(land_g): continue
            if best is None or L.length < best[0]: best = (L.length, w)
    if best is None or not LineString([a2, b]).intersects(land_g):
        pts = [a, a2, b]
    else:
        pts = [a, a2, best[1], b]
    ferry.append(LineString(smooth(pts)).intersection(WCLIP))
    print('ferry', name, pts)

paths = {
    'WATER': poly_d(water),
    'PARKS': poly_d(parks),
    'SQUARES': poly_d(squares) if squares else '',
    **{k: lines_d(v) for k, v in layers.items()},
    'METRO': lines_d(metro),
    'TRAMWAY': lines_d(tram),
    'RAIL': lines_d(brt),
    'FERRY': lines_d(ferry),
}
json.dump(paths, open(OUT + '/kadikoy.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print({k: len(v) for k, v in paths.items()})

nodes = {}
adj = []
def nid(p):
    k = (round(p[0], 2), round(p[1], 2))
    if k not in nodes:
        nodes[k] = len(adj); adj.append([])
    return nodes[k]
for g in edges:
    for ls in (g.geoms if hasattr(g, 'geoms') else [g]):
        cs = list(ls.coords)
        for a, b in zip(cs, cs[1:]):
            i, j = nid(a), nid(b)
            w = math.dist(a, b) / SCALE
            adj[i].append((j, w)); adj[j].append((i, w))
keys = list(nodes.keys())
import bisect
order = sorted(range(len(keys)), key=lambda i: keys[i][0])
xs = [keys[i][0] for i in order]
def nearest(x, y, rad=15):
    lo = bisect.bisect_left(xs, x - rad); hi = bisect.bisect_right(xs, x + rad)
    best, bi = 1e9, None
    for k in range(lo, hi):
        i = order[k]; d = math.hypot(keys[i][0] - x, keys[i][1] - y)
        if d < best and adj[i]:
            best, bi = d, i
    return bi, best / SCALE
src, s0 = nearest(C, C)
dist = [math.inf] * len(adj); dist[src] = s0
pq = [(s0, src)]
while pq:
    d, i = heapq.heappop(pq)
    if d > dist[i]:
        continue
    for j, w in adj[i]:
        nd = d + w
        if nd < dist[j]:
            dist[j] = nd; heapq.heappush(pq, (nd, j))
def walk(x, y):
    lo = bisect.bisect_left(xs, x - 8); hi = bisect.bisect_right(xs, x + 8)
    best = math.inf
    for k in range(lo, hi):
        i = order[k]; sd = math.hypot(keys[i][0] - x, keys[i][1] - y)
        if sd <= 8 and dist[i] < math.inf:
            best = min(best, dist[i] + sd / SCALE)
    return best

meta = json.load(open(D + 'Istanbul-Accessibility-Map-15minwalk/docs/meta.json'))['stations']
view = box(C - 192, C - 192, C + 192, C + 192)
stops = []
rail_pts = []
for s in meta:
    x, y = to_u(s['lon'], s['lat'])
    if not view.contains(Point(x, y)):
        continue
    kind = 'bus' if s['mode'] == 'brt' else 'rail'
    name = s['name'].replace(' - İDO- Metro', '').replace('Kadıköy - İDO- Metro', 'Kadıköy')
    if kind == 'rail' and any(o['kind'] == 'rail' and o['name'] == name and math.hypot(o['x'] - x, o['y'] - y) < 6 for o in stops):
        continue
    stops.append({'kind': kind, 'name': name, 'x': x, 'y': y, 'line': s['line']})
    rail_pts.append((x, y))

def tr_title(s):
    s = s.strip()
    words = []
    for w in re.split(r'(\s+|-|/|\.)', s):
        if not w or not w.strip() or w in '-/.':
            words.append(w); continue
        lw = w.replace('I', 'ı').replace('İ', 'i').lower()
        words.append(lw[0].replace('i', 'İ').replace('ı', 'I').upper() + lw[1:])
    return ''.join(words)

gt = list(csv.DictReader(open('/home/claude/work/gtfs/stops.txt', encoding='utf-8-sig')))
groups = {}
land_b = land.buffer(-0.5)
for r in gt:
    try:
        lat, lon = float(r['stop_lat']), float(r['stop_lon'])
    except ValueError:
        continue
    x, y = to_u(lon, lat)
    if not view.contains(Point(x, y)) or not land.buffer(1.5).contains(Point(x, y)):
        continue
    nm = r['stop_name'].strip()
    if re.search(r'İSKELE|VAPUR|PERON|MARMARAY|METRO', nm):
        pass
    placed = False
    for g in groups.setdefault(nm, []):
        if math.hypot(g['x'] - x, g['y'] - y) < 14:
            g['pts'].append((x, y)); g['x'] = sum(p[0] for p in g['pts']) / len(g['pts']); g['y'] = sum(p[1] for p in g['pts']) / len(g['pts'])
            placed = True; break
    if not placed:
        groups[nm].append({'x': x, 'y': y, 'pts': [(x, y)]})
for nm, gs in groups.items():
    for g in gs:
        if any(math.hypot(g['x'] - rx, g['y'] - ry) < 3 for rx, ry in rail_pts):
            continue
        stops.append({'kind': 'bus', 'name': tr_title(nm), 'x': g['x'], 'y': g['y']})

kept = []
for s in stops:
    if s['kind'] == 'bus' and any(math.hypot(s['x'] - o['x'], s['y'] - o['y']) < 3.2 for o in kept):
        continue
    kept.append(s)
stops = kept
for s in stops:
    s['d'] = walk(s['x'], s['y'])
miss = [s for s in stops if s['d'] == math.inf]
print('unreachable', [(s['name'], round(s['x']), round(s['y'])) for s in miss])
stops = [s for s in stops if s['d'] < math.inf]
for s in stops:
    s['d'] = int(round(s['d']))
stops.sort(key=lambda s: (s['d'], s['name']))
print(len(stops), 'stops;', sum(s['kind'] == 'rail' for s in stops), 'rail')

def q(s):
    return json.dumps(s, ensure_ascii=False)
lines = [
    'export const VIEW = { w: 540, h: 540, cx: 270, cy: 270, scale: 0.1 };',
    '',
    'export const STOPS: {',
    '    kind: "rail" | "bus";',
    '    name: string;',
    '    x: number;',
    '    y: number;',
    '    d: number;',
    '}[] = [',
]
for s in stops:
    lines.append(f'    {{ kind: {q(s["kind"])}, name: {q(s["name"])}, x: {s["x"]:.1f}, y: {s["y"]:.1f}, d: {s["d"]} }},')
lines.append('];')
open(OUT + '/stops.ts', 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
for s in stops[:15]:
    print(s['kind'], s['name'], s['d'])
