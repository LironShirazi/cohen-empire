"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, LayerGroup, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { PlayerOnMap } from "@/lib/data";
import type { Station } from "@/lib/supabase/types";
import { iconMarkup, teamInitial } from "@/components/ui/icon";
import { distanceMeters } from "@/lib/geo";

// ה-default של leaflet הוא ה-namespace עצמו (ראו StationMap); בטיפוסים
// אין default סינתטי, ולכן מציינים את ה-namespace ישירות
type Leaflet = typeof import("leaflet");

/** מעל זה המיקום כבר לא "עכשיו" — מסמנים אותו דהוי במקום לשקר */
const STALE_MS = 10 * 60 * 1000;

/** לחיצה על שחקן מקרבת לריבוע שמכיל רדיוס של קילומטר סביבו */
const FOCUS_RADIUS_M = 1000;

/** מתחת למרחק הזה חברי קבוצה נחשבים "באותה נקודה" בחלון השחקן */
const TOGETHER_M = 40;

const keyOf = (row: PlayerOnMap) => `${row.team.id}:${row.player.id ?? "team"}`;

/**
 * מפת המנהל החיה (docs/01 §4, docs/04 §4) — איפה כל קבוצה נמצאת
 * ממש עכשיו, על רקע התחנות של המירוץ.
 *
 * **למנהל בלבד.** ה-RLS ב-0008 לא מחזיר שורות למשתתף, וגם המסך הזה
 * חי רק תחת `/admin`. משתתף שיראה איפה כולם — הורג את המתח שהלידרבורד
 * נבנה במיוחד כדי לשמור (docs/02 §3.3).
 *
 * כמו ב-StationMap, Leaflet נטענת דינמית בתוך useEffect כי היא נוגעת
 * ב-window. הנתונים מגיעים מרינדור השרת ומתרעננים עם כל הרענון
 * התקופתי של המסך (LivePanel, כל 8 שניות).
 */
export function LiveMap({
  players,
  stations,
}: {
  players: PlayerOnMap[];
  stations: Station[];
}) {
  // הטעינה של Leaflet היא אסינכרונית, ולכן "המפה מוכנה" חייב להיות
  // state ולא ref: אחרת האפקטים שמציירים ירוצו פעם אחת על מפה שעוד
  // לא קיימת, ולא ירוצו שוב עד שהנתונים ישתנו
  const [ready, setReady] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const teamLayer = useRef<LayerGroup | null>(null);
  const leaflet = useRef<Leaflet | null>(null);
  // ממרכזים פעם אחת בלבד — אחרת כל רענון היה קופץ למנהל את המפה
  // מתחת לאצבע בזמן שהוא מסתכל על פינה מסוימת
  const fitted = useRef(false);
  // סמן לכל שחקן, לפי מפתח יציב. **לא** מוחקים ומציירים מחדש בכל
  // רענון (8 שניות): זה היה סוגר את חלון השחקן שהמנהל פתח עכשיו
  const markers = useRef(new Map<string, Marker>());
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
      const L = (await import("leaflet")).default;
      if (cancelled || !container.current || map.current) return;

      const instance = L.map(container.current).setView([32.0853, 34.7818], 12);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© OpenStreetMap",
        maxZoom: 19,
      }).addTo(instance);

      leaflet.current = L;
      teamLayer.current = L.layerGroup().addTo(instance);
      map.current = instance;
      setReady(true);
    })();

    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      teamLayer.current = null;
      leaflet.current = null;
      registry.clear();
      setReady(false);
    };
  }, []);

  // התחנות קבועות במהלך המירוץ, ולכן נצבעות בשכבה נפרדת שלא מצוירת
  // מחדש עם כל דגימת מיקום
  useEffect(() => {
    const L = leaflet.current;
    const instance = map.current;
    if (!L || !instance) return;

    const layer = L.layerGroup().addTo(instance);
    for (const station of stations) {
      L.marker([station.lat, station.lng], {
        icon: L.divIcon({
          html: `<span style="display:block;opacity:.6">${iconMarkup("flag", 20, { color: "#1a1206" })}</span>`,
          className: "",
          iconSize: [20, 20],
          iconAnchor: [10, 18],
        }),
      })
        .addTo(layer)
        .bindTooltip(station.name);

      L.circle([station.lat, station.lng], {
        radius: station.radius_m,
        color: "#7a6a55",
        weight: 1,
        fillOpacity: 0.06,
      }).addTo(layer);
    }

    return () => {
      layer.remove();
    };
  }, [stations, ready]);

  /** קירוב לשחקן (רדיוס קילומטר) ופתיחת החלון שאומר מי הוא */
  const focus = useCallback((key: string) => {
    const L = leaflet.current;
    const instance = map.current;
    const marker = markers.current.get(key);
    if (!L || !instance || !marker) return;

    instance.flyToBounds(marker.getLatLng().toBounds(FOCUS_RADIUS_M * 2), {
      duration: 0.6,
    });
    // אחרי התעופה — אחרת Leaflet מזיז את המפה פעם נוספת כדי שהחלון
    // ייכנס למסגרת, באמצע האנימציה
    instance.once("moveend", () => marker.openPopup());
  }, []);

  useEffect(() => {
    const L = leaflet.current;
    const instance = map.current;
    const layer = teamLayer.current;
    if (!L || !instance || !layer) return;

    const now = Date.now();
    const seen = new Set<string>();

    for (const row of players) {
      const key = keyOf(row);
      seen.add(key);
      const age = now - new Date(row.location.updated_at).getTime();
      const latLng: [number, number] = [row.location.lat, row.location.lng];
      const icon = L.divIcon({
        className: "",
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        popupAnchor: [0, -16],
        html: playerMarker(row, age > STALE_MS),
      });

      let marker = markers.current.get(key);
      if (!marker) {
        marker = L.marker(latLng, { icon })
          .addTo(layer)
          .bindTooltip(`${row.player.name} · ${row.team.name}`)
          .bindPopup("", { closeButton: true, autoPan: true });
        marker.on("click", () => focus(key));
        markers.current.set(key, marker);
      } else {
        marker.setLatLng(latLng);
        marker.setIcon(icon);
        marker.setTooltipContent(`${row.player.name} · ${row.team.name}`);
      }
      marker.setPopupContent(playerPopup(row, players, now));
    }

    for (const [key, marker] of markers.current) {
      if (seen.has(key)) continue;
      marker.remove();
      markers.current.delete(key);
    }

    // ממקדים על שחקנים ותחנות יחד, כדי ששחקן אחד שתעה רחוק לא
    // יוציא את כל השאר מהמסך
    if (fitted.current) return;
    const points: [number, number][] = [
      ...players.map(
        (row) => [row.location.lat, row.location.lng] as [number, number]
      ),
      ...stations.map(
        (station) => [station.lat, station.lng] as [number, number]
      ),
    ];
    if (points.length > 0) {
      fitted.current = true;
      instance.fitBounds(L.latLngBounds(points).pad(0.2));
    }
  }, [players, stations, ready, focus]);

  const groups = groupByTeam(players);

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={container}
        className="h-72 w-full overflow-hidden rounded-card border border-line"
        // Leaflet מציירת מעל הכל אם לא מרסנים את ה-z-index
        style={{ zIndex: 0 }}
      />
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
 *
 * נבנה כאלמנט DOM ולא כמחרוזת HTML בכוונה: `L.divIcon({html})` שמקבל
 * מחרוזת נכנס ל-`innerHTML` של Leaflet, ואז שם השחקן, שם החיה או
 * הצבע — שדות טקסט חופשי — היו רצים כ-HTML אצל המנהל. כאן
 * `style.background` מסנן ערך לא תקין מעצמו ו-`textContent` לא מפרש
 * markup, אז אין מה לברוח ממנו.
 */
function playerMarker(row: PlayerOnMap, stale: boolean): HTMLElement {
  const span = document.createElement("span");
  span.style.cssText =
    "position:relative;display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35);font-size:16px;color:#fff;font-family:var(--font-display);cursor:pointer";
  span.style.background = row.team.color;
  span.style.opacity = stale ? "0.45" : "1";
  span.textContent = firstLetter(row.player.name);

  const badge = document.createElement("span");
  badge.style.cssText =
    "position:absolute;bottom:-6px;inset-inline-start:-6px;display:flex;align-items:center;justify-content:center;width:17px;height:17px;border-radius:50%;background:#fff;font-size:10px;line-height:1;font-family:var(--font-display)";
  badge.style.color = row.team.color;
  badge.style.border = "2px solid";
  badge.style.borderColor = row.team.color;
  badge.textContent = teamInitial(row.team);
  span.append(badge);
  return span;
}

/** החלון שנפתח בלחיצה: מי זה, מאיזו קבוצה, ומי מהקבוצה איתו/ה */
function playerPopup(
  row: PlayerOnMap,
  all: PlayerOnMap[],
  now: number
): HTMLElement {
  const root = document.createElement("div");
  root.dir = "rtl";
  root.style.cssText = "font-family:var(--font-body);min-width:150px;text-align:right";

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
