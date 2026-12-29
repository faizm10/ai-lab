import type { Itinerary, Leg } from "@/lib/types";

const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
/** A clock time at or after `from`, allowing for trips that cross midnight. */
const after = (t: string, from: number) => {
  let m = mins(t);
  while (m < from - 720) m += 1440;
  return m;
};

export interface Step {
  leg: Leg;
  /** Minutes after midnight, past 1440 when the trip crosses it. */
  start: number;
  end: number;
  /** Time on the platform before a scheduled departure. Unscheduled rides fold their wait into the ride. */
  wait: number;
  /** True when the times come from a published departure. */
  scheduled: boolean;
}

/** Puts clock times on each leg, and separates waiting from riding where the schedule says when a vehicle leaves. */
export function tripSteps(trip: Itinerary, departAt: string, minutes = trip.minutes) {
  const start = mins(departAt);
  let t = start;
  const steps = trip.legs.map((leg): Step => {
    const scheduled = !!leg.departure && !!leg.arrival;
    const from = scheduled ? Math.max(t, after(leg.departure!, t)) : t;
    const end = scheduled ? Math.max(from, after(leg.arrival!, from)) : from + leg.minutes;
    const step = { leg, start: from, end, wait: from - t, scheduled };
    t = end;
    return step;
  });
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  return {
    steps,
    start,
    end: start + minutes,
    minutes,
    transfers: Math.max(0, trip.legs.filter((l) => l.kind === "transit").length - 1),
    walk: sum(trip.legs.filter((l) => l.kind === "walk").map((l) => l.minutes)),
    wait: sum(steps.map((s) => s.wait)),
  };
}

/** "North - 97C Yonge towards Eglinton Station" → "Eglinton Station" */
export const towards = (headsign?: string) => headsign?.split(/ towards | - /i).at(-1)?.trim() || null;

export const span = (min: number) =>
  min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;

export function daysLabel(days: number[]) {
  const key = [...days].sort().join("");
  if (key === "12345") return "Weekdays";
  if (key === "0123456") return "Every day";
  if (key === "06") return "Weekends";
  return `${days.length} ${days.length === 1 ? "day" : "days"} a week`;
}
