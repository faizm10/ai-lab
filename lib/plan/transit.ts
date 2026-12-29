import { distM, type LonLat } from "@/lib/geo";
import type { Itinerary, Leg } from "@/lib/types";
import { getCity, inBounds } from "@/lib/cities";
import { Heap } from "./heap";
import { nearCells, regionalNet, transitNet, type TransitNet } from "./network";

/** Walking metres per second, with a detour factor for the street grid. */
const WALK = 1.3 / 1.25;
const MAX_ACCESS_M = 1200;
const MAX_TRANSFER_M = 220;
const TRANSFER_PENALTY = 240;

export interface Avoid {
  routes?: string[];
  /** Block riding between these stations on the given route. */
  segment?: { route: string; stops: string[]; dir?: number };
}

function stopsNear(net: TransitNet, p: LonLat, r: number): [number, number][] {
  const found: [number, number][] = [];
  for (const k of nearCells(p, r))
    for (const s of net.grid.get(k) ?? []) {
      const d = distM(p, [net.stops[s][2], net.stops[s][3]]);
      if (d <= r) found.push([s, d]);
    }
  return found;
}

export function reachable(cityId: string, point: LonLat, includeGO: boolean) {
  if (inBounds(getCity(cityId), point)) return true;
  if (!includeGO) return false;
  const net = regionalNet(cityId);
  return stopsNear(net, point, MAX_ACCESS_M).some(([s]) => net.stops[s][0].startsWith("GO:"));
}

/** Supplying a local departure time enables scheduled GO trips alongside frequency-based TTC service. */
export function planTransit(
  cityId: string,
  from: LonLat,
  to: LonLat,
  avoid: Avoid = {},
  departAt?: string,
): Itinerary | null {
  const net = departAt ? regionalNet(cityId) : transitNet(cityId);
  const [hours, minutes] = (departAt ?? "00:00").split(":").map(Number);
  const start = hours * 3600 + minutes * 60;
  const ttcCount = transitNet(cityId).stops.length;
  const S = net.stops.length;
  const offsets: number[] = [];
  let total = S;
  for (const p of net.patterns) {
    offsets.push(total);
    total += p.stops.length;
  }

  const banned = new Set(avoid.routes ?? []);
  const seg = avoid.segment;
  const segStops = new Set(seg?.stops ?? []);
  const cost = new Float64Array(total + 1).fill(Infinity);
  const prev = new Int32Array(total + 1).fill(-1);
  const boards = new Uint16Array(total + 1);
  const DEST = total;
  const egress = new Map(stopsNear(net, to, MAX_ACCESS_M));
  const heap = new Heap();
  const relax = (node: number, c: number, via: number) => {
    // When a local and express arrive together, avoid changing trains en route.
    const count = via < 0 ? 0 : boards[via] + Number(via < S && node >= S && node !== DEST);
    if (c < cost[node] || (c === cost[node] && count < boards[node])) {
      cost[node] = c;
      prev[node] = via;
      boards[node] = count;
      heap.push(c, node);
    }
  };
  for (const [s, d] of stopsNear(net, from, MAX_ACCESS_M)) relax(s, d / WALK, -2);

  while (heap.size) {
    const [c, n] = heap.pop();
    if (c > cost[n]) continue;
    if (n === DEST) break;
    if (n < S) {
      const here: LonLat = [net.stops[n][2], net.stops[n][3]];
      const out = egress.get(n);
      if (out !== undefined) relax(DEST, c + out / WALK, n);
      const first = prev[n] === -2;
      for (const [pi, k] of net.boardings[n]) {
        const p = net.patterns[pi];
        if (k === p.stops.length - 1 || banned.has(p.route)) continue;
        const ready = c + (first ? 0 : TRANSFER_PENALTY);
        if (p.departures) {
          if (p.noPickup?.includes(k)) continue;
          const board = p.board![k];
          const run = p.departures.find((t) => t + board >= start + ready);
          if (run !== undefined) relax(offsets[pi] + k, run + board - start, n);
        } else {
          relax(offsets[pi] + k, ready + Math.min(p.headway * 30, 900), n);
        }
      }
      // One walking transfer at a time: do not chain walks.
      if (!first && prev[n] >= S)
        for (const [m, d] of stopsNear(net, here, departAt ? 500 : MAX_TRANSFER_M)) {
          if (d > MAX_TRANSFER_M && n < ttcCount && m < ttcCount) continue;
          if (m !== n) relax(m, c + d / WALK, n);
        }
    } else {
      // binary search for the pattern this onboard node belongs to
      let lo = 0,
        hi = offsets.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (offsets[mid] <= n) lo = mid;
        else hi = mid - 1;
      }
      const p = net.patterns[lo];
      const k = n - offsets[lo];
      if (!p.noDropoff?.includes(k)) relax(p.stops[k], c, n);
      if (k + 1 < p.stops.length) {
        const blocked =
          seg &&
          seg.route === p.route &&
          (seg.dir === undefined || seg.dir === p.dir) &&
          segStops.has(net.stops[p.stops[k]][0]) &&
          segStops.has(net.stops[p.stops[k + 1]][0]);
        if (!blocked) {
          const time = p.board && prev[n] < S ? p.board[k] : p.t[k];
          relax(n + 1, c + Math.max(p.board ? 0 : 20, p.t[k + 1] - time), n);
        }
      }
    }
  }
  if (cost[DEST] === Infinity) return null;

  const pathNodes: number[] = [];
  for (let n = prev[DEST]; n >= 0; n = prev[n]) pathNodes.push(n);
  pathNodes.reverse();

  const at = (s: number): LonLat => [net.stops[s][2], net.stops[s][3]];
  const legs: Leg[] = [];
  const walk = (a: LonLat, b: LonLat) => {
    const m = distM(a, b);
    if (m > 40) legs.push({ kind: "walk", minutes: Math.max(1, Math.round(m / WALK / 60)), geometry: [a, b] });
  };
  walk(from, at(pathNodes[0]));
  for (let i = 0; i < pathNodes.length;) {
    if (pathNodes[i] < S) {
      if (i > 0 && pathNodes[i - 1] < S) walk(at(pathNodes[i - 1]), at(pathNodes[i]));
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < pathNodes.length && pathNodes[j + 1] >= S) j++;
    const pi = offsets.findLastIndex((o) => o <= pathNodes[i]);
    const p = net.patterns[pi];
    const a = pathNodes[i] - offsets[pi],
      b = pathNodes[j] - offsets[pi];
    const r = net.routeById.get(p.route)!;
    const geometry: LonLat[] = [];
    for (let v = p.at[a]; v <= p.at[b]; v++) geometry.push([p.shape[v * 2], p.shape[v * 2 + 1]]);
    legs.push({
      kind: "transit",
      minutes: Math.max(
        1,
        Math.round(
          (departAt
            ? cost[pathNodes[j]] - cost[pathNodes[i - 1]]
            : p.t[b] - p.t[a] + Math.min(p.headway * 30, 900)) / 60,
        ),
      ),
      ...(p.departures
        ? { departure: clock(start + cost[pathNodes[i]]), arrival: clock(start + cost[pathNodes[j]]) }
        : {}),
      geometry: geometry.length > 1 ? geometry : [at(p.stops[a]), at(p.stops[b])],
      route: r.id,
      routeName: p.departures
        ? r.type === 2
          ? `GO ${r.long}`
          : `GO Bus ${r.short}`
        : r.type === 1 || r.id.length === 1
          ? `Line ${r.short}`
          : `${r.short} ${r.long}`,
      routeType: r.type,
      color: r.color,
      dir: p.dir,
      headsign: p.headsign,
      stops: p.stops.slice(a, b + 1).map((s) => ({ id: net.stops[s][0], name: net.stops[s][1], at: at(s) })),
    });
    i = j + 1;
  }
  walk(at(pathNodes.findLast((n) => n < S)!), to);

  const rides = legs.filter((l) => l.kind === "transit");
  if (!rides.length) return null;
  return {
    mode: "transit",
    minutes: departAt ? Math.round(cost[DEST] / 60) : legs.reduce((s, l) => s + l.minutes, 0),
    label: rides.map((l) => (l.departure || l.routeName!.startsWith("Line") ? l.routeName : l.route)).join(" → "),
    legs,
  };
}

function clock(t: number) {
  return [Math.floor(t / 3600) % 24, Math.floor(t / 60) % 60].map((v) => String(v).padStart(2, "0")).join(":");
}

/** How far ahead of the arrival time to look for a departure, in minutes. */
const LOOKBACK = 360;
/** Minutes to be on the platform before a scheduled first departure. */
const EARLY = 5;

/** The trip that leaves latest and still arrives by the given time. */
export function planArriveBy(
  cityId: string,
  from: LonLat,
  to: LonLat,
  avoid: Avoid,
  arriveBy: string,
  includeGO: boolean,
): Itinerary | null {
  const [h, m] = arriveBy.split(":").map(Number);
  const due = h * 60 + m;
  if (!includeGO) {
    // Frequency-based trips take the same time whenever they start.
    const trip = planTransit(cityId, from, to, avoid);
    return trip && trip.minutes <= due ? { ...trip, departAt: clock((due - trip.minutes) * 60) } : null;
  }
  // Leaving later never gets you there earlier, so the last departure that works can be bisected.
  let lo = Math.max(0, due - LOOKBACK),
    hi = due,
    found: { trip: Itinerary; leave: number } | null = null;
  while (lo <= hi) {
    const leave = (lo + hi) >> 1;
    const trip = planTransit(cityId, from, to, avoid, clock(leave * 60));
    if (trip && leave + trip.minutes <= due) {
      found = { trip, leave };
      lo = leave + 1;
    } else hi = leave - 1;
  }
  if (!found) return null;
  const { trip, leave } = found;
  const early = trip.legs.find((l) => l.kind === "transit")?.departure ? Math.min(EARLY, leave) : 0;
  return { ...trip, minutes: trip.minutes + early, departAt: clock((leave - early) * 60) };
}

export interface When {
  departAt?: string;
  arriveBy?: string;
  includeGO?: boolean;
}

/** Distinct options, best first: the quickest, or the latest to leave when there is a time to arrive by. */
export function transitOptions(cityId: string, from: LonLat, to: LonLat, n = 3, when: When = {}): Itinerary[] {
  const { arriveBy, includeGO = false } = when;
  const search = (avoid: Avoid) =>
    arriveBy
      ? planArriveBy(cityId, from, to, avoid, arriveBy, includeGO)
      : planTransit(cityId, from, to, avoid, includeGO ? when.departAt : undefined);
  const best = search({});
  if (!best) return [];
  const out = [best];
  const rides = best.legs.filter((l) => l.kind === "transit").sort((a, b) => b.minutes - a.minutes);
  const banSets = [...new Set(rides.map((r) => r.route!))].map((route) => [route]);
  if (banSets.length > 1) banSets.push([...banSets[0], ...banSets[1]]);
  for (const routes of banSets) {
    if (out.length >= n) break;
    const alt = search({ routes });
    if (alt && alt.minutes <= best.minutes * 1.6 + 5 && !out.some((o) => o.label === alt.label)) out.push(alt);
  }
  return out
    .sort((a, b) => (b.departAt ?? "").localeCompare(a.departAt ?? "") || a.minutes - b.minutes)
    .slice(0, n);
}
