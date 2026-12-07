# Ann Arbor's crosswalks with a beacon or a signal of their own, in the game's frame (metres east and south of Main St
# & Liberty St), written to Web/data/ped-beacons.json for midblock-crossings.js:
#   beacons  flat [x, z, kind]  kind 1: rectangular rapid-flashing beacons (flashing_lights=yes|button), 2: a signal
#            the walker calls with a button (crossing=traffic_signals or crossing:signals=yes)
# From OpenStreetMap's crossing nodes (ODbL). Those at a junction's own lights are left for the game to drop (it knows
# where its junctions are); the rest are mid-block, where the game puts up the beacons, or a pedestrian hybrid beacon
# for a signalised one.
# Input: .lamp/reference/aa/sig/osm_signals.json (Overpass: traffic lights, stop & yield signs and crossings, nodes).
# Run: .lamp/reference/venv/bin/python -I Assets/Tools/build-ped-beacons.py <app folder> [reference folder]
import json, math, os, sys

ROOT = sys.argv[1]
REF = os.path.join(sys.argv[2] if len(sys.argv) > 2 else ROOT, '.lamp/reference/aa')  # (a second folder: where the reference data is, for a worktree)
LAT0, LON0 = 42.27965, -83.74838
A, E2 = 6378137.0, 6.69437999014e-3
phi = math.radians(LAT0)
KX = math.pi / 180 * A / math.sqrt(1 - E2 * math.sin(phi) ** 2) * math.cos(phi)
KY = math.pi / 180 * A * (1 - E2) / (1 - E2 * math.sin(phi) ** 2) ** 1.5
xz = lambda lon, lat: ((lon - LON0) * KX, -(lat - LAT0) * KY)

out, counts = [], {1: 0, 2: 0}
for e in json.load(open(os.path.join(REF, 'sig/osm_signals.json')))['elements']:
    t = e.get('tags', {})
    if t.get('highway') != 'crossing' or 'lat' not in e:
        continue
    kind = 2 if t.get('crossing') == 'traffic_signals' or t.get('crossing:signals') == 'yes' else \
        1 if t.get('flashing_lights') in ('yes', 'button') else 0
    if not kind:
        continue
    x, z = xz(e['lon'], e['lat'])
    out += [round(x, 1), round(z, 1), kind]
    counts[kind] += 1
json.dump({'beacons': out}, open(os.path.join(ROOT, 'Web/data/ped-beacons.json'), 'w'), separators=(',', ':'))
print(f'{counts[1]} crossings with flashing beacons, {counts[2]} with a signal of their own')
