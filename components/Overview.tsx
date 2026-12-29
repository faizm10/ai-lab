"use client";
import { useState } from "react";
import type { Category } from "@/lib/types";
import type { LonLat } from "@/lib/geo";
import { ago, clock12, LABEL } from "./api";
import type { Change } from "./hooks";
import { Glyph, Icon } from "./icons";
import type { CityFeature, Selection } from "./map/engine";

export const LAYERS: Category[] = ["transit", "road", "development", "event"];
const names = { ...LABEL, transit: "Transit alerts", road: "Road restrictions" };
export function Layers({
  active,
  layers,
  onLayers,
  at,
  ready,
}: {
  active: CityFeature[];
  layers: Category[];
  onLayers(l: Category[]): void;
  at: number | null;
  ready: boolean;
}) {
  return (
    <section aria-label="Map layers" className="layer-section">
      <div className="section-title">
        <h2>Map layers</h2>
        <span>
          {ready
            ? `${active.length.toLocaleString("en-CA")} ${at === null ? "active" : "at " + clock12(at)}`
            : "Loading…"}
        </span>
      </div>
      <div className="layer-list">
        {LAYERS.map((c) => {
          const on = layers.includes(c);
          const count = active.filter((f) => f.properties.c === c).length;
          return (
            <button
              key={c}
              aria-pressed={on}
              className="layer-tile"
              onClick={() => onLayers(on ? layers.filter((x) => x !== c) : [...layers, c])}
              title={`${on ? "Hide" : "Show"} ${names[c].toLowerCase()} on the map`}
            >
              <Icon c={c} size={20} />
              <span className="layer-name">{names[c]}</span>
              <span className="layer-value">{ready ? count.toLocaleString("en-CA") : "–"}</span>
              <i className="switch" aria-hidden />
            </button>
          );
        })}
      </div>
    </section>
  );
}

export type RailLine = { id: string; name: string; color: string; stops: { name: string; at: LonLat }[] };

export function RailLines({
  lines,
  selected,
  onSelect,
}: {
  lines: RailLine[];
  selected: string | null;
  onSelect(id: string): void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  if (!lines.length) return null;
  const active = lines.find((l) => l.id === (hovered ?? selected));
  return (
    <section className="rail-lines" aria-label="Rapid transit lines">
      <div className="section-title">
        <h2>Rapid transit</h2>
        <span>{active?.name ?? "TTC"}</span>
      </div>
      <div className="line-picker">
        {lines.map(({ id, name, color }) => (
          <button
            key={id}
            aria-label={`Line ${id} · ${name}`}
            aria-pressed={selected === id}
            onMouseEnter={() => setHovered(id)}
            onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered(id)}
            onBlur={() => setHovered(null)}
            onClick={() => onSelect(id)}
            style={{ "--rail": color } as React.CSSProperties}
          >
            <span data-line={id}>{id}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function Updates({
  recent,
  now,
  ready,
  onSelect,
}: {
  recent: Change[];
  now: number;
  ready: boolean;
  onSelect(s: Selection, p?: LonLat): void;
}) {
  const [all, setAll] = useState(false);
  const items = recent.filter((c, i) => recent.findIndex((o) => o.t === c.t && o.c === c.c) === i);
  return (
    <section className="updates">
      <div className="section-title">
        <h2>Latest updates</h2>
        {recent.length > 4 && (
          <button onClick={() => setAll(!all)}>
            {all ? "Show less" : "View all"} <Glyph i={all ? "up" : "chevron"} size={13} />
          </button>
        )}
      </div>
      {!recent.length && (
        <p className="text-sm text-soft">{ready ? "No recent changes reported." : "Checking city feeds…"}</p>
      )}
      <ul>
        {(all ? recent : items.slice(0, 4)).map((c) => {
          const [lead, ...parts] = c.t.split(": ");
          const hasTitle = parts.length > 0 && lead.length < 40;
          if (parts[0] === lead) parts.shift();
          return (
            <li key={c.n}>
              <button onClick={() => onSelect({ type: "event", id: c.id }, c.p ?? undefined)}>
                <Icon c={c.c} size={18} />
                <span className="min-w-0 flex-1">
                  <span className="update-meta">
                    <b>{hasTitle ? lead : LABEL[c.c]}</b>
                    <time dateTime={c.at}>{ago(now - Date.parse(c.at))}</time>
                  </span>
                  <span className={all ? "" : "line-clamp-2"}>
                    {c.change === "resolved" ? "Cleared · " : c.escalated ? "Escalated · " : ""}
                    {hasTitle ? parts.join(": ") : c.t}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
