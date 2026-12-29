import { span, towards, tripSteps } from "@/lib/plan/steps";
import { GO_COLOR, RAIL_COLORS } from "@/lib/rail-colors";
import type { Itinerary, Leg } from "@/lib/types";
import { clock12, type Insight } from "./api";

const isGO = (l: Leg) => !!l.route?.startsWith("GO:");
const legColor = (l: Leg) =>
  l.kind === "walk" ? undefined : isGO(l) ? GO_COLOR : (RAIL_COLORS[l.route ?? ""] ?? "var(--you)");
const short = (min: number) => clock12(min).replace(/ .*/, "");
const count = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** The part of the name the badge leaves out: "Lakeshore West", "Yonge", "Line 1". */
const rideName = (l: Leg) => {
  const name = l.routeName ?? "";
  if (name.startsWith("GO Bus")) return "GO bus";
  if (isGO(l)) return name.replace("GO ", "");
  return name.startsWith("Line") ? name : name.replace(`${l.route} `, "");
};

function Badge({ leg }: { leg: Leg }) {
  const id = leg.route?.replace("GO:", "") ?? "";
  return (
    <span className="route-badge" style={{ "--route": legColor(leg) } as React.CSSProperties}>
      {isGO(leg) ? `GO ${id}` : id}
    </span>
  );
}

/** The rides in order, as the badges people see on signs. */
export function RouteBadges({ trip }: { trip: Itinerary }) {
  const rides = trip.legs.filter((l) => l.kind === "transit");
  if (!rides.length) return <span className="font-semibold">{trip.label.replace(/^via/, "Via")}</span>;
  return (
    <span className="route-badges">
      <span className="sr-only">{trip.label}</span>
      {rides.map((l, i) => (
        <span key={i} aria-hidden>
          {i > 0 && <i>›</i>}
          <Badge leg={l} />
        </span>
      ))}
    </span>
  );
}

/** What people compare first: when they arrive, how long it takes, and how much hassle it is. */
export function tripFacts(trip: Itinerary, departAt: string) {
  const t = tripSteps(trip, departAt);
  if (trip.mode !== "transit") return [];
  return [
    t.transfers ? count(t.transfers, "transfer") : "No transfers",
    ...(t.walk >= 3 ? [`${t.walk} min walk`] : []),
    ...(t.wait >= 5 ? [`${t.wait} min wait`] : []),
  ];
}

export function TripSummary({ trip, departAt, minutes }: { trip: Itinerary; departAt: string; minutes?: number }) {
  const t = tripSteps(trip, departAt, minutes);
  return (
    <div className="trip-summary">
      <div>
        <span>Leave</span>
        <strong>{clock12(t.start)}</strong>
      </div>
      <i aria-hidden>→</i>
      <div>
        <span>Arrive about</span>
        <strong>{clock12(t.end)}</strong>
      </div>
      <em>{span(t.minutes)}</em>
    </div>
  );
}

/** The trip from top to bottom: when to be where, what to board, and where to get off. */
export function TripSteps({
  trip,
  departAt,
  minutes,
  from,
  to,
  insights = [],
  onOpen,
}: {
  trip: Itinerary;
  departAt: string;
  minutes?: number;
  from: string;
  to: string;
  insights?: Insight[];
  onOpen?(x: Insight): void;
}) {
  const t = tripSteps(trip, departAt, minutes);
  return (
    <ol className="trip-steps" aria-label={`Steps from ${from} to ${to}`}>
      <li className="trip-end">
        <time>{short(t.start)}</time>
        <div>
          <b>{from}</b>
          {t.steps[0]?.wait > 0 && <p>{t.steps[0].wait} min until departure</p>}
        </div>
      </li>
      {t.steps.map(({ leg, start, end, wait, scheduled }, i) => {
        const next = t.steps[i + 1]?.leg.stops?.[0].name ?? to;
        if (leg.kind === "walk")
          return (
            <li key={i} className="trip-walk">
              <time />
              <div>
                <p>
                  Walk {leg.minutes} min to {next}
                </p>
              </div>
            </li>
          );
        const hits = insights.filter(
          (x) =>
            x.decision !== "suppress" &&
            x.category !== "weather" &&
            x.evidence.leg === (leg.routeName ?? leg.streets?.[0]),
        );
        const stops = leg.stops ?? [];
        const headed = towards(leg.headsign);
        return (
          <li
            key={i}
            className="trip-ride"
            data-alert={hits.length > 0 || undefined}
            style={{ "--route": legColor(leg) } as React.CSSProperties}
          >
            <time>{leg.kind === "transit" && `${scheduled ? "" : "~"}${short(start)}`}</time>
            <div>
              {leg.kind === "street" ? (
                <>
                  <b>{trip.mode === "bike" ? "Bike" : "Drive"}</b>
                  <p>
                    {trip.label} · {span(leg.minutes)}
                  </p>
                </>
              ) : (
                <>
                  {i > 0 && wait > 0 && <p>{wait} min wait</p>}
                  <b className="trip-route">
                    <Badge leg={leg} />
                    {rideName(leg)}
                  </b>
                  <p>
                    Board at <strong>{stops[0]?.name}</strong>
                    {headed && `, toward ${headed}`}
                  </p>
                  <p>
                    {count(Math.max(1, stops.length - 1), "stop")} ·{" "}
                    {scheduled ? span(end - start) : `about ${span(leg.minutes)} with wait`}
                  </p>
                  <p>
                    Get off at <strong>{stops.at(-1)?.name}</strong>
                    {scheduled && ` at ${short(end)}`}
                  </p>
                </>
              )}
              {hits.map((x) => (
                <button key={x.id} type="button" className="trip-alert" onClick={() => onOpen?.(x)}>
                  {x.headline}
                </button>
              ))}
            </div>
          </li>
        );
      })}
      <li className="trip-end">
        <time>~{short(t.end)}</time>
        <div>
          <b>{to}</b>
        </div>
      </li>
    </ol>
  );
}
