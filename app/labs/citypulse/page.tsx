import { DEFAULT_CITY } from "@/lib/cities";
import { goData } from "@/lib/plan/network";
import { App } from "@/components/App";

export default function CityPulse() {
  const d = goData(DEFAULT_CITY).serviceDate;
  const date = new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6));
  return <App goDate={date.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })} />;
}
