import { RAIL_COLORS } from "@/lib/rail-colors";
import { DEFAULT_CITY } from "@/lib/cities";
import { RAPID, routeLines } from "@/lib/live/lines";
import { transitNet } from "@/lib/plan/network";

export const dynamic = "force-static";

/** The most frequent pattern in each direction supplies the line geometry and stops. */
export function GET() {
  const net = transitNet(DEFAULT_CITY);
  const stations: GeoJSON.Feature<
    GeoJSON.Point,
    { id: string; name: string; color: string; station: string; terminal: boolean; label: boolean; lines: string }
  >[] = [];
  const interchanges = new Map<string, string[]>();
  const features = RAPID.flatMap((id) => {
    const line = routeLines(DEFAULT_CITY, id)[0];
    const route = net.routeById.get(id);
    if (!line || !route) return [];
    const properties = { id, color: RAIL_COLORS[id] ?? "#" + route.color, name: route.long.replace(/ Line$/, "") };
    const stops = line.stops;
    stops.forEach((index, i) => {
      const [, label, lon, lat] = net.stops[index];
      const station = label.replace(/ Station - .*$/, "");
      const lines = interchanges.get(station) ?? [];
      lines.push(id);
      interchanges.set(station, lines);
      stations.push({
        type: "Feature",
        properties: {
          ...properties,
          station,
          label: lines.length === 1,
          lines: id,
          terminal: i === 0 || i === stops.length - 1,
        },
        geometry: { type: "Point", coordinates: [lon, lat] },
      });
    });
    return [{ type: "Feature", properties, geometry: { type: "LineString", coordinates: line.line } }];
  });
  // Each platform keeps its own coordinates, but a transfer has one map label.
  for (const { properties } of stations) {
    properties.lines = interchanges.get(properties.station)!.join(" / ");
  }
  return Response.json(
    { type: "FeatureCollection", features, stations: { type: "FeatureCollection", features: stations } },
    { headers: { "cache-control": "public, max-age=86400" } },
  );
}
