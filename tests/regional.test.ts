import { describe, expect, it } from "vitest";
import { planTransit, reachable } from "@/lib/plan/transit";
import { searchPlaces } from "@/lib/plan/search";
import { regionalNet, transitNet } from "@/lib/plan/network";
import { groupMarkers } from "@/components/map/markers";
import type { CityFeature } from "@/components/map/engine";

const city = "toronto";
const place = (name: string) => searchPlaces(city, name)[0].at;

describe("regional transit", () => {
  it("separates route identifiers and restricts regional access to GO stops", () => {
    const oakville = place("Oakville GO");
    expect(reachable(city, oakville, false)).toBe(false);
    expect(reachable(city, oakville, true)).toBe(true);
    expect(reachable(city, [0, 0], true)).toBe(false);
    expect(regionalNet(city).routeById.get("GO:LW")?.type).toBe(2);
    expect(transitNet(city).routeById.has("GO:LW")).toBe(false);
  });

  it("chooses a direct train when an unnecessary transfer ties its arrival", () => {
    const from = place("Oakville GO"),
      to = place("Union Station GO");
    const trip = planTransit(city, from, to, {}, "08:15")!;
    expect(trip.label).toBe("GO Lakeshore West");
    expect(trip.legs).toHaveLength(1);
    expect(trip.legs[0].departure! >= "08:15").toBe(true);
    expect(trip.legs[0].geometry.length).toBeGreaterThan(100);
    const later = planTransit(city, from, to, {}, "09:15")!;
    expect(later.legs[0].departure! >= "09:15").toBe(true);
    const back = planTransit(city, to, from, {}, "17:30")!;
    expect(back.legs[0].departure! >= "17:30").toBe(true);
  });

  it("connects to TTC and uses scheduled regional buses", () => {
    const mixed = planTransit(city, place("Oakville GO"), place("Eglinton Station"), {}, "08:15")!;
    expect(mixed.legs.map((l) => l.route)).toEqual(expect.arrayContaining(["GO:LW", "1"]));
    const bus = planTransit(city, place("Square One"), place("Union Station GO"), {}, "08:15")!;
    expect(bus.legs.some((l) => l.routeType === 3 && l.route?.startsWith("GO:"))).toBe(true);
  });
});

describe("map markers", () => {
  const pin = (id: string, x: number, s: number): CityFeature => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [x, 0] },
    properties: { id, p: [x, 0], s, c: "road", k: "", t: "", x: [], r: 0 },
  });
  it("groups across cell boundaries, preserves the most urgent report and exposes selections", () => {
    const features = [pin("a", 29, 1), pin("b", 31, 3), pin("c", 65, 1)];
    const project = ([x, y]: number[]) => ({ x, y });
    const groups = groupMarkers(features, project, 30);
    expect(groups).toHaveLength(2);
    expect(groups[0].feature.properties.id).toBe("b");
    expect(groups[0].members).toHaveLength(2);
    expect(groupMarkers(features, project, 30, "a")).toHaveLength(3);
    expect(groupMarkers(features, project, 1)).toHaveLength(3);
  });
});
