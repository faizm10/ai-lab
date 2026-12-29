# CityPulse

The [homepage](http://localhost:3000/) is a small static page in `labs/site` that links to CityPulse.

Watches Toronto's transit, roads, weather, planning and event feeds, and tells you only what affects your day.

You give it a commute or say what you care about ("new condos near King and Bathurst"). It checks every change in the city against your actual stops, streets and travel times, and explains both what it flagged and what it ruled out.

## Using it

The Toronto map opens at [CityPulse](http://localhost:3000/labs/citypulse). Search for an address, intersection or station, or toggle vehicle positions and neighbourhood boundaries. On phones, drag the dashboard up for more space.

- **Overview** lets you toggle map layers and inspect recent feed changes. Each layer shows a citywide count for the selected time. The timeline chart covers all categories. Zoom in for minor incidents.
- **Rapid transit** opens a TTC line, its service alerts and a list of stops. Pick a stop to locate it on the map. Hover over a station, vehicle or incident to preview it. Press `/` to search the map.
- **Commute** holds your route, travel times, personal briefing and saved watches.
- **Ask** takes a question or a request ("Closures near Union Station", "How is the 504?", "Watch for new condos near King and Bathurst"). It moves the map, highlights what it finds and lists each check as it runs. Watches it creates keep running after you leave.
- **Timeline** replays today and shows what is scheduled for later. It is drawn from published start and end times and work hours. Things that ended before CityPulse began recording are missing, and it says so.
- Click a marker, vehicle or neighbourhood for details and to follow it. Drag the details panel by its header, or use the arrow keys.

What is live: bus and streetcar positions (about every 12 seconds) and changes to incidents (about every 15 seconds, once the feeds are re-read). The TTC does not publish train positions, so none are drawn. Between two reports a vehicle glides from the first position to the second.

### Regional commutes

In Commute, select Transit and enable **Include GO Transit**. Try Oakville GO to Union Station GO, or continue to Eglinton Station for a TTC transfer. The planner uses scheduled GO trains and buses, estimated TTC headway waits, and walking transfers. Toronto addresses and GO stops are searchable. Regional endpoints must be within 1.2 km of a served GO stop. Driving and biking stay within the Toronto network.

The bundled GO timetable is a representative Wednesday, January 6, 2027. Travel days control alert windows. The timetable does not adapt to weekends or holidays. GO vehicle positions, cancellations and delay alerts are unavailable. For a refresh, review the [Metrolinx terms and schedule](https://www.gotransit.com/en/partner-with-us/software-developers) and use an authorized GO GTFS ZIP. Run `npm run build:go -- .cache/go.zip` with Python 3, then restart the development server or rebuild production. The importer chooses the Wednesday with the most trips and compiles `data/toronto/go.json.gz`.

Data used in this product or service is provided with the permission of Metrolinx. Metrolinx makes no representations or warranties of any kind, express or implied, with respect to the Data and assumes no responsibility for the accuracy or currency of the data used in this product or service.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. No keys are needed: data goes into an embedded Postgres in `.data/`, and rules make the decisions. The first load takes about a minute because the city's events file is large. Development refreshes the feeds every minute; set `CITYPULSE_TICKER=off` to stop that.

Copy `.env.example` to `.env.local` to add:

| Setting | What it turns on |
|---|---|
| `AI_GATEWAY_API_KEY` | AI triage and wording, and an agent that understands freer questions |
| VAPID keys (`npm run keys:push`) | Browser notifications |
| `DATABASE_URL` | Hosted Postgres with PostGIS, such as Supabase |

## Checks

```bash
npm run check     # types, lint, tests, evals
npm run eval      # matching, goal parsing and grounding; adds model evals when a key is set
```

## How it works

```
feeds → normalise → events + change log → match (rules) → agent (AI, optional) → guardrails → inbox / push
```

- `lib/sources` has one adapter per feed. Each validates its input and returns the same event shape.
- `lib/match` decides relevance with geometry, routes and schedules. No AI.
- `workflows` holds the durable pulse and the per-person agent. Each step is checkpointed and retried.
- `lib/agent/grounding.ts` checks the AI's output. It can lower an alert's urgency but never raise it, and any number it writes must appear in the source facts. Otherwise the built-in wording is used.
- `lib/plan` does place search and trip planning from open data, so home and work addresses are not sent to a geocoding or routing service. Map tiles come from OpenFreeMap, which can see which area is being viewed.
- `lib/agent/city.ts` is the conversational agent. The AI model and the rules used without a key call the same tools and stream the same messages (`lib/agent/protocol.ts`).
- `components/map/engine.ts` owns the map: layers, animation and camera. React only hands it state.
- `/labs/citypulse/status` shows feed health and recent runs.

To add a city, add an entry in `lib/cities`, write its adapters, and build its network files (`npm run build:network` and `npm run build:neighbourhoods` do this for Toronto).

## Deploy to Vercel

1. Create a Postgres database with PostGIS and run `supabase/migrations/0001_init.sql`.
2. Set `DATABASE_URL`, `AI_GATEWAY_API_KEY` and the VAPID keys on the project.
3. Deploy. `vercel.json` schedules a pulse every 15 minutes, the most frequent the Hobby plan allows. On Pro, change it to every minute or two.

Vercel Schedules is in beta and must be available to your team.

Functions run in Portland (`pdx1`) to sit next to the Supabase database in Oregon (`us-west-2`). If the database moves, change `regions` in `vercel.json` to match.

See [docs/PLAN.md](docs/PLAN.md) for the research, data sources, architecture and roadmap.
