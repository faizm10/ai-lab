import { reachable } from "@/lib/plan/transit";
import { z } from "zod";
import { DEFAULT_CITY, getCity } from "@/lib/cities";
import { planOptions } from "@/lib/plan";
import { body, guard, HttpError, ok } from "@/lib/session/http";
import { pointSchema } from "@/lib/types";

const schema = z.object({
  includeGO: z.boolean().default(false),
  departAt: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .default("08:15"),
  arriveBy: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  from: pointSchema,
  to: pointSchema,
  mode: z.enum(["transit", "drive", "bike"]),
});
export const POST = (req: Request) =>
  guard(async () => {
    const b = await body(req, schema);
    const city = getCity(DEFAULT_CITY);
    const go = b.mode === "transit" && b.includeGO;
    if (![b.from, b.to].every((p) => reachable(city.id, p, go)))
      throw new HttpError(
        400,
        go
          ? "Choose a Toronto location or a place within 1.2 km of a GO stop."
          : "For trips outside Toronto, select Transit and include GO Transit.",
      );
    const options = planOptions(city.id, b.from, b.to, b.mode, {
      departAt: b.departAt,
      arriveBy: b.arriveBy,
      includeGO: go,
    });
    if (!options.length)
      throw new HttpError(
        404,
        b.mode === "transit" && b.arriveBy
          ? "No transit trip arrives by then. Try a later time."
          : b.mode === "transit"
          ? "No transit trip found. The two places may be within walking distance."
          : "No route found between these places",
      );
    return ok(options);
  });
