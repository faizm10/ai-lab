import { reachable } from "@/lib/plan/transit";
import { z } from "zod";
import { createWatch } from "@/lib/watches";
import { getDb, json } from "@/lib/db";
import { planOptions } from "@/lib/plan";
import { body, HttpError, ok, withUser } from "@/lib/session/http";
import { pointSchema, type Commute } from "@/lib/types";

const place = z.object({ label: z.string().min(1).max(80), at: pointSchema });
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const schema = z.object({ includeGO: z.boolean().default(false), from: place, to: place, mode: z.enum(["transit", "drive", "bike"]), days: z.array(z.number().int().min(0).max(6)).min(1), departAt: time, arriveBy: time.optional(), returnAt: time, option: z.string().max(200), stepFree: z.boolean().default(false) });

export const PUT = (req: Request) => withUser(async (u) => {
  const b = await body(req, schema);
  // Plan again on the server: the client chooses which option, not what is in it.
  const includeGO = b.mode === "transit" && b.includeGO;
  if (![b.from.at, b.to.at].every(p => reachable(u.cityId, p, includeGO)))
    throw new HttpError(400, "These places are outside the selected service area.");
  const arriveBy = b.mode === "transit" ? b.arriveBy : undefined;
  const out = planOptions(u.cityId, b.from.at, b.to.at, b.mode, { departAt: b.departAt, arriveBy, includeGO });
  const back = planOptions(u.cityId, b.to.at, b.from.at, b.mode, { departAt: b.returnAt, includeGO });
  const outbound = out.find((o) => o.label === b.option) ?? out[0];
  if (!outbound || !back.length) throw new HttpError(404, outbound ? "No return trip found. Try heading home earlier." : "No route found between these places");
  const routes = (o: (typeof back)[number]) => o.legs.map((l) => l.route ?? "").filter(Boolean).sort().join();
  const inbound = back.find((o) => routes(o) === routes(outbound)) ?? back[0];
  const data: Omit<Commute, "id"> = { includeGO, from: b.from, to: b.to, mode: b.mode, days: b.days, departAt: outbound.departAt ?? b.departAt, ...(arriveBy && { arriveBy }), returnAt: b.returnAt, outbound, inbound };

  const db = await getDb();
  const id = await db.tx(async (tx) => {
    await tx.query("update users set settings = settings || $2::text::jsonb where id = $1", [u.id, json({ stepFree: b.stepFree })]);
    await tx.query("delete from watches where user_id = $1 and spec -> 'scope' ->> 'type' = 'commute'", [u.id]);
    await tx.query("delete from commutes where user_id = $1", [u.id]);
    const [c] = await tx.query<{ id: string }>("insert into commutes (user_id, data) values ($1, $2::text::jsonb) returning id", [u.id, json(data)]);
    return c.id;
  });
  const w = await createWatch(u.id, "Anything that affects my commute", { title: `Commute to ${b.to.label}`.slice(0, 80), scope: { type: "commute", commuteId: id }, categories: ["transit", "road", "weather"], keywords: [], minSeverity: 0 }, { ...data, id });
  return ok({ commuteId: id, watch: w });
}, true);
