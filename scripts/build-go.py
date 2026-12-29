"""Compile a representative Wednesday of GO GTFS. Input is a local Metrolinx ZIP."""
import csv
import datetime
import gzip
import io
import json
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

feed = zipfile.ZipFile(sys.argv[1])


def read(table):
    with feed.open(table + '.txt') as file:
        yield from csv.DictReader(io.TextIOWrapper(file, encoding='utf-8-sig'))


def seconds(value):
    h, m, s = map(int, value.split(':'))
    return 3600 * h + 60 * m + s


# GO uses calendar_dates alone. Pick a full service day, skipping reduced holiday service.
dates = defaultdict(set)
for row in read('calendar_dates'):
    if row['exception_type'] == '1' and datetime.datetime.strptime(row['date'], '%Y%m%d').weekday() == 2:
        dates[row['date']].add(row['service_id'])
counts = Counter(r['service_id'] for r in read('trips'))
date = max(sorted(dates), key=lambda d: sum(counts[s] for s in dates[d]))
trips = {r['trip_id']: r for r in read('trips') if r['service_id'] in dates[date]}
route_ids = {r['route_id'] for r in trips.values()}
routes = {r['route_id']: dict(id='GO:' + r['route_short_name'], short=r['route_short_name'],
                              long=r['route_long_name'], type=int(r['route_type']), color='42CF96')
          for r in read('routes') if r['route_id'] in route_ids}
times = defaultdict(list)
for r in read('stop_times'):
    if r['trip_id'] in trips:
        times[r['trip_id']].append((int(r['stop_sequence']), r['stop_id'], seconds(r['arrival_time']),
                                    seconds(r['departure_time']), r['pickup_type'], r['drop_off_type']))
active = {row[1] for rows in times.values() for row in rows}
stops = [['GO:' + r['stop_id'], r['stop_name'], float(r['stop_lon']), float(r['stop_lat'])]
         for r in read('stops') if r['stop_id'] in active]
index = {s[0][3:]: i for i, s in enumerate(stops)}
shape_ids = {r['shape_id'] for r in trips.values()}
shapes = defaultdict(list)
for r in read('shapes'):
    if r['shape_id'] in shape_ids:
        shapes[r['shape_id']].append((int(r['shape_pt_sequence']), round(float(r['shape_pt_lon']), 6),
                                      round(float(r['shape_pt_lat']), 6)))


def distance(a, b):
    return ((a[0] - b[0]) * .72)**2 + (a[1] - b[1])**2


def geometry(shape, seq):
    points = []
    for _, x, y in sorted(shapes[shape]):
        if not points or distance(points[-1], (x, y)) > .00028**2:
            points.append((x, y))
    coords = [stops[i][2:] for i in seq]
    if not points:
        return list(range(len(seq))), [v for p in coords for v in p]
    at = []
    for coord in coords:
        start = at[-1] if at else 0
        at.append(min(range(start, len(points)), key=lambda i: distance(points[i], coord)))
    return at, [v for p in points for v in p]


# Group only trips with identical running times and boarding restrictions.
patterns = {}
geometries = {}
paths = {}
for key, trip in trips.items():
    rows = sorted(times[key])
    _, ids, arr, dep, pickup, dropoff = zip(*rows)
    seq = tuple(index[i] for i in ids)
    shape = trip['shape_id']
    route = routes[trip['route_id']]['id']
    offsets = tuple(a - dep[0] for a in arr)
    board = tuple(d - dep[0] for d in dep)
    signature = (route, shape, seq, offsets, board, pickup, dropoff, trip['trip_headsign'])
    if signature not in patterns:
        if (shape, seq) not in geometries:
            geometries[shape, seq] = geometry(shape, seq)
        at, path = geometries[shape, seq]
        paths[shape] = path
        patterns[signature] = dict(route=route, dir=int(trip['direction_id']), headsign=trip['trip_headsign'],
                                   stops=seq, t=offsets, board=board, at=at, shape=shape, trips=0, headway=0,
                                   noPickup=[i for i, v in enumerate(pickup) if v == '1'],
                                   noDropoff=[i for i, v in enumerate(dropoff) if v == '1'], departures=[])
    p = patterns[signature]
    p['trips'] += 1
    p['departures'].append(dep[0])
for p in patterns.values():
    p['departures'].sort()
output = Path('data/toronto/go.json.gz')
payload = dict(serviceDate=date, paths=paths, routes=list(routes.values()), stops=stops, patterns=list(patterns.values()))
output.write_bytes(gzip.compress(json.dumps(payload, separators=(',', ':')).encode(), mtime=0))
print(date, len(routes), 'routes,', len(stops), 'stops,', len(trips), 'trips,', len(patterns), 'patterns')
