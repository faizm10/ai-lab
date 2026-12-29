"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MapCommand } from "@/lib/agent/protocol";
import { inRing, type LonLat } from "@/lib/geo";
import type { Vehicle } from "@/lib/live/vehicles";
import type { Category, Commute, Itinerary } from "@/lib/types";
import { AgentInput, AgentLog, AgentStatus, useAgent } from "./Agent";
import { api, clock12, type Hit, type Insight, type Me } from "./api";
import { useLive, useMedia, useNow, usePoll, useVehicles, useWide, type Change } from "./hooks";
import { Glyph, Icon } from "./icons";
import { Inspector, type RouteInfo } from "./Inspector";
import type { CityEngine, CityFeature, Hoods, Selection } from "./map/engine";
import Link from "next/link";
import { LAYERS, Layers, RailLines, type RailLine, Updates } from "./Overview";
import { PlaceInput } from "./PlaceInput";
import { Panel, Sheet } from "./Panel";
import { Settings } from "./Settings";
import { Setup } from "./Setup";
import { Timeline } from "./Timeline";
import { Today } from "./Today";

interface MapData { day: string; midnight: number; since: number | null; features: CityFeature[] }
interface Trip { trip: Itinerary | null; ends: Pick<Commute, "from" | "to"> | null }

const UNION: LonLat = [-79.3806, 43.6453];
const NO_FEATURES: CityFeature[] = [];
// Fetched as soon as this file runs rather than after the first render.
const engineCode = typeof window === "undefined" ? null : import("./map/engine");
engineCode?.catch(() => {});
// Draws nothing. Rendering it on the server lists the map code in the HTML, so it downloads alongside the app instead of after it.
const MapCode = dynamic(() => import("./map/engine").then(() => ({ default: () => null })));

const coords = (g: GeoJSON.Geometry): LonLat[] => (g.type === "GeometryCollection" ? g.geometries.flatMap(coords) : g.type === "Point" ? [g.coordinates as LonLat] : (g.coordinates.flat(g.type === "MultiPolygon" ? 2 : g.type === "Polygon" || g.type === "MultiLineString" ? 1 : 0) as LonLat[]));

export function App({ goDate }: { goDate: string }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [data, setData] = useState<MapData | null>(null);
  const [rails, setRails] = useState<RailLine[]>([]);
  const [hoods, setHoods] = useState<Hoods | null>(null);
  const [offline, setOffline] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [view, setView] = useState<"home" | "commute" | "settings">("home");
  const [layers, setLayers] = useState<Category[]>(["transit", "road"]);
  const [vehiclesOn, setVehiclesOn] = useState(true);
  const [hoodsOn, setHoodsOn] = useState(false);
  const [sel, setSel] = useState<Selection>(null);
  const [byAgent, setByAgent] = useState(false);
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [route, setRoute] = useState<{ id: string; info?: RouteInfo; error?: string } | null>(null);
  const [marked, setMarked] = useState<string[]>([]);
  const [preview, setPreview] = useState<Trip | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [toasts, setToasts] = useState<Change[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [side, setSide] = useState(true);
  const [place,setPlace] = useState<Hit|null>(null);
  const [searchKey,resetSearch] = useState(0);
  const [tab, setTab] = useState<"overview" | "today" | "ask" | "day">("overview");
  const [stop, setStop] = useState<0 | 1 | 2>(1);


  const still = useMedia("(prefers-reduced-motion: reduce)"), wide = useWide();
  const now = useNow(20_000);
  const box = useRef<HTMLDivElement>(null), bounds = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<CityEngine | null>(null);

  // ── Data ────────────────────────────────────────────────────────────
  const refresh = useCallback(() => api<Me | null>("me").then((m) => { setMe(m); setOffline(false); return m; }).catch(() => { setOffline(true); return null; }), []);
  const loadMap = useCallback((v = "") => api<MapData>(`map${v && `?v=${v}`}`).then(setData).catch(() => setOffline(true)), []);
  usePoll(() => void refresh(), 60_000);
  usePoll(() => void loadMap(), 120_000);
  const { recent, pulse, lost } = useLive((fresh) => {
    void loadMap(fresh[0].n);
    void refresh();
    setToasts((t) => [...fresh.filter((c) => (c.change === "created" && c.s >= 1) || c.escalated), ...t].slice(0, 3));
  });
  useEffect(() => { if (!toasts.length) return; const t = setTimeout(() => setToasts((x) => x.slice(0, -1)), 9000); return () => clearTimeout(t); }, [toasts]);

  // ── Selection and camera ────────────────────────────────────────────
  const features = data?.features ?? NO_FEATURES;
  const select = (s: Selection, p?: LonLat) => {
    setSel(s);
    setByAgent(false);
    setExpanded(true);
    if (s && !wide && stop !== 1) setStop(1);
    if (s?.type === "vehicle") setVehicle(engine?.vehicle(s.id) ?? null);
    if (s?.type === "hood") engine?.fitHood(s.name);
    const to = p ?? (s?.type === "event" ? features.find((f) => f.properties.id === s.id)?.properties.p : undefined);
    if (to && s?.type !== "hood") engine?.fly(to);
  };
  const onPick = useRef(select);
  useEffect(() => { onPick.current = select; });

  useEffect(() => {
    let dead = false, made: CityEngine | null = null;
    // Starting the map holds the browser for a moment, so let it draw the panels first.
    const painted = new Promise<void>((k) => {
      setTimeout(k, 600);
      try { new PerformanceObserver((l, o) => { if (l.getEntriesByName("first-contentful-paint").length) { o.disconnect(); k(); } }).observe({ type: "paint", buffered: true }); } catch { k(); }
    });
    void Promise.all([engineCode!, painted]).then(([{ CityEngine }]) => {
      if (dead || !box.current) return;
      made = new CityEngine(box.current, matchMedia("(prefers-reduced-motion: reduce)").matches, {
        select: (s) => onPick.current(s), ready: () => { performance.mark("map-ready"); setMapError(null); }, fail: setMapError,
      });
      setEngine(made);
    }).catch(() => setMapError("The map couldn’t start. Your browser may have WebGL turned off."));
    return () => { dead = true; made?.destroy(); setEngine(null); };
  }, []);
  useEffect(() => {
    if (!engine) return;
    void api<Hoods>("neighbourhoods").then((h) => { setHoods(h); engine.setHoods(h); }).catch(() => {});
    void api<GeoJSON.FeatureCollection<GeoJSON.LineString,Omit<RailLine,"stops">> & { stations: GeoJSON.FeatureCollection<GeoJSON.Point,{id:string;station:string}> }>("lines?v=4").then(({features,stations}) => {
      engine.setRapid({type:"FeatureCollection",features}, stations);
      setRails(features.map(({properties})=>({
        ...properties,
        stops: stations.features.filter(s=>s.properties.id===properties.id).map(s=>({
          name:s.properties.station, at:s.geometry.coordinates as LonLat
        }))
      })));
    }).catch(() => {});
  }, [engine]);

  const live = at === null;
  const nowMin = data ? Math.min(1439, Math.max(0, Math.floor((now - data.midnight) / 60_000))) : 0, t = at ?? nowMin;
  const kept = useMemo(() => (me?.insights ?? []).filter((x) => x.decision !== "suppress"), [me]);
  const inEffect = useMemo(() => features.filter((f) => f.properties.x.some(([a, b]) => t >= a && t < b)), [features, t]);
  const shown = useMemo(() => {
    const m = new Map<string, 1 | 2>();
    const mine = new Set(kept.map((x) => x.event_id));
    for (const { properties: p } of inEffect) if (mine.has(p.id)) m.set(p.id, 2); else if (layers.includes(p.c)) m.set(p.id, 1);
    for (const id of marked) m.set(id, 2);
    if (sel?.type === "event") m.set(sel.id, 2);
    return m;
  }, [inEffect, kept, layers, marked, sel]);
  // Only what is genuinely new or serious pulses, and only while the map shows the present.
  const fresh = useMemo(() => new Set(live ? [...recent.filter((c) => c.change !== "resolved" && (c.change === "created" || c.escalated) && c.s >= 1 && now - Date.parse(c.at) < 30 * 60_000).map((c) => c.id), ...inEffect.filter((f) => f.properties.s >= 4).map((f) => f.properties.id), ...marked.slice(0, 12)] : []), [live, recent, inEffect, marked, now]);
  const selRoute = sel?.type === "route" ? sel.id : sel?.type === "vehicle" ? sel.route : null;

  const { count: vehicleCount, failed: vehiclesFailed } = useVehicles(live && !!engine && (vehiclesOn || !!selRoute), (list) => {
    engine?.setVehicles(list);
    if (sel?.type === "vehicle") { const v = list.find((x) => x[0] === sel.id); if (v) setVehicle(v); }
  });

  const rail = rails.find(r=>r.id===selRoute);
  useEffect(() => engine?.setFeatures(features), [engine, features]);
  useEffect(() => engine?.setShown(shown, fresh), [engine, shown, fresh]);
  useEffect(() => engine?.setSelected(sel), [engine, sel]);
  useEffect(() => engine?.setFocus(!!selRoute || (!!(preview?.trip ?? me?.commute) && !marked.length && sel?.type !== "hood")), [engine, selRoute, preview, me, marked, sel]);

  useEffect(() => engine?.setVehicleFilter(!live ? "none" : selRoute ? [selRoute] : vehiclesOn ? null : "none"), [engine, live, selRoute, vehiclesOn]);
  useEffect(() => {
    const places = (me?.watches ?? []).flatMap((w) => (w.spec.scope.type === "place" ? [w.spec.scope] : []));
    engine?.setAreas(places.filter((s) => !s.area));
    engine?.setHoodStyle(hoodsOn, places.flatMap((s) => (s.area ? [s.area] : [])));
  }, [engine, me, hoodsOn, hoods]);
  useEffect(() => {
    const inset = () => engine?.setInsets(wide
      ? {top: 98, bottom: 148, left: 52, right: sel && expanded ? 452 : 66}
      : {top: 76, bottom: stop===0 ? 144 : Math.min(420, Math.round((window.innerHeight-64)*0.55)), left: 20, right: 20});
    inset();
    window.addEventListener("resize",inset);
    return ()=>window.removeEventListener("resize",inset);
  }, [engine, wide, expanded, sel,stop]);
  useEffect(() => {
    if (!box.current || !engine) return;
    const observer = new ResizeObserver(()=>engine.resize());
    observer.observe(box.current);
    return ()=>observer.disconnect();
  }, [engine]);
  useEffect(()=>engine?.markPlace(place?.at),[engine,place]);

  useEffect(() => {
    if (!selRoute || !engine) return;
    let on = true;
    api<RouteInfo>(`routes/${selRoute}`).then((info) => {
      if (!on) return;
      setRoute({ id: selRoute, info });
    }, (e: Error) => on && setRoute({ id: selRoute, error: e.message }));
    return () => { on = false; };
  }, [engine, selRoute]);
  const routeLine = route?.id === selRoute ? route?.info : undefined;
  useEffect(() => {
    const lines = routeLine?.lines ?? [];
    engine?.setLine((rail ? lines.slice(0, 1) : lines).map(l=>l.line), rail?.color);
  },[engine,routeLine,rail]);
  useEffect(() => { if (routeLine && sel?.type === "route") engine?.fit(routeLine.lines.flatMap((l) => l.line)); }, [engine, routeLine, sel?.type]);

  // ── Your trip ───────────────────────────────────────────────────────
  const commute = me?.commute ?? null;
  const heading = me?.briefing.commute && commute && me.briefing.commute.label === `To ${commute.from.label}` && commute.from.label !== commute.to.label ? "inbound" : "outbound";
  const trip = commute?.[heading] ?? null;
  const tripShown = useMemo<Trip>(() => preview ?? { trip, ends: commute }, [preview, trip, commute]);
  const drawn = useRef<{ engine: CityEngine | null; key: string }>({ engine: null, key: "" });
  const fitTrip = useCallback((x: Trip, jump = false) => { const pts = x.trip?.legs.flatMap((l) => l.geometry) ?? []; if (pts.length) engine?.fit(pts, undefined, jump); else engine?.overview(jump); }, [engine]);
  useEffect(() => {
    if (!engine || me === undefined) return;
    const { trip: i, ends } = tripShown, key = i && ends ? `${ends.from.at}|${ends.to.at}|${i.label}|${i.minutes}` : "";
    if (drawn.current.engine === engine && drawn.current.key === key) return;
    const start = drawn.current.engine !== engine;
    drawn.current = { engine, key };
    engine.setTrip(i, ends, true);
    if (key || start) fitTrip(tripShown, start);
  }, [engine, me, tripShown, fitTrip]);

  // ── Agent ───────────────────────────────────────────────────────────
  // Layers the agent changes to show an answer go back to the person's own choice when the answer is dismissed.
  const own = useRef<Category[] | null>(null);
  const restore = () => { if (own.current) setLayers(own.current); own.current = null; };
  const pickLayers = (l: Category[]) => { own.current = null; setLayers(l); };
  const unmark = () => { setMarked([]); restore(); };
  const obey = (c: MapCommand) => {
    if (c.do === "fly") { setSel(null); engine?.fly(c.at, c.zoom); }
    if (c.do === "highlight") { setMarked(c.ids); if (c.at.length) engine?.fit(c.at); }
    if (c.do === "trip") { setSel(null); setPreview({ trip: c.trip, ends: c.ends }); }
    if (c.do === "route") { select({ type: "route", id: c.id }); setByAgent(true); }
    if (c.do === "area") { select({ type: "hood", name: c.name }); setByAgent(true); }
    if (c.do === "layers") { if (c.keep) own.current = null; else own.current ??= layers; setLayers(LAYERS.filter((l) => c.on.includes(l))); }
    if (c.do === "home") { setSel(null); unmark(); if (preview) setPreview(null); else fitTrip(tripShown); }
  };
  const agent = useAgent({
    centre: () => engine?.centre() ?? UNION, onMap: obey, onWatch: () => void refresh(),
    onNeedCommute: () => { setView("commute"); setSide(true); setTab("today"); if (!wide) setStop(2); },
  });
  const ask = (q: string) => { setSide(true); setTab("ask"); setView("home"); setMarked([]); if (own.current) setLayers(own.current); if (!wide) setStop(1); void agent.ask(q); };
  const step = agent.turns.at(-1)?.steps.findLast((s) => s.state === "run")?.label;
  const status = <AgentStatus busy={agent.busy} step={step} pulse={pulse} watches={me?.watches.length ?? 0} lost={lost || offline} />;

  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") setSel(null); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const openInsight = (x: Insight) => { const next = openId === x.id ? null : x.id; setOpenId(next); if (next) select(x.category === "weather" ? null : { type: "event", id: x.event_id }, x.at ?? undefined); };
  const linked = useRef(false);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("insight");
    if (linked.current || !id || !me || !engine) return;
    linked.current = true;
    const x = me.insights.find((i) => i.id === id);
    if (x) setTimeout(() => { setTab("today"); setOpenId(x.id); if (x.category !== "weather") onPick.current({ type: "event", id: x.event_id }, x.at ?? undefined); }, 0);
  }, [me, engine]);

  // ── Views ───────────────────────────────────────────────────────────
  const editing = view === "commute" || (view === "home" && !me?.watches.length);
  const onSelect = select, onRefresh = () => void refresh();
  const today = me === undefined ? <p className="text-sm text-soft">{offline ? "Can’t reach the server. Trying again." : "Checking the city…"}</p>
    : editing ? <>
        <h2 className="text-[25px] leading-[1.15] font-extrabold tracking-tight text-balance">{commute ? "Change your commute" : "Plan your commute"}</h2>
        {!commute && <p className="mt-2 text-sm text-soft">Find routes and monitor TTC alerts and road closures along the way.</p>}
        <div className="mt-4"><Setup goDate={goDate} commute={commute} stepFree={!!me?.settings.stepFree} onPreview={(i, ends) => setPreview({ trip: i, ends })} onSaved={() => { setPreview(null); setView("home"); void refresh(); }} onCancel={commute || me?.watches.length ? () => { setPreview(null); setView("home"); } : undefined} /></div>

      </>
    : me && <Today me={me} trip={trip} heading={heading} openId={openId} onOpen={openInsight} recent={recent} onSelect={onSelect} onEdit={() => setView("commute")} onChanged={onRefresh} />;

  const inside = useMemo(() => {
    const h = sel?.type === "hood" ? hoods?.features.find((f) => f.properties.name === sel.name) : undefined;
    return h ? inEffect.filter((f) => coords(f.geometry).some((p) => h.geometry.coordinates.some((r) => inRing(p, r[0])))) : NO_FEATURES;
  }, [sel, hoods, inEffect]);
  const detail = sel && <Inspector rail={rail} onStation={(stop)=>{
    setPlace({label:stop.name,at:stop.at,kind:"station"});
    resetSearch(k=>k+1);
    if(!wide)setStop(1);
    engine?.fly(stop.at,14);
  }} sel={sel} route={route && route.id === selRoute ? route.info ?? null : null} routeError={route && route.id === selRoute ? route.error : undefined} vehicle={vehicle} inside={inside} me={me ?? null} onSelect={onSelect} onRefresh={onRefresh} onLayers={pickLayers} />;
  // On a phone there is one sheet, and the agent's answer matters more than the details of what it pointed at.
  const detailed = sel && !(byAgent && tab === "ask");
  const close = <button aria-label="Close details" className="rounded-lg p-2 text-soft hover:text-ink" onClick={() => { setSel(null); if (!marked.length) restore(); }}><Glyph i="close" size={16} /></button>;

  const dow = data ? new Date(`${data.day}T12:00:00Z`).getUTCDay() : -1;
  const timeline = data && <Timeline features={features} now={nowMin} at={at} onAt={setAt} playing={playing} onPlay={setPlaying} trips={commute?.days.includes(dow) ? [commute.departAt, commute.returnAt] : []} recordedFrom={data.since ? (data.since - data.midnight) / 60_000 : 0} />;

  const notes = (
    <div className="flex flex-col items-center gap-2">
      {!wide && at !== null && tab !== "day" && <button className="glass pointer-events-auto rounded-xl px-4 py-2 text-sm" onClick={()=>{setPlaying(false);setAt(null)}}>{clock12(at)} · <strong className="text-you">Back to live</strong></button>}
      {(mapError || offline) && <p role="alert" className="glass pointer-events-auto rounded-full px-4 py-2 text-sm">{mapError ?? "Can’t reach the server. What you see may be out of date."}</p>}
      {!!marked.length && <button className="glass pointer-events-auto flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold" onClick={unmark}>{marked.length} highlighted by the agent<Glyph i="close" size={14} /></button>}
      {preview && !(editing && tab==="today") && <button className="glass pointer-events-auto flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold" onClick={() => setPreview(null)}>Showing {preview.trip?.label ?? "a trip"}<Glyph i="close" size={14} /></button>}
      <div aria-live="polite" className="flex w-full flex-col items-center gap-2"><AnimatePresence initial={false}>{toasts.map((c) => (
        <motion.button key={c.n} layout initial={{ opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.25 }} className="glass pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-2xl px-4 py-3 text-left text-sm" onClick={() => { setAt(null); setToasts((x) => x.filter((y) => y.n !== c.n)); select({ type: "event", id: c.id }, c.p ?? undefined); }}>
          <Icon c={c.c} /><span className="min-w-0"><span className="block font-bold">{c.escalated ? "Got worse" : `New: ${c.k}`}</span><span className="line-clamp-2">{c.t}</span></span>
        </motion.button>))}</AnimatePresence></div>
    </div>
  );
  const activeTab = tab === "day" && wide ? "overview" : tab;
  const go = (next: typeof tab) => {
    if (tab==="today" && editing && (next!=="today" || commute)) setPreview(null);
    setSide(true); setTab(next); setView("home"); setSel(null);
    if (!wide) setStop(next==="today"?2:1);
  };
  const pickPlace = (hit: Hit | null) => {
    setPlace(hit);
    if (!hit) return;
    setSel(null);
    if (!wide) setStop(0);
    if (hit.kind === "neighbourhood" && hoods?.features.some(f=>f.properties.name===hit.label)) {
      select({type:"hood",name:hit.label});
    } else engine?.fly(hit.at, 14);
  };
  const resetMap = () => { setPlace(null); resetSearch(k=>k+1); setSel(null); engine?.overview(); };
  const brand = <h1 className="masthead">
    {/* The homepage is a standalone HTML document served by a route handler. */}
    {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
    <a href="/" title="Back to the homepage">CityPulse</a>
  </h1>;
  const tools = me && <button className="settings-button" aria-label="Settings" aria-pressed={view==="settings"} onClick={()=>{setSide(true); setView(view==="settings"?"home":"settings"); setSel(null); if (!wide) setStop(2);}}><Glyph i="gear"/></button>;
  const nav = <nav className="dashboard-nav" aria-label="CityPulse views">
    {([["overview","Overview"],["today","Commute"],["ask","Ask"],["day","Timeline"]] as const)
      .filter(([key]) => !wide || key !== "day")
      .map(([key,label])=><button key={key} aria-pressed={activeTab===key && view!=="settings" && (!wide||side)} onClick={()=>go(key)}>{label}</button>)}
  </nav>;
  const overview = <>
    <Layers active={inEffect} layers={layers} onLayers={pickLayers} at={at} ready={!!data}/>
    <RailLines lines={rails} selected={selRoute} onSelect={id=>{
      if (selRoute===id) {resetMap();return;}
      setAt(null);setPlaying(false);select({type:"route",id});
    }}/>
    <Updates recent={recent} now={now} ready={!!pulse} onSelect={(s,p)=>{setAt(null);setPlaying(false);select(s,p);}}/>
  </>;
  const content = view==="settings" && me ? <Settings me={me} onChanged={onRefresh} onClose={()=>setView("home")}/> :
    activeTab==="overview" ? overview :
    activeTab==="today" ? today :
    activeTab==="ask" ? <section className="ask-view">
      <h2>Ask CityPulse</h2>
      <AgentInput busy={agent.busy} ask={ask} onFocus={()=>{if(!wide)setStop(2);}}/>
      <AgentLog {...agent} ask={ask}/>
    </section> : timeline;
  const health = <Link href="/status" className="health" title="View data sources and system status">{status}<Glyph i="chevron" size={14}/></Link>;
  const dashboards = side || !wide;
  const page = activeTab + view;
  return <MotionConfig reducedMotion={still ? "always":"user"}>
    <div className="city-shell" data-side={dashboards}>
      <MapCode/>
      {wide!==false && <header className="topbar">{brand}{nav}{tools}</header>}
      {wide!==false && dashboards && <aside className="dashboard" aria-label="City dashboard">
        <div key={page} className="dashboard-body scroll">{wide===null ? <p className="text-sm text-soft">Checking city feeds…</p> : content}</div>
        {health}
      </aside>}
      <main aria-label="Live map of Toronto" className="city-map">
        <div ref={box} className="h-full w-full"/>
        <div ref={bounds} className="map-overlay">
          <div className="map-toolbar">
            {wide && <button aria-label={side?"Hide dashboard":"Show dashboard"} className="glass show-dashboard" onClick={()=>setSide(!side)}><Glyph i="panel"/></button>}
            <PlaceInput key={searchKey} mapSearch onSearchFocus={()=>{if(!wide)setStop(0)}} label="Search Toronto" placeholder={wide?"Search places and stations":"Search Toronto"} value={place} onPick={pickPlace}/>
            <div className="map-options glass">
              <button aria-label="Vehicles" aria-pressed={vehiclesOn} disabled={!live} title={live?"Show TTC buses and streetcars":"Vehicles are only available live"} onClick={()=>setVehiclesOn(!vehiclesOn)}>
                <Glyph i="bus" size={18}/><span>Vehicles</span>
                {vehiclesOn && live && <small>{vehiclesFailed?"Offline":vehicleCount?.toLocaleString("en-CA")}</small>}
              </button>
              <button aria-label="Neighbourhoods" aria-pressed={hoodsOn} onClick={()=>setHoodsOn(!hoodsOn)}><Glyph i="area" size={18}/><span>Areas</span></button>
            </div>
          </div>
          <div className="camera glass">
            <button aria-label="Reset map" title="Reset map" onClick={resetMap}><Glyph i="target" size={20}/></button>
            <button aria-label="Zoom in" onClick={()=>engine?.zoom(1)}><Glyph i="plus" size={21}/></button>
            <button aria-label="Zoom out" onClick={()=>engine?.zoom(-1)}><Glyph i="minus" size={21}/></button>
            <button aria-label="Tilt the map" title="Tilt the map" onClick={()=>engine?.tilt()}><Glyph i="tilt" size={20}/></button>
          </div>
          <div className="map-notes">{notes}</div>
          {wide && sel && <Panel title={<span className="text-base font-bold">Details</span>} label="Details" bounds={bounds} open={expanded} onOpen={setExpanded} actions={close} className="map-detail" page={JSON.stringify(sel)}><div className="rise">{detail}</div></Panel>}
          {wide && <section aria-label="Timeline" className="glass time-dock">{timeline ?? <p className="py-6 text-sm text-soft">Loading today…</p>}</section>}
        </div>
      </main>
      {wide===false && <div className="pointer-events-none absolute inset-0 z-20">
        <Sheet label="CityPulse" page={detailed?JSON.stringify(sel):page} stop={stop} onStop={setStop} header={detailed
          ? <div className="flex items-center justify-between pb-1"><span className="text-sm font-bold">Details</span>{close}</div>
          : <><div className="phone-heading">{brand}{tools}</div>{nav}</>}>
          {detailed?detail:<div className="phone-body">{content}{health}</div>}
        </Sheet>
      </div>}
    </div>
  </MotionConfig>;
}
