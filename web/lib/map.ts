import { iconMarkup } from "@/components/ui/icon";
import type {
  LngLatBoundsLike,
  Map as MapLibreMap,
  StyleSpecification,
} from "maplibre-gl";

/**
 * המפה הווקטורית המשותפת למסכי הניהול (MapLibre + OpenFreeMap).
 *
 * החליפה את Leaflet ואריחי ה-PNG של OpenStreetMap: אריחים וקטוריים
 * חדים בכל זום ובכל צפיפות מסך, זום ומעברים חלקים, ושליטה על הצבעים
 * של המפה עצמה — רקע שקט שהסמנים בצבעי הקבוצות בולטים עליו.
 *
 * OpenFreeMap חינמי ובלי מפתח API. הסגנון הוא positron (אפור-בהיר),
 * ו-`softenStyle` מוסיף לו מים כחולים ופארקים ירוקים בגוונים רכים.
 */
export const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

export const TEL_AVIV: [number, number] = [34.7818, 32.0853];

type MapLibre = typeof import("maplibre-gl");

/**
 * MapLibre נוגעת ב-window ו-WebGL, ולכן נטענת רק בדפדפן ובתוך effect
 * (כמו Leaflet קודם) — בלי לעטוף את הרכיב ב-dynamic ssr:false.
 */
export async function loadMapLibre(): Promise<MapLibre> {
  const mod = await import("maplibre-gl");
  const maplibre = (mod as unknown as { default?: MapLibre }).default ?? mod;
  // ⚠️ בלי זה המפה ריקה. MapLibre מחפשת את ה-worker "לידה"
  // (`./maplibre-gl-worker.mjs` יחסית ל-import.meta.url), אבל אחרי
  // הבנייה "לידה" היא תיקיית chunks של Next — 404, אף אריח לא מפוענח,
  // `load` לא נורה ולכן גם הסמנים לא נוספים. `new URL` עם מחרוזת
  // קבועה הוא מה שהבאנדלר מזהה ומעתיק כנכס עם הכתובת האמיתית.
  maplibre.setWorkerUrl(
    new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href
  );
  return maplibre;
}

/**
 * יוצר מפה עם ההגדרות של האפליקציה: צפון תמיד למעלה (בלי סיבוב ובלי
 * הטיה — מנהל באמצע מירוץ לא צריך להתבלבל בכיוונים), כפתורי זום,
 * וייחוס מקופל. זורק אם אין WebGL — הקורא מציג הודעה במקום המפה.
 */
export function createMap(
  maplibre: MapLibre,
  container: HTMLElement,
  options: { center: [number, number]; zoom: number }
): MapLibreMap {
  const map = new maplibre.Map({
    container,
    style: MAP_STYLE_URL,
    center: options.center,
    zoom: options.zoom,
    maxZoom: 19,
    attributionControl: { compact: true },
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    locale: {
      "NavigationControl.ZoomIn": "התקרבות",
      "NavigationControl.ZoomOut": "התרחקות",
      "AttributionControl.ToggleAttribution": "קרדיט למפה",
    },
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(
    new maplibre.NavigationControl({ showCompass: false }),
    "top-left"
  );
  map.on("style.load", () => softenStyle(map));
  // הייחוס ה"מקופל" נפתח מעצמו בטעינה ומכסה את תחתית מפה קטנה בטלפון.
  // מקפלים אותו ל-ⓘ — הקרדיט נשאר נגיש בלחיצה
  map.once("load", () => {
    container
      .querySelector(".maplibregl-ctrl-attrib")
      ?.classList.remove("maplibregl-compact-show");
  });
  return map;
}

/**
 * התאמות על הסגנון אחרי שנטען:
 * - שמות בעברית קודם (`name:he`), ואז השם המקומי. positron מגיע עם
 *   העדפה לאנגלית, ובישראל זה היה כותב "Dizengoff St" במסך עברי.
 *   MapLibre מציירת עברית מימין לשמאל בלי תוסף.
 * - מים ופארקים בצבע רך במקום האפור של positron.
 *
 * עובר לפי `source-layer` ולא לפי שם שכבה, כדי לא להישבר אם
 * OpenFreeMap ישנו שמות שכבות בסגנון.
 */
function softenStyle(map: MapLibreMap) {
  const style = map.getStyle() as StyleSpecification | undefined;
  if (!style) return;

  for (const layer of style.layers) {
    const sourceLayer =
      "source-layer" in layer ? layer["source-layer"] : undefined;

    if (layer.type === "symbol") {
      const field = layer.layout?.["text-field"];
      if (field && JSON.stringify(field).includes("name")) {
        map.setLayoutProperty(layer.id, "text-field", [
          "coalesce",
          ["get", "name:he"],
          ["get", "name"],
        ]);
      }
      continue;
    }

    if (layer.type === "background") {
      map.setPaintProperty(layer.id, "background-color", "#f4f2ee");
    } else if (layer.type === "fill" && sourceLayer === "water") {
      map.setPaintProperty(layer.id, "fill-color", "#cfe3f3");
    } else if (layer.type === "line" && sourceLayer === "waterway") {
      map.setPaintProperty(layer.id, "line-color", "#cfe3f3");
    } else if (layer.type === "fill" && sourceLayer === "park") {
      map.setPaintProperty(layer.id, "fill-color", "#dcefd5");
    } else if (
      layer.type === "fill" &&
      sourceLayer === "landcover" &&
      /wood|grass|forest|park/.test(layer.id)
    ) {
      map.setPaintProperty(layer.id, "fill-color", "#e3f1dc");
    }
  }
}

const EARTH_RADIUS_M = 6371008.8;

/** פוליגון GeoJSON של עיגול ברדיוס במטרים — MapLibre לא מכירה עיגול גאוגרפי */
export function circlePolygon(
  lng: number,
  lat: number,
  radiusM: number,
  steps = 64
): GeoJSON.Feature<GeoJSON.Polygon> {
  const ring: [number, number][] = [];
  const dLat = (radiusM / EARTH_RADIUS_M) * (180 / Math.PI);
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * 2 * Math.PI;
    ring.push([lng + dLng * Math.cos(angle), lat + dLat * Math.sin(angle)]);
  }
  return {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [ring] },
  };
}

/** הריבוע שמכיל רדיוס נתון סביב נקודה — לקירוב לשחקן */
export function boundsAround(
  lng: number,
  lat: number,
  radiusM: number
): LngLatBoundsLike {
  const dLat = (radiusM / EARTH_RADIUS_M) * (180 / Math.PI);
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  return [
    [lng - dLng, lat - dLat],
    [lng + dLng, lat + dLat],
  ];
}

/** ריבוע שמכיל את כל הנקודות ([lng, lat]) */
export function boundsOf(points: [number, number][]): LngLatBoundsLike {
  let [minLng, minLat] = points[0];
  let [maxLng, maxLat] = points[0];
  for (const [lng, lat] of points) {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

/**
 * דגל תחנה עם השם שלה בשבב לבן מתחתיו — במקום tooltip שמופיע רק
 * בריחוף (ואין ריחוף בטלפון). השם נכנס ב-`textContent`: הוא טקסט
 * חופשי שהמנהל הקליד.
 */
export function stationElement(name: string, faded = false): HTMLElement {
  const root = document.createElement("div");
  root.className = "map-station";
  if (faded) root.style.opacity = "0.6";
  root.title = name;
  root.innerHTML = `<span class="map-station-flag">${iconMarkup("flag", 16)}</span>`;
  if (name) {
    const label = document.createElement("span");
    label.className = "map-station-label";
    label.textContent = name;
    root.append(label);
  }
  return root;
}

