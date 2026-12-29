import type { StyleSpecification } from "maplibre-gl";
import type { Category } from "@/lib/types";
import { early } from "../api";

export const COLORS: Record<Category, string> = {
  transit: "#9aabff",
  road: "#ffac55",
  weather: "#97beff",
  development: "#3fcbb3",
  event: "#d792ea",
};
export const INK: { ink: string; halo: string; vehicle: string; onVehicle: string; trip: string } = {
  ink: "#eaf1f6",
  halo: "#0b1218",
  vehicle: "#9fb3c2",
  onVehicle: "#0b1218",
  trip: "#62b0ff",
};
/** The lake and ground set the palette the panels sit on. */
const GROUND: Record<string, [prop: string, value: string]> = {
  background: ["background-color", "#151a20"],
  water: ["fill-color", "#142e3e"],
  waterway: ["line-color", "#142e3e"],
  landuse_residential: ["fill-color", "#111920"],
  landuse_park: ["fill-color", "#10211f"],
  landcover_wood: ["fill-color", "#10201e"],
  building: ["fill-color", "#141d25"],
  highway_minor: ["line-color", "#19232c"],
  highway_major_casing: ["line-color", "#151a20"],
  highway_major_inner: ["line-color", "#22303b"],
  highway_major_subtle: ["line-color", "#1d2933"],
  highway_motorway_casing: ["line-color", "#151a20"],
  highway_motorway_inner: ["line-color", "#2c3d4a"],
  highway_motorway_subtle: ["line-color", "#24323e"],
  highway_path: ["line-color", "#152029"],
  railway: ["line-color", "#1b2630"],
  "aeroway-taxiway": ["line-color", "#1b2630"],
  "aeroway-runway-casing": ["line-color", "#1b2630"],
  "aeroway-area": ["fill-color", "#141d25"],
  "aeroway-runway": ["line-color", "#22303b"],
};

/** Our layers go above every road and below the first street or place name. Some styles also label water early on. */
export const isLabel = (l: { id: string; type: string }) =>
  l.type === "symbol" && /^(highway.name|place|label)/.test(l.id);

let cache: Promise<StyleSpecification> | undefined;
/* eslint-disable @typescript-eslint/no-explicit-any */
export function loadStyle(): Promise<StyleSpecification> {
  if (!cache) {
    const url = "https://tiles.openfreemap.org/styles/dark";
    const p = early(url).then(async (r) => {
      if (!r.ok) throw new Error("The base map isn't responding");
      const s = (await r.json()) as StyleSpecification;
      const source = (s.layers.find((l) => (l as any)["source-layer"] === "building") as any)?.source;
      for (const l of s.layers as any[]) {
        const o = GROUND[l.id];
        if (o) {
          l.paint = { ...l.paint, [o[0]]: o[1] };
          delete l.paint["fill-pattern"];
        }
        if (l.type === "symbol" && l.paint)
          l.paint = {
            ...l.paint,
            "text-color": /^place/.test(l.id) ? "#9db0bf" : "#5d7284",
            "text-halo-color": "#151a20",
          };
        // Street names only help once a person is close enough to read the streets.
        if (/^highway.name/.test(l.id)) l.minzoom = Math.max(l.minzoom ?? 0, 12.6);
      }
      if (source) {
        const at = s.layers.findIndex(isLabel);
        s.layers.splice(at < 0 ? s.layers.length : at, 0, {
          id: "buildings-3d",
          type: "fill-extrusion",
          source,
          "source-layer": "building",
          minzoom: 14,
          paint: {
            "fill-extrusion-color": [
              "interpolate",
              ["linear"],
              ["coalesce", ["get", "render_height"], 5],
              0,
              "#17222c",
              80,
              "#203040",
              250,
              "#31485b",
            ],
            "fill-extrusion-height": [
              "interpolate",
              ["linear"],
              ["zoom"],
              14,
              0,
              15,
              ["coalesce", ["get", "render_height"], 5],
            ],
            "fill-extrusion-base": [
              "interpolate",
              ["linear"],
              ["zoom"],
              14,
              0,
              15,
              ["coalesce", ["get", "render_min_height"], 0],
            ],
            "fill-extrusion-opacity": 0.82,
          },
        } as any);
      }
      return s;
    });
    p.catch(() => {
      cache = undefined;
    });
    cache = p;
  }
  return cache;
}
