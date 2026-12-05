"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  GeoJSONSource,
  Map as MapLibreMap,
  Marker,
  Popup,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { PlayerOnMap } from "@/lib/data";
import type { Station } from "@/lib/supabase/types";
import { teamInitial } from "@/components/ui/icon";
import { MapUnavailable } from "@/components/admin/station-map";
import { distanceMeters } from "@/lib/geo";
import {
  TEL_AVIV,
  boundsAround,
  boundsOf,
  circlePolygon,
  createMap,
  loadMapLibre,
  stationElement,
} from "@/lib/map";

type MapLibre = typeof import("maplibre-gl");

/** מעל זה המיקום כבר לא "עכשיו" — מסמנים אותו דהוי במקום לשקר */
const STALE_MS = 10 * 60 * 1000;

/** לחיצה על שחקן מקרבת לריבוע שמכיל רדיוס של קילומטר סביבו */
const FOCUS_RADIUS_M = 1000;

/** מתחת למרחק הזה חברי קבוצה נחשבים "באותה נקודה" בחלון השחקן */
const TOGETHER_M = 40;

/** כמה זמן לוקח לסמן "לנסוע" למיקום החדש בכל רענון */
const GLIDE_MS = 1200;

const STATIONS_SOURCE = "stations-radius";

const keyOf = (row: PlayerOnMap) => `${row.team.id}:${row.player.id ?? "team"}`;

type PlayerMarker = { marker: Marker; element: HTMLElement; frame: number };

/**
 * מפת המנהל החיה (docs/01 §4, docs/04 §4) — איפה כל שחקן נמצא ממש
 * עכשיו, על רקע התחנות של המירוץ.
 *
 * **למנהל בלבד.** ה-RLS ב-0008/0032 לא מחזיר שורות למשתתף, וגם המסך
 * הזה חי רק תחת `/admin`. משתתף שיראה איפה כולם — הורג את המתח
 * שהלידרבורד נבנה במיוחד כדי לשמור (docs/02 §3.3).
 *
 * MapLibre (lib/map.ts) נטענת דינמית בתוך useEffect כי היא נוגעת
 * ב-window. הנתונים מגיעים מרינדור השרת ומתרעננים עם כל הרענון
 * התקופתי של המסך (LivePanel, כל 8 שניות) — והסמנים **מחליקים**
 * למיקום החדש במקום לקפוץ.
 */
export function LiveMap({
  players,
  stations,
}: {
  players: PlayerOnMap[];
  stations: Station[];
}) {
  // הטעינה אסינכרונית, ולכן "המפה מוכנה" (כולל הסגנון) חייב להיות
  // state ולא ref: אחרת האפקטים שמציירים ירוצו פעם אחת על מפה שעוד
  // לא קיימת, ולא ירוצו שוב עד שהנתונים ישתנו
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const maplibre = useRef<MapLibre | null>(null);
  const popup = useRef<Popup | null>(null);
  // השחקן שהחלון שלו פתוח — החלון מתעדכן ונוסע איתו בכל רענון
  const openKey = useRef<string | null>(null);
  const latest = useRef<PlayerOnMap[]>(players);
  // ממרכזים פעם אחת בלבד — אחרת כל רענון היה קופץ למנהל את המפה
  // מתחת לאצבע בזמן שהוא מסתכל על פינה מסוימת
  const fitted = useRef(false);
  // סמן לכל שחקן, לפי מפתח יציב. **לא** מוחקים ומציירים מחדש בכל
  // רענון (8 שניות): זה היה סוגר את חלון השחקן שהמנהל פתח עכשיו
  const markers = useRef(new Map<string, PlayerMarker>());
  // "לפני X דק׳" ברשימה שמתחת למפה — שעון שמתקדם לבד, כי Date.now()
  // בתוך הרינדור אינו טהור
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const registry = markers.current;

    (async () => {
      const lib = await loadMapLibre();
      if (cancelled || !container.current || map.current) return;

      let instance: MapLibreMap;
      try {
        instance = createMap(lib, container.current, {
          center: TEL_AVIV,
          zoom: 12,
        });
      } catch (error) {
        console.error("live map:", error);
        setFailed(true);
        return;
      }

      maplibre.current = lib;
      map.current = instance;
      popup.current = new lib.Popup({
        offset: 26,
        maxWidth: "260px",
        focusAfterOpen: false,
        className: "map-popup",
      });
      popup.current.on("close", () => {
        openKey.current = null;
      });

      instance.on("load", () => {
        instance.addSource(STATIONS_SOURCE, {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        instance.addLayer({
          id: "stations-radius-fill",
          type: "fill",
          source: STATIONS_SOURCE,
          paint: { "fill-color": "#0b1b3f", "fill-opacity": 0.06 },
        });
        instance.addLayer({
          id: "stations-radius-line",
          type: "line",
          source: STATIONS_SOURCE,
          paint: {
            "line-color": "#0b1b3f",
            "line-opacity": 0.35,
            "line-width": 1.5,
            "line-dasharray": [2, 2],
          },
        });
        if (!cancelled) setReady(true);
      });
    })();

    return () => {
      cancelled = true;
      for (const entry of registry.values()) cancelAnimationFrame(entry.frame);
      registry.clear();
      popup.current?.remove();
      popup.current = null;
      map.current?.remove();
      map.current = null;
      maplibre.current = null;
      setReady(false);
    };
  }, []);

  // התחנות קבועות במהלך המירוץ, ולכן נצבעות בנפרד ולא מצוירות מחדש
  // עם כל דגימת מיקום
  useEffect(() => {
    const lib = maplibre.current;
    const instance = map.current;
    if (!ready || !lib || !instance) return;

    (instance.getSource(STATIONS_SOURCE) as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: stations.map((station) =>
        circlePolygon(station.lng, station.lat, station.radius_m)
      ),
    });

    const flags = stations.map((station) =>
      new lib.Marker({ element: stationElement(station.name), anchor: "bottom" })
        .setLngLat([station.lng, station.lat])
        .addTo(instance)
    );

    return () => {
      for (const flag of flags) flag.remove();
    };
  }, [stations, ready]);

  const showPopup = useCallback((key: string) => {
    const instance = map.current;
    const entry = markers.current.get(key);
    const row = latest.current.find((candidate) => keyOf(candidate) === key);
    if (!instance || !popup.current || !entry || !row) return;

    openKey.current = key;
    popup.current
      .setLngLat(entry.marker.getLngLat())
      .setDOMContent(playerPopup(row, latest.current, Date.now()));
    if (!popup.current.isOpen()) popup.current.addTo(instance);
  }, []);

  /** קירוב לשחקן (רדיוס קילומטר) ופתיחת החלון שאומר מי הוא */
  const focus = useCallback(
    (key: string) => {
      const instance = map.current;
      const entry = markers.current.get(key);
      if (!instance || !entry) return;

      const { lng, lat } = entry.marker.getLngLat();
      instance.fitBounds(boundsAround(lng, lat, FOCUS_RADIUS_M), {
        duration: 700,
        padding: 24,
      });
      showPopup(key);
    },
    [showPopup]
  );

  useEffect(() => {
    latest.current = players;
    const lib = maplibre.current;
    const instance = map.current;
    if (!ready || !lib || !instance) return;

    const now = Date.now();
    const seen = new Set<string>();

    for (const row of players) {
      const key = keyOf(row);
      seen.add(key);
      const stale = now - new Date(row.location.updated_at).getTime() > STALE_MS;
      const target: [number, number] = [row.location.lng, row.location.lat];

      let entry = markers.current.get(key);
      if (!entry) {
        const element = document.createElement("div");
        element.className = "map-player";
        element.addEventListener("click", (event) => {
          event.stopPropagation();
          focus(key);
        });
        const marker = new lib.Marker({ element }).setLngLat(target).addTo(instance);
        entry = { marker, element, frame: 0 };
        markers.current.set(key, entry);
      } else {
        glide(entry, target, (position) => {
          if (openKey.current === key) popup.current?.setLngLat(position);
        });
      }

      entry.element.classList.toggle("is-stale", stale);
      entry.element.title = `${row.player.name} · ${row.team.name}`;
      entry.element.replaceChildren(playerMarker(row));
    }

    for (const [key, entry] of markers.current) {
      if (seen.has(key)) continue;
      cancelAnimationFrame(entry.frame);
      entry.marker.remove();
      markers.current.delete(key);
      if (openKey.current === key) popup.current?.remove();
    }

    // החלון הפתוח מקבל את הנתונים החדשים ("עודכן", "באותה נקודה")
    const open = openKey.current;
    const openRow = open ? players.find((row) => keyOf(row) === open) : null;
    if (openRow) {
      popup.current?.setDOMContent(playerPopup(openRow, players, now));
    }

    // ממקדים על שחקנים ותחנות יחד, כדי ששחקן אחד שתעה רחוק לא
    // יוציא את כל השאר מהמסך
    if (fitted.current) return;
    const points: [number, number][] = [
      ...players.map(
        (row) => [row.location.lng, row.location.lat] as [number, number]
      ),
      ...stations.map(
        (station) => [station.lng, station.lat] as [number, number]
      ),
    ];
    if (points.length > 0) {
      fitted.current = true;
      instance.fitBounds(boundsOf(points), {
        padding: 48,
        maxZoom: 16,
        duration: 0,
      });
    }
  }, [players, stations, ready, focus]);

  const groups = groupByTeam(players);

  return (
    <div className="flex flex-col gap-2">
      {failed ? (
        <MapUnavailable className="h-80" />
      ) : (
        <div
          ref={container}
          className="map-frame h-80 w-full overflow-hidden rounded-card border border-line md:h-[28rem]"
        />
      )}
      {groups.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {groups.map(({ team, rows }) => (
            <li key={team.id} className="flex flex-wrap items-center gap-1.5">
              <span className="me-1 inline-flex items-center gap-1.5 text-sm font-extrabold">
                <span
                  aria-hidden
                  className="inline-block h-3 w-3 rounded-full"
                  style={{ background: team.color }}
                />
                {team.name}
              </span>
              {rows.map((row) => {
                const age = now - new Date(row.location.updated_at).getTime();
                return (
                  <button
                    key={keyOf(row)}
                    type="button"
                    onClick={() => focus(keyOf(row))}
                    className="inline-flex items-center gap-1 rounded-full border-2 bg-white px-3 py-1 text-sm font-bold"
                    style={{
                      borderColor: team.color,
                      opacity: age > STALE_MS ? 0.55 : 1,
                    }}
                  >
                    {row.player.name}
                    <span className="text-xs font-normal text-muted" suppressHydrationWarning>
                      {describeAge(age)}
                    </span>
                  </button>
                );
              })}
            </li>
          ))}
        </ul>
      ) : null}
      {players.length === 0 ? (
        <p className="text-sm text-muted">
          עוד לא התקבל מיקום מאף שחקן. המיקום מדווח ממסך &quot;מהלך
          המשחק&quot; של המשתתפים, אחרי שהם מאשרים גישה למיקום בטלפון.
        </p>
      ) : null}
    </div>
  );
}

/**
 * העיגול של שחקן: צבע הקבוצה, האות הראשונה של **השחקן** במרכז ותג
 * קטן עם האות של הקבוצה — כך שני הורים מאותה קבוצה נראים שונים.
 * העיצוב (צל, טבעת פועמת, דהייה של מיקום ישן) ב-`.map-player`
 * ב-globals.css.
 *
 * נבנה כאלמנט DOM ולא כמחרוזת HTML בכוונה: שם השחקן, שם החיה והצבע
 * הם שדות טקסט חופשי, ו-`innerHTML` היה מריץ אותם כ-HTML אצל המנהל.
 * כאן `style` מסנן ערך לא תקין מעצמו ו-`textContent` לא מפרש markup.
 */
function playerMarker(row: PlayerOnMap): HTMLElement {
  const dot = document.createElement("span");
  dot.className = "map-player-dot";
  dot.style.background = row.team.color;
  dot.style.setProperty("--team", row.team.color);
  dot.textContent = firstLetter(row.player.name);

  const badge = document.createElement("span");
  badge.className = "map-player-badge";
  badge.style.color = row.team.color;
  badge.style.borderColor = row.team.color;
  badge.textContent = teamInitial(row.team);
  dot.append(badge);
  return dot;
}

/**
 * מחליק סמן למיקום החדש במקום לקפוץ אליו — כמו רכב באפליקציית
 * משלוחים. קפיצה גדולה (מעל 2 ק"מ, למשל טלפון שהתעורר) או לשונית
 * ברקע מזיזות מיד: אין טעם "לנסוע" לאורך חצי עיר.
 */
function glide(
  entry: PlayerMarker,
  to: [number, number],
  onStep: (position: [number, number]) => void
) {
  cancelAnimationFrame(entry.frame);
  const from = entry.marker.getLngLat();
  const far = distanceMeters(from.lat, from.lng, to[1], to[0]) > 2000;
  if (far || document.hidden) {
    entry.marker.setLngLat(to);
    onStep(to);
    return;
  }

  const start = performance.now();
  const step = (time: number) => {
    const t = Math.min(1, (time - start) / GLIDE_MS);
    const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    const position: [number, number] = [
      from.lng + (to[0] - from.lng) * eased,
      from.lat + (to[1] - from.lat) * eased,
    ];
    entry.marker.setLngLat(position);
    onStep(position);
    if (t < 1) entry.frame = requestAnimationFrame(step);
  };
  entry.frame = requestAnimationFrame(step);
}

/** החלון שנפתח בלחיצה: מי זה, מאיזו קבוצה, ומי מהקבוצה איתו/ה */
function playerPopup(
  row: PlayerOnMap,
  all: PlayerOnMap[],
  now: number
): HTMLElement {
  const root = document.createElement("div");
  root.dir = "rtl";
  root.style.cssText = "font-family:var(--font-sans);min-width:150px;text-align:right";

  const team = document.createElement("div");
  team.style.cssText = "display:flex;align-items:center;gap:6px;font-size:13px;font-weight:700";
  const dot = document.createElement("span");
  dot.style.cssText = "display:inline-block;width:10px;height:10px;border-radius:50%";
  dot.style.background = row.team.color;
  team.append(dot, document.createTextNode(row.team.name));

  const name = document.createElement("div");
  name.style.cssText = "font-size:17px;font-weight:800;margin-top:2px";
  name.textContent = row.player.name;

  const age = now - new Date(row.location.updated_at).getTime();
  const meta = document.createElement("div");
  meta.style.cssText = "font-size:12px;color:#7a6a55;margin-top:2px";
  meta.textContent =
    `עודכן ${describeAge(age)}` +
    (row.location.accuracy_m != null
      ? ` · דיוק ±${Math.round(row.location.accuracy_m)} מ׳`
      : "");

  root.append(team, name, meta);

  const together = all.filter(
    (other) =>
      other !== row &&
      other.team.id === row.team.id &&
      distanceMeters(
        row.location.lat,
        row.location.lng,
        other.location.lat,
        other.location.lng
      ) <= TOGETHER_M
  );
  if (together.length > 0) {
    const with_ = document.createElement("div");
    with_.style.cssText = "font-size:12px;margin-top:6px";
    with_.textContent = `באותה נקודה: ${together
      .map((other) => other.player.name)
      .join(", ")}`;
    root.append(with_);
  }

  return root;
}

function firstLetter(name: string): string {
  return name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?";
}

function groupByTeam(players: PlayerOnMap[]) {
  const groups = new Map<
    string,
    { team: PlayerOnMap["team"]; rows: PlayerOnMap[] }
  >();
  for (const row of players) {
    const group = groups.get(row.team.id) ?? { team: row.team, rows: [] };
    group.rows.push(row);
    groups.set(row.team.id, group);
  }
  return [...groups.values()]
    .sort((a, b) => a.team.name.localeCompare(b.team.name, "he"))
    .map((group) => ({
      ...group,
      rows: group.rows.sort((a, b) =>
        a.player.name.localeCompare(b.player.name, "he")
      ),
    }));
}

function describeAge(ms: number): string {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "עכשיו";
  if (minutes < 60) return `לפני ${minutes} דק׳`;
  return `לפני ${Math.round(minutes / 60)} שע׳`;
}
