# Semis parked at Ann Arbor's loading docks, in the game's frame (metres east and south of Main St & Liberty St),
# written to Web/data/truck-docks.json for trailers.js:
#   docks  flat [x, z, yaw, kind]   where a tractor-trailer stands backed up to a dock: the middle of the trailer's rear
#          doors, a few tens of centimetres off the wall, and the way the rig faces (out from the wall); kind 0 a box
#          trailer, 1 a flatbed (at the lumber yards)
# The buildings are OpenStreetMap's big stores, supermarkets, warehouses and industrial buildings (ODbL), at least
# 5,000 m² (Meijer, Costco, Kroger, Target, Lowe's, the Home Depot, the Amazon delivery station...), drawn from the
# city's own surveyed footprint under each (aa_bldg.geojson, which the game builds its buildings from). The dock wall is
# the long side facing the truck court: the side whose apron, the 24 m a rig takes, is clear of every other building,
# off the streets, mostly off the customers' parking lots, clear of trees (the city's street and park trees,
# aa_trees.geojson, and its tree canopy, canopy/p*.json, which the game plants its trees from), and with a service
# drive running along it. Two or three
# rigs stand at docks 4.3 m apart there, as on a real dock.
# Input: .lamp/reference/aa/osm.json (fetch-annarbor.py), aa_bldg.geojson, aa_trees.geojson, canopy/p*.json.
# Run: .lamp/reference/venv/bin/python -I Assets/Tools/build-truck-docks.py <app folder> [<folder holding .lamp/reference>]
import json, math, os, sys
from shapely.geometry import Polygon, LineString, Point, box
from shapely.strtree import STRtree
from shapely import affinity

ROOT = sys.argv[1]
REF = os.path.join(sys.argv[2] if len(sys.argv) > 2 else ROOT, '.lamp/reference/aa')
LAT0, LON0 = 42.27965, -83.74838
A, E2 = 6378137.0, 6.69437999014e-3
phi = math.radians(LAT0)
KX = math.pi / 180 * A / math.sqrt(1 - E2 * math.sin(phi) ** 2) * math.cos(phi)
KY = math.pi / 180 * A * (1 - E2) / (1 - E2 * math.sin(phi) ** 2) ** 1.5
xz = lambda lon, lat: ((lon - LON0) * KX, -(lat - LAT0) * KY)

RIG = 23.5      # a tractor and a 53 ft trailer, bumper to doors, and a little room
SPACING = 4.3   # between dock doors
GAP = 0.45      # the doors off the wall (the dock bumpers)

osm = json.load(open(os.path.join(REF, 'osm.json')))['elements']
big, roads, service, lots = [], [], [], []
MAJOR = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'motorway_link',
         'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street'}
for e in osm:
    t = e.get('tags', {})
    g = e.get('geometry')
    if e['type'] != 'way' or not g or len(g) < 2:
        continue
    pts = [xz(q['lon'], q['lat']) for q in g]
    hw = t.get('highway')
    if hw in MAJOR:
        roads.append(LineString(pts).buffer(7 if hw.startswith(('primary', 'secondary', 'trunk', 'motorway')) else 5.5))
    elif hw == 'service':
        service.append(LineString(pts))
    elif t.get('amenity') == 'parking' and len(pts) >= 4:
        try:
            lots.append(Polygon(pts).buffer(0))
        except Exception:
            pass
    b = t.get('building')
    if b in ('warehouse', 'industrial', 'retail', 'supermarket', 'commercial') and len(pts) >= 4:
        poly = Polygon(pts).buffer(0)
        if poly.area >= 5000:
            shop = t.get('shop', '')
            big.append((poly, t.get('name', ''), 'lumber' if shop == 'doityourself' else b))

survey = []
for f in json.load(open(os.path.join(REF, 'aa_bldg.geojson')))['features']:
    geom = f.get('geometry') or {}
    rings = geom.get('coordinates') or []
    if geom.get('type') == 'MultiPolygon':
        rings = max(rings, key=lambda r: len(r[0]))
    if not rings:
        continue
    try:
        p = Polygon([xz(lon, lat) for lon, lat in rings[0][:]]).buffer(0)
    except Exception:
        continue
    if p.area > 4:
        survey.append(p)
trees = []
for f in json.load(open(os.path.join(REF, 'aa_trees.geojson')))['features']:
    g = f.get('geometry') or {}
    if g.get('type') != 'Point' or 'acant' in (f.get('properties') or {}).get('COMMONGENUS', ''):
        continue
    trees.append(Point(*xz(*g['coordinates'][:2])).buffer(1.5, 6))
import glob
for path in glob.glob(os.path.join(REF, 'canopy', 'p*.json')):
    for f in json.load(open(path)).get('features', []):
        g = f.get('geometry') or {}
        polys = [g['coordinates']] if g.get('type') == 'Polygon' else g.get('coordinates', []) if g.get('type') == 'MultiPolygon' else []
        for rings in polys:
            try:
                p = Polygon([xz(lon, lat) for lon, lat in rings[0]]).buffer(0)
            except Exception:
                continue
            if p.area > 1:
                trees.append(p)
ttree = STRtree(trees)
stree = STRtree(survey)
rtree = STRtree(roads)
ltree = STRtree(lots) if lots else None
svtree = STRtree(service)

def hits(tree, geom, items):
    return [items[i] for i in tree.query(geom)]

docks, used = [], []
for poly, name, kind in big:
    # the surveyed footprint under OSM's outline: the one most of it covers
    cands = [s for s in hits(stree, poly, survey) if s.intersects(poly)]
    if not cands:
        continue
    foot = max(cands, key=lambda s: s.intersection(poly).area)
    if foot.area < 3000 or any(foot.equals(u) for u in used):
        continue
    used.append(foot)
    others = [s for s in hits(stree, foot.buffer(RIG + 5), survey) if not s.equals(foot)]
    rect = list(foot.minimum_rotated_rectangle.exterior.coords)[:4]
    best = None
    for i in range(4):
        (ax, az), (bx, bz) = rect[i], rect[(i + 1) % 4]
        L = math.hypot(bx - ax, bz - az)
        if L < 30:
            continue
        ux, uz = (bx - ax) / L, (bz - az) / L
        nx, nz = uz, -ux
        mx, mz = (ax + bx) / 2, (az + bz) / 2
        if foot.contains(Point(mx + nx * 3, mz + nz * 3)):
            nx, nz = -nx, -nz
        # the wall itself along this side: the footprint's edge nearest the rectangle's (it may be set back)
        # the docks: runs of door spots along the side, each with its apron clear
        spots = []
        n = int((L - 8) / SPACING)
        for k in range(n):
            s = 4 + k * SPACING + ((L - 8) - (n - 1) * SPACING) / 2
            px, pz = ax + ux * s, az + uz * s
            # walk in to the wall: the footprint's edge along the normal
            ray = LineString([(px + nx * 6, pz + nz * 6), (px - nx * 30, pz - nz * 30)])
            cut = ray.intersection(foot.exterior)
            if cut.is_empty:
                continue
            pts = [cut] if cut.geom_type == 'Point' else [g for g in getattr(cut, 'geoms', []) if g.geom_type == 'Point']
            if not pts:
                continue
            w = min(pts, key=lambda q: math.hypot(q.x - (px + nx * 6), q.y - (pz + nz * 6)))
            wx, wz = w.x + nx * GAP, w.y + nz * GAP
            apron = Polygon([(wx - ux * 1.5, wz - uz * 1.5), (wx + ux * 1.5, wz + uz * 1.5),
                             (wx + ux * 1.5 + nx * RIG, wz + uz * 1.5 + nz * RIG), (wx - ux * 1.5 + nx * RIG, wz - uz * 1.5 + nz * RIG)])
            if foot.buffer(-0.05).intersects(apron) or any(o.intersects(apron) for o in others):
                continue
            if any(r.intersects(apron) for r in hits(rtree, apron, roads)):
                continue
            if any(t.intersection(apron).area > 0.5 for t in hits(ttree, apron, trees)):
                continue
            lot = sum(l.intersection(apron).area for l in hits(ltree, apron, lots)) / apron.area if ltree else 0
            spots.append((s, wx, wz, lot))
        if len(spots) < 3:
            continue
        drive = any(sv.distance(LineString([(ax + nx * 12, az + nz * 12), (bx + nx * 12, bz + nz * 12)])) < 14 for sv in hits(svtree, LineString([(ax, az), (bx, bz)]).buffer(30), service))
        lotShare = sum(sp[3] for sp in spots) / len(spots)
        score = len(spots) * (1.6 if drive else 0.6) * (1 - 0.8 * lotShare)
        if lotShare > 0.5:
            continue
        if not best or score > best[0]:
            best = (score, spots, math.atan2(nx, nz), lotShare, drive)
    if not best:
        continue
    _, spots, yaw, lotShare, drive = best
    # two or three rigs at neighbouring doors, toward one end (docks bunch there), the rest of the doors empty
    want = 3 if len(spots) >= 8 else 2
    run = []
    for sp in spots:
        if run and abs(sp[0] - run[-1][0] - SPACING) > 0.1:
            if len(run) >= want:
                break
            run = []
        run.append(sp)
    run = run[:want]
    if len(run) < 2:
        continue
    for k, sp in enumerate(run):
        # (a lumber yard's: one a flatbed)
        flat = 1 if kind == 'lumber' and k == 1 else 0
        docks += [round(sp[1], 2), round(sp[2], 2), round(yaw, 4), flat]
    print(f'{name or kind:32s} {len(run)} rigs  doors {len(spots):2d}  lot {lotShare:.2f}  drive {drive}  at {round(run[0][1])}, {round(run[0][2])}')

path = os.path.join(ROOT, 'Web/data/truck-docks.json')
json.dump({'docks': docks}, open(path, 'w'), separators=(',', ':'))
print(f'{len(docks) // 4} rigs at docks, {os.path.getsize(path)} bytes')
