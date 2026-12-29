import gtfsrt from "gtfs-realtime-bindings";
import { describe, expect, it } from "vitest";
import { routeLines } from "@/lib/live/lines";
import { parseVehicles } from "@/lib/live/vehicles";

const { transit_realtime: rt } = gtfsrt;
const NOW = 1_800_000_000;
const v = (id: string, o: { route?: string; at?: number; lat?: number; occ?: number } = {}) => ({
  id, vehicle: { trip: o.route === "" ? {} : { routeId: o.route ?? "504" }, vehicle: { id }, timestamp: o.at ?? NOW - 20, position: { latitude: o.lat ?? 43.65, longitude: -79.38, bearing: 90 }, ...(o.occ === undefined ? {} : { occupancyStatus: o.occ }) },
});
const parse = (entity: object[]) => parseVehicles(rt.FeedMessage.encode(rt.FeedMessage.fromObject({ header: { gtfsRealtimeVersion: "2.0" }, entity })).finish(), "toronto", NOW);

describe("live vehicles", () => {
  it("keeps a vehicle in service", () => expect(parse([v("1", { occ: 2 })])).toEqual([["1", "504", -79.38, 43.65, 90, 2, NOW - 20, ""]]));
  it("drops stale, unassigned, unknown and out-of-area vehicles", () => expect(parse([v("1", { at: NOW - 600 }), v("2", { route: "" }), v("3", { route: "9999" }), v("4", { lat: 0 })])).toEqual([]));
  it("does not guess crowding when it isn't reported", () => expect(parse([v("1")])[0][5]).toBe(-1));
  it("draws a line for each direction", () => { const l = routeLines("toronto", "504"); expect(l).toHaveLength(2); expect(l[0].line.length).toBeGreaterThan(20); });
});

describe("rapid transit map", () => {
  it("keeps platform coordinates but labels transfer stations only once", async () => {
    const { GET } = await import("@/app/api/lines/route");
    const network = await GET().json();
    const stations: GeoJSON.Feature<GeoJSON.Point, {station: string; lines: string; id: string; label: boolean}>[] = network.stations.features;
    const labelled = stations.filter(s => s.properties.label);
    expect(new Set(labelled.map(s=>s.properties.station)).size).toBe(labelled.length);
    const transfer = stations.filter(s => s.properties.station==="Bloor-Yonge");
    expect(transfer.map(s=>s.properties.id).sort()).toEqual(["1","2"]);
    expect(transfer.filter(s=>s.properties.label)).toHaveLength(1);
    expect(transfer.every(s=>s.properties.lines==="1 / 2")).toBe(true);
    for (const line of network.features) {
      const stops = stations.filter(s=>s.properties.id===line.properties.id);
      expect(stops.length).toBeGreaterThan(1);
      expect(stops.every(s=>s.geometry.coordinates.every(Number.isFinite))).toBe(true);
    }
  });
});
