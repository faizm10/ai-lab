import { describe, expect, it } from "vitest";
import { planOptions, planTransit } from "@/lib/plan";
import { searchPlaces } from "@/lib/plan/search";

const city = "toronto";
const place = (name: string) => searchPlaces(city, name)[0].at;
const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

describe("arrive by", () => {
  const from = place("Oakville GO"),
    to = place("Eglinton Station");

  it("leaves as late as possible and still arrives in time with GO", () => {
    const options = planOptions(city, from, to, "transit", { arriveBy: "09:00", includeGO: true });
    expect(options.length).toBeGreaterThan(0);
    for (const o of options) expect(mins(o.departAt!) + o.minutes).toBeLessThanOrEqual(540);
    const [best] = options;
    expect(options.every((o) => o.departAt! <= best.departAt!)).toBe(true);
    // Five minutes on the platform, and leaving any later than the train misses the deadline.
    const train = best.legs.find((l) => l.departure)!;
    expect(mins(train.departure!) - mins(best.departAt!)).toBeGreaterThanOrEqual(5);
    const late = mins(best.departAt!) + 6;
    expect(late + planTransit(city, from, to, {}, hhmm(late))!.minutes).toBeGreaterThan(540);
  });

  it("subtracts the typical trip time for TTC-only trips", () => {
    const [a, b] = [place("Kennedy Station"), place("High Park Station")];
    const [o] = planOptions(city, a, b, "transit", { arriveBy: "09:00" });
    expect(mins(o.departAt!) + o.minutes).toBe(540);
    expect(planOptions(city, a, b, "transit")[0].departAt).toBeUndefined();
  });

  it("finds nothing when no trip can arrive in time", () => {
    expect(planOptions(city, from, to, "transit", { arriveBy: "00:20", includeGO: true })).toEqual([]);
    expect(planOptions(city, place("Kennedy Station"), place("High Park Station"), "transit", { arriveBy: "00:10" })).toEqual([]);
  });
});
