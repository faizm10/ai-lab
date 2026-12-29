"use client";
import { useMemo, useState } from "react";
import type { LonLat } from "@/lib/geo";
import type { Itinerary } from "@/lib/types";
import { ago, api, hhmm12, LABEL, type Insight, type Me } from "./api";
import { useNow, type Change } from "./hooks";
import { Glyph, Icon } from "./icons";
import { InsightRow, RuledOut } from "./Insights";
import type { Selection } from "./map/engine";
import { TripSteps, TripSummary } from "./Trip";

const TONE = { clear: "text-clear", heads_up: "text-ink", disrupted: "text-transit" };
const VERB = { created: "New", updated: "Updated", resolved: "Cleared" };

export function JustIn({ recent, onSelect }: { recent: Change[]; onSelect(s: Selection, at?: LonLat): void }) {
  const now = useNow(20_000), [all, setAll] = useState(false);
  return (
    <>
      <h3 className="mt-6 text-sm font-bold">Just in</h3>
      {recent.length ? <ul className="mt-1">{recent.slice(0, all ? 20 : 4).map((c) => (
        <li key={c.n} className="rise"><button className="flex w-full items-start gap-2.5 py-2 text-left text-sm" onClick={() => onSelect({ type: "event", id: c.id }, c.p ?? undefined)}><Icon c={c.c} size={17} /><span className="min-w-0 flex-1 leading-snug"><span className={c.change === "resolved" ? "text-soft line-through" : ""}>{c.t}</span><span className="block text-xs text-soft">{c.escalated ? "Got worse" : VERB[c.change]}, {ago(now - Date.parse(c.at))}</span></span></button></li>
      ))}</ul> : <p className="mt-1 text-sm text-soft">No changes recorded in the last 24 hours. New ones appear here by themselves.</p>}
      {recent.length > 4 && <button className="quiet" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${Math.min(20, recent.length) - 4} more`}</button>}
    </>
  );
}

export function Today({ me, trip, heading, openId, onOpen, recent, onSelect, onEdit, onChanged }: { me: Me; trip: Itinerary | null; heading: "outbound" | "inbound"; openId: string | null; onOpen(x: Insight): void; recent: Change[]; onSelect(s: Selection, at?: LonLat): void; onEdit(): void; onChanged(): void }) {
  const [showAll, setShowAll] = useState(false);
  const kept = useMemo(() => me.insights.filter((x) => x.decision !== "suppress"), [me]), ruledOut = useMemo(() => me.insights.filter((x) => x.decision === "suppress"), [me]);
  const b = me.briefing, c = me.commute;
  const pick = (w: Me["watches"][number]) => { const s = w.spec.scope; if (s.type === "routes") onSelect({ type: "route", id: s.routes[0] }); else if (s.type === "place") onSelect(s.area ? { type: "hood", name: s.area } : null, s.at); };
  return (
    <>
      <h2 className={`text-[25px] leading-[1.15] font-extrabold tracking-tight text-balance ${TONE[b.tone]}`}>{b.headline}</h2>
      <p className="mt-1.5 text-[15px]">{b.detail}</p>
      {c && trip && b.commute ? <>
        <section className="trip-card" aria-label="Your next trip">
          <div className="flex items-center justify-between gap-3">
            <h3 className="min-w-0 truncate text-sm font-bold">{b.commute.label}{heading === "outbound" && c.arriveBy && <span className="font-normal text-soft"> by {hhmm12(c.arriveBy)}</span>}</h3>
            <button className="quiet shrink-0" aria-label="Edit commute" onClick={onEdit}>Edit</button>
          </div>
          <TripSummary trip={trip} departAt={b.commute.when} minutes={b.commute.minutes} />
          <TripSteps trip={trip} departAt={b.commute.when} minutes={b.commute.minutes} from={heading === "outbound" ? c.from.label : c.to.label} to={heading === "outbound" ? c.to.label : c.from.label} insights={me.insights.filter((x) => x.evidence.direction === heading || x.evidence.direction === "both")} onOpen={onOpen} />
          {b.commute.slowZones > 0 && <p className="mt-2 text-xs text-soft">{b.commute.slowZones} slow {b.commute.slowZones === 1 ? "zone" : "zones"} on this trip{Math.round(b.commute.slowSec / 60) > 0 ? ", included in the arrival time" : ""}.</p>}
        </section>
      </> : <button className="btn mt-4" onClick={onEdit}>Add your commute</button>}
      {b.weather && <p className="mt-3 text-sm">{b.weather.tempC !== null && <strong>{Math.round(b.weather.tempC)}°</strong>} {b.weather.text}{(b.weather.gustKmh ?? 0) >= 50 ? `, gusts to ${b.weather.gustKmh} km/h` : ""}{b.weather.aqhi !== null && b.weather.aqhi >= 4 ? `, air quality index ${Math.round(b.weather.aqhi)}` : ""}</p>}

      <h3 className="mt-6 text-sm font-bold">Worth knowing</h3>
      {kept.length ? <ul>{kept.slice(0, showAll ? undefined : 4).map((x) => <InsightRow key={x.id} x={x} open={openId === x.id} onToggle={() => onOpen(x)} onChanged={onChanged} />)}</ul> : <p className="mt-1 mb-3 text-sm text-soft">Nothing on your watches right now. I’ll tell you when that changes.</p>}
      {kept.length > 4 && <button className="quiet pb-3" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show ${kept.length - 4} more`}</button>}
      <RuledOut items={ruledOut} />
      <JustIn recent={recent} onSelect={onSelect} />

      <h3 className="mt-6 text-sm font-bold">Monitoring</h3>
      <ul className="divide-y divide-line">{me.watches.map((w) => (
        <li key={w.id} className="flex items-center gap-1 py-1.5">
          <button className="min-w-0 flex-1 py-1 text-left" onClick={() => pick(w)}><span className="block truncate text-[15px] font-semibold">{w.spec.title}</span><span className="block truncate text-sm text-soft">{w.spec.categories.map((x) => LABEL[x]).join(", ")}{w.spec.keywords.length ? `: ${w.spec.keywords.join(", ")}` : ""}</span></button>
          <button aria-label={`Stop monitoring ${w.spec.title}`} className="p-2 text-soft hover:text-ink" onClick={() => void api(`watches/${w.id}`, "DELETE").then(onChanged)}><Glyph i="close" size={15} /></button>
        </li>))}</ul>
    </>
  );
}
