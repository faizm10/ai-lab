# CityPulse and homepage

Work in /Applications/vscode/outofservice. Read AGENTS.md and the relevant installed Next guides before coding. Preserve the existing uncommitted CityPulse design work. The user wants a dark, minimal homepage at / with no navbar and CityPulse as the only project, a polished CityPulse map at /labs/citypulse, and GO train and bus commute planning.

Run npm run dev for Next on 3000. The other eight experiments, their evaluation coordinator and scripts/serve-labs.mjs were removed at the user's request on December 29, 2026. A full copy is in .cache/removed-labs (git-ignored, local only). The user accepted the Metrolinx agreement and authorized downloading GO-GTFS.zip to .cache/go.zip. Keep the permission notice with the commute planner. No credentials are needed for scheduled service.

## Implemented

- The root route serves labs/site/index.html, a static page with no JavaScript. Its stylesheet and images use /lab-assets. The CityPulse page and status page are under app/labs/citypulse.
- The commute view is a step-by-step trip in components/Trip.tsx. Clock times, waits and labels come from lib/plan/steps.ts, tested in tests/steps.test.ts.
- Transit can be planned by arrival time. planArriveBy in lib/plan/transit.ts finds the latest departure; the commute stores it as departAt alongside arriveBy, so alerts and briefings use departAt as usual.
- In components/map/engine.ts and markers.ts, groups depend on screen distance. Clicking zooms or opens a report picker for coincident points. Vehicle arrows and route labels share one collision-aware symbol. The TTC route colours are in lib/rail-colors.ts. GO preview geometry appears in green with stop labels.
- scripts/build-go.py produced data/toronto/go.json.gz from the authorized feed. Rebuild with npm run build:go -- .cache/go.zip and restart Next. Preserve the compiled file with the app. The local source ZIP is ignored. The selected service day is Wednesday, January 6, 2027, with 44 routes, 885 stops and 1,794 trips. API plan and commute support includeGO with local departure/return times. New transit commutes opt in by default. Existing TTC-only commutes keep their settings.
- GO data is scheduled service only. All travel days use the same weekday pattern. No live GO alerts, weekend timetables or regional address geocoder. TTC waits and walking transfers are estimates. See README.md for the data notice. A future improvement would be date-specific calendar and real-time feeds if requested.

## Verification

Chrome smoke tests covered desktop and phone layouts, category filtering, TTC line focus, clicking a downtown group to zoom, and saving an Oakville GO to Union Station GO round trip in a fresh browser context. The temporary account was removed. Additional API checks covered Pickering, Square One and Eglinton Station. No deployment or commit requested.

After the commute redesign and lab removal, run npm run check and npm run build. The optional model evaluation is skipped without credentials.
