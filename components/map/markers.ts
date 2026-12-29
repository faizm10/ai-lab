import type { CityFeature } from "./engine";
import type { LonLat } from "@/lib/geo";

interface Group {
  feature: CityFeature;
  members: CityFeature[];
  x: number;
  y: number;
}

/** Use screen distance so the same spacing works on pitched maps and small screens. */
export function groupMarkers(
  features: CityFeature[],
  project: (point: LonLat) => { x: number; y: number },
  radius: number,
  pinned?: string,
) {
  const groups: Group[] = [];
  const grid = new Map<string, Group[]>();
  // Anchor groups at the most important report. Panning doesn't move their centres.
  features.sort((a, b) => b.properties.s - a.properties.s || a.properties.id.localeCompare(b.properties.id));
  for (const feature of features) {
    const { p, id } = feature.properties;
    const { x, y } = project(p);
    const col = Math.floor(x / radius),
      row = Math.floor(y / radius);
    let closest: Group | undefined;
    let distance = radius ** 2;
    if (id !== pinned) {
      for (let i = col - 1; i <= col + 1; i++) {
        for (let j = row - 1; j <= row + 1; j++) {
          for (const g of grid.get(i + "/" + j) ?? []) {
            const d = (x - g.x) ** 2 + (y - g.y) ** 2;
            if (d < distance) {
              closest = g;
              distance = d;
            }
          }
        }
      }
    }
    if (closest) closest.members.push(feature);
    else {
      const group = { feature, members: [feature], x, y };
      groups.push(group);
      const key = col + "/" + row;
      if (id !== pinned) grid.set(key, [...(grid.get(key) ?? []), group]);
    }
  }
  return groups;
}
