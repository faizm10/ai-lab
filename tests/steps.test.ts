import { describe, expect, it } from "vitest";
import { daysLabel, span, towards, tripSteps } from "@/lib/plan/steps";
import type { Itinerary, Leg } from "@/lib/types";

const leg = (l: Partial<Leg>): Leg => ({ kind: "transit", minutes: 0, geometry: [], ...l });
const trip: Itinerary = {
  mode: "transit",
  minutes: 75,
  label: "GO Lakeshore West → Line 1",
  legs: [
    leg({ minutes: 49, departure: "08:30", arrival: "09:04" }),
    leg({ kind: "walk", minutes: 1 }),
    leg({ minutes: 25 }),
  ],
};

describe("trip steps", () => {
  it("shows the wait for a scheduled train apart from the ride", () => {
    const t = tripSteps(trip, "08:15");
    expect(t.steps.map((s) => [s.start, s.end, s.wait])).toEqual([
      [510, 544, 15],
      [544, 545, 0],
      [545, 570, 0],
    ]);
    expect(t).toMatchObject({ start: 495, end: 570, transfers: 1, walk: 1, wait: 15 });
  });
  it("adds slow-zone delay to the arrival", () => {
    expect(tripSteps(trip, "08:15", 78).end).toBe(573);
  });
  it("keeps counting past midnight", () => {
    const late = { ...trip, minutes: 45, legs: [leg({ minutes: 45, departure: "00:05", arrival: "00:35" })] };
    expect(tripSteps(late, "23:50").steps[0]).toMatchObject({ start: 1445, end: 1475, wait: 15 });
  });
  it("writes short labels", () => {
    expect(towards("North - 97C Yonge towards Eglinton Station")).toBe("Eglinton Station");
    expect(towards("LW - Union Station GO")).toBe("Union Station GO");
    expect(towards()).toBeNull();
    expect([span(45), span(60), span(75)]).toEqual(["45 min", "1 h", "1 h 15 min"]);
    expect([daysLabel([5, 1, 2, 3, 4]), daysLabel([0, 6]), daysLabel([2])]).toEqual([
      "Weekdays",
      "Weekends",
      "1 day a week",
    ]);
  });
});
