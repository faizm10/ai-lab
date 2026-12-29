"use client";
import { useEffect, useRef, useState } from "react";
import type { Commute, Itinerary, Mode } from "@/lib/types";
import { daysLabel, span, tripSteps } from "@/lib/plan/steps";
import { api, clock12, hhmm12, type Hit } from "./api";
import { Glyph, Problem } from "./icons";
import { PlaceInput } from "./PlaceInput";
import { RouteBadges, tripFacts, TripSteps } from "./Trip";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MODES: [Mode, string][] = [
  ["transit", "Transit"],
  ["drive", "Drive"],
  ["bike", "Bike"],
];

export function Setup({
  goDate,
  commute,
  stepFree: sf,
  onPreview,
  onSaved,
  onCancel,
}: {
  goDate: string;
  commute: Commute | null;
  stepFree: boolean;
  onPreview(i: Itinerary | null, ends: Pick<Commute, "from" | "to"> | null): void;
  onSaved(): void;
  onCancel?: () => void;
}) {
  const known = (p?: { label: string; at: [number, number] }) => (p ? { ...p, kind: "saved" } : null);
  const [from, setFrom] = useState<Hit | null>(known(commute?.from));
  const [to, setTo] = useState<Hit | null>(known(commute?.to));
  const [mode, setMode] = useState<Mode>(commute?.mode ?? "transit");
  const [includeGO, setGO] = useState(commute ? !!commute.includeGO : true);
  const [days, setDays] = useState(commute?.days ?? [1, 2, 3, 4, 5]);
  const [departAt, setDepart] = useState(commute?.departAt ?? "08:15");
  const [timing, setTiming] = useState<"depart" | "arrive">(commute?.arriveBy ? "arrive" : "depart");
  const [arriveBy, setArrive] = useState(commute?.arriveBy ?? "09:00");
  const [returnAt, setReturn] = useState(commute?.returnAt ?? "17:30");
  const [stepFree, setStepFree] = useState(sf);
  const [options, setOptions] = useState<Itinerary[] | null>(null);
  const [pick, setPick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flips, setFlips] = useState(0);
  const latest = useRef(0);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  /** Look for routes as soon as both ends are known. Only the newest search may answer. */
  const plan = (
    a: Hit | null,
    b: Hit | null,
    m: Mode,
    go = includeGO,
    when: { timing: "depart" | "arrive"; time: string } = {
      timing,
      time: timing === "arrive" && m === "transit" ? arriveBy : departAt,
    },
  ) => {
    const { time } = when;
    const arrive = m === "transit" && when.timing === "arrive";
    const mine = ++latest.current;
    setOptions(null);
    setError(null);
    if (!a || !b || !time) {
      if (a || b) onPreview(null, null);
      setBusy(false);
      return;
    }
    setBusy(true);
    api<Itinerary[]>("plan", "POST", { from: a.at, to: b.at, mode: m, includeGO: go, ...(arrive ? { arriveBy: time } : { departAt: time }) })
      .then((list) => {
        if (mine !== latest.current) return;
        const keep = Math.max(
          0,
          list.findIndex((o) => o.label === commute?.outbound.label),
        );
        setOptions(list);
        setPick(keep);
        onPreview(list[keep], { from: a, to: b });
      })
      .catch((e: Error) => {
        if (mine === latest.current) {
          setError(e.message);
          onPreview(null, null);
        }
      })
      .finally(() => {
        if (mine === latest.current) setBusy(false);
      });
  };
  const start = useRef(() => plan(from, to, mode));
  useEffect(() => {
    const t = setTimeout(() => start.current(), 0);
    return () => clearTimeout(t);
  }, []);
  const save = () =>
    run(async () => {
      await api("commute", "PUT", {
        from: { label: from!.label, at: from!.at },
        to: { label: to!.label, at: to!.at },
        mode,
        includeGO,
        days,
        departAt,
        ...(arriving && { arriveBy }),
        returnAt,
        option: options![pick].label,
        stepFree,
      });
      onSaved();
    });

  const arriving = mode === "transit" && timing === "arrive";
  const retime = (next: "depart" | "arrive", time: string) => {
    setTiming(next);
    if (next === "arrive") setArrive(time);
    else setDepart(time);
    // Without GO, a leaving time does not change which routes are best.
    if (next !== timing || next === "arrive" || (mode === "transit" && includeGO))
      plan(from, to, mode, includeGO, { timing: next, time });
  };
  const lastLeave = options?.[0]?.departAt;
  const fastest = Math.min(...(options ?? []).map((o) => o.minutes));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (options) save();
        else plan(from, to, mode);
      }}
      className="space-y-3"
    >
      <div className="group-box relative">
        <span
          aria-hidden
          className="absolute top-[31px] left-[18px] h-3 w-3 rounded-full border-[3px] border-you"
        />
        <span
          aria-hidden
          className="absolute top-[48px] bottom-[43px] left-[23px] border-l-2 border-dotted border-field"
        />
        <span aria-hidden className="absolute bottom-[25px] left-[18px] h-3 w-3 rounded-full bg-you" />
        <PlaceInput
          key={`f${flips}`}
          label="From"
          value={from}
          onPick={(h) => {
            setFrom(h);
            plan(h, to, mode);
          }}
          placeholder="Address or station"
        />
        <div className="mr-14 ml-11 border-t border-line" />
        <PlaceInput
          key={`t${flips}`}
          label="To"
          value={to}
          onPick={(h) => {
            setTo(h);
            plan(from, h, mode);
          }}
          placeholder="Address or station"
        />
        <button
          type="button"
          aria-label="Swap start and destination"
          className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full bg-raised p-2 text-ink disabled:opacity-40"
          disabled={!from && !to}
          onClick={() => {
            setFrom(to);
            setTo(from);
            setFlips(flips + 1);
            plan(to, from, mode);
          }}
        >
          <Glyph i="swap" size={16} />
        </button>
      </div>
      <div role="group" aria-label="How you travel" className="group-box grid grid-cols-3 p-1">
        {MODES.map(([m, l]) => (
          <button
            type="button"
            key={m}
            aria-pressed={mode === m}
            className={`rounded-xl py-2 text-sm font-semibold transition-colors ${mode === m ? "bg-raised text-ink shadow-sm" : "text-soft hover:text-ink"}`}
            onClick={() => {
              setMode(m);
              plan(from, to, m);
            }}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="group-box">
        <div className="grid grid-cols-2 divide-x divide-line">
          <div className="px-3.5 py-2.5 text-xs text-soft">
            {mode === "transit" ? (
              <div role="group" aria-label="Plan by" className="flex gap-3">
                {(
                  [
                    ["depart", "Leave at"],
                    ["arrive", "Arrive by"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={timing === key}
                    className="timing"
                    onClick={() => timing !== key && retime(key, key === "arrive" ? arriveBy : departAt)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : (
              "Leave at"
            )}
            <input
              type="time"
              required
              aria-label={arriving ? "Arrive by" : "Leave at"}
              className="time"
              value={arriving ? arriveBy : departAt}
              onChange={(e) => retime(arriving ? "arrive" : "depart", e.target.value)}
            />
          </div>
          <label className="px-3.5 py-2.5 text-xs text-soft">
            Head home at
            <input
              type="time"
              required
              className="time"
              value={returnAt}
              onChange={(e) => setReturn(e.target.value)}
            />
          </label>
        </div>
        <div
          role="group"
          aria-label="Days you travel"
          className="flex flex-wrap justify-between border-t border-line px-3 py-2.5"
        >
          <p className="mb-1.5 w-full px-0.5 text-xs text-soft">{daysLabel(days)}</p>
          {DAYS.map((d, i) => {
            const on = days.includes(i);
            return (
              <button
                type="button"
                key={d}
                aria-label={d}
                aria-pressed={on}
                className={`h-9 w-9 rounded-full text-sm font-semibold transition-colors ${on ? "bg-you/18 text-ink" : "text-faint hover:text-ink"}`}
                onClick={() =>
                  setDays(on && days.length > 1 ? days.filter((x) => x !== i) : [...new Set([...days, i])].sort())
                }
              >
                {d[0]}
              </button>
            );
          })}
        </div>
      </div>
      {mode === "transit" && (
        <div className="group-box divide-y divide-line">
          <label className="trip-toggle">
            <span>
              Include GO Transit
              <small>Regional trains and buses</small>
            </span>
            <input
              type="checkbox"
              checked={includeGO}
              onChange={(e) => {
                setGO(e.target.checked);
                plan(from, to, mode, e.target.checked);
              }}
            />
          </label>
          <label className="trip-toggle">
            <span>
              Step-free access
              <small>Watch elevators on my trip</small>
            </span>
            <input type="checkbox" checked={stepFree} onChange={(e) => setStepFree(e.target.checked)} />
          </label>
        </div>
      )}

      {options && (
        <fieldset className="rise">
          <legend className="mb-1.5 px-1 text-sm font-bold">
            {options.length > 1 ? "Choose your route" : "Your route"}
          </legend>
          <div className="space-y-2">
            {options.map((o, i) => (
              <div key={o.label} className="route-option" data-on={pick === i || undefined}>
                <label>
                  <input
                    type="radio"
                    name="option"
                    className="sr-only"
                    checked={pick === i}
                    onChange={() => {
                      setPick(i);
                      onPreview(o, { from: from!, to: to! });
                    }}
                  />
                  <span className="flex items-start justify-between gap-3">
                    <RouteBadges trip={o} />
                    <strong className="shrink-0">{span(o.minutes)}</strong>
                  </span>
                  <span className="route-facts">
                    {[
                      ...(o.departAt ? [`Leave ${hhmm12(o.departAt)}`] : []),
                      `${o.departAt ? "arrive" : "Arrive"} about ${clock12(tripSteps(o, o.departAt ?? departAt).end)}`,
                      ...tripFacts(o, o.departAt ?? departAt),
                    ]
                      .map((fact) => fact.replaceAll(" ", "\u00a0"))
                      .join("\u00a0· ")}
                  </span>
                  {options.length > 1 && (lastLeave ? o.departAt === lastLeave : o.minutes === fastest) && (
                    <span className="route-tag">{lastLeave ? "Leaves latest" : "Fastest"}</span>
                  )}
                </label>
                {pick === i && <TripSteps trip={o} departAt={o.departAt ?? departAt} from={from!.label} to={to!.label} />}
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-soft">
            {mode === "transit"
              ? includeGO
                ? "Weekday estimates include waiting and transfers."
                : "Typical weekday times from the TTC schedule."
              : "Typical times, without live traffic."}
          </p>
        </fieldset>
      )}
      {error && <Problem>{error}</Problem>}
      <div className="setup-actions">
        <button className="btn flex-1" disabled={busy || !from || !to}>
          {busy
            ? options
              ? "Saving…"
              : "Finding routes…"
            : options || !from || !to
              ? commute
                ? "Save commute"
                : "Watch this commute"
              : "Try again"}
        </button>
        {onCancel && (
          <button type="button" className="text-sm font-semibold text-soft" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      {mode === "transit" && includeGO && (
        <div className="go-note">
          <p>GO times use the {goDate} weekday schedule. Weekend service and live GO delays are excluded.</p>
          <p>
            Data used in this product or service is provided with the permission of Metrolinx. Metrolinx makes no
            representations or warranties of any kind, express or implied, with respect to the Data and assumes no
            responsibility for the accuracy or currency of the data used in this product or service.
          </p>
        </div>
      )}
    </form>
  );
}
