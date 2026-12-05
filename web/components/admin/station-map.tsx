"use client";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MapLibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { iconMarkup } from "@/components/ui/icon";
import {
  circlePolygon,
  createMap,
  loadMapLibre,
  stationElement,
} from "@/lib/map";

export type MapPoint = { lat: number; lng: number; label?: string };

const RADIUS_SOURCE = "station-radius";

/**
 * בחירת מיקום התחנה על מפה (MapLibre + OpenFreeMap, lib/map.ts).
 *
 * MapLibre נוגעת ב-window, ולכן נטענת דינמית בתוך useEffect — כך הרכיב
 * לא נשבר ברינדור בצד השרת בלי לעטוף אותו ב-dynamic ssr:false.
 */
export function StationMap({
  lat,
  lng,
  radiusM,
  others = [],
  onChange,
}: {
  lat: number;
  lng: number;
  radiusM: number;
  others?: MapPoint[];
  onChange?: (lat: number, lng: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const [failed, setFailed] = useState(false);
  // ה-callback נקרא מתוך event listener של המפה שנרשם פעם אחת,
  // ולכן הוא נשמר ב-ref שמתעדכן בכל רינדור. אותו דבר למיקום
  // ולרדיוס: הסגנון נטען אחרי הבנייה, והעיגול נוסף רק אז
  const onChangeRef = useRef(onChange);
  const current = useRef({ lat, lng, radiusM });
  useEffect(() => {
    onChangeRef.current = onChange;
    current.current = { lat, lng, radiusM };
  });

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const maplibre = await loadMapLibre();
      if (cancelled || !container.current || map.current) return;

      let instance: MapLibreMap;
      try {
        instance = createMap(maplibre, container.current, {
          center: [lng, lat],
          zoom: 15,
        });
      } catch (error) {
        console.error("station map:", error);
        setFailed(true);
        return;
      }
      map.current = instance;

      // הסיכה המלאה באדום המירוץ — היא מה שגוררים, ולכן בולטת
      const pin = document.createElement("div");
      pin.className = "map-pin";
      pin.innerHTML = iconMarkup("pin", 34, { color: "#fff", fill: "#e4002b" });

      marker.current = new maplibre.Marker({
        element: pin,
        anchor: "bottom",
        draggable: Boolean(onChangeRef.current),
      })
        .setLngLat([lng, lat])
        .addTo(instance);

      for (const point of others) {
        new maplibre.Marker({
          element: stationElement(point.label ?? "", true),
          anchor: "bottom",
        })
          .setLngLat([point.lng, point.lat])
          .addTo(instance);
      }

      instance.on("load", () => {
        const { lat: la, lng: ln, radiusM: r } = current.current;
        instance.addSource(RADIUS_SOURCE, {
          type: "geojson",
          data: circlePolygon(ln, la, r),
        });
        instance.addLayer({
          id: "station-radius-fill",
          type: "fill",
          source: RADIUS_SOURCE,
          paint: { "fill-color": "#e4002b", "fill-opacity": 0.12 },
        });
        instance.addLayer({
          id: "station-radius-line",
          type: "line",
          source: RADIUS_SOURCE,
          paint: { "line-color": "#e4002b", "line-width": 2 },
        });
      });

      if (onChangeRef.current) {
        instance.on("click", (event) => {
          onChangeRef.current?.(event.lngLat.lat, event.lngLat.lng);
        });
        marker.current.on("dragend", () => {
          const position = marker.current!.getLngLat();
          onChangeRef.current?.(position.lat, position.lng);
        });
      }
    })();

    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
    // המפה נבנית פעם אחת; מיקום ורדיוס מתעדכנים ב-effect הבא
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    marker.current?.setLngLat([lng, lat]);
    const source = map.current?.getSource(RADIUS_SOURCE) as
      | GeoJSONSource
      | undefined;
    source?.setData(circlePolygon(lng, lat, radiusM));
  }, [lat, lng, radiusM]);

  if (failed) return <MapUnavailable className="h-64" />;

  return (
    <div
      ref={container}
      className="map-frame h-64 w-full overflow-hidden rounded-card border border-line"
    />
  );
}

/** בלי WebGL (דפדפן ישן, האצה כבויה) אין מפה — אומרים את זה במקום ריבוע ריק */
export function MapUnavailable({ className = "" }: { className?: string }) {
  return (
    <div
      className={`flex w-full items-center justify-center rounded-card border border-line bg-bg-2 p-4 text-center text-sm text-muted ${className}`}
    >
      המפה לא נטענה בדפדפן הזה. אפשר לנסות דפדפן אחר או לרענן את העמוד.
    </div>
  );
}
