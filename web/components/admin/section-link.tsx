"use client";

import Link from "next/link";
import { useEffect, type MouseEvent } from "react";
import { usePathname } from "next/navigation";
import { cardSurface } from "@/components/ui/card";

const FLASH_MS = 1600;

/** גלילה חלקה אל עוגן, עם הבהוב קצר. מכבד העדפת פחות תנועה. */
export function revealSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return false;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  el.classList.remove("section-flash");
  void el.offsetWidth;
  el.classList.add("section-flash");
  window.setTimeout(() => el.classList.remove("section-flash"), FLASH_MS);
  return true;
}

function revealWhenReady(id: string) {
  let tries = 0;
  const tick = () => {
    if (revealSection(id) || tries++ > 12) return;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** אחרי ניווט עם #עוגן — גוללים אל הסעיף גם אם Next לא עשה את זה לבד. */
export function HashScroll() {
  const pathname = usePathname();

  useEffect(() => {
    function go() {
      const id = decodeURIComponent(window.location.hash.replace(/^#/, ""));
      if (!id) return;
      revealWhenReady(id);
    }
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, [pathname]);

  return null;
}

/**
 * אריח סטטיסטיקה לחיץ. באותו עמוד — גלילה חלקה. בעמוד אחר — קישור
 * עם עוגן, והעמוד היעד גולל אליו בטעינה.
 */
export function StatLink({
  href,
  value,
  label,
  hint,
  highlight = false,
}: {
  href: string;
  value: number;
  label: string;
  /** לאן מגיעים — נכנס לתווית הנגישות */
  hint: string;
  highlight?: boolean;
}) {
  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    const url = new URL(href, window.location.href);
    if (url.pathname !== window.location.pathname || !url.hash) return;
    event.preventDefault();
    const next = `${url.pathname}${url.search}${url.hash}`;
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== next) {
      window.history.pushState(null, "", next);
    }
    revealSection(url.hash.slice(1));
  }

  return (
    <Link
      href={href}
      onClick={onClick}
      aria-label={`${label}: ${value}. ${hint}`}
      className={`${cardSurface} block cursor-pointer p-3 text-center transition hover:border-brand focus-visible:border-brand focus-visible:ring-4 focus-visible:ring-brand-soft focus-visible:outline-none active:brightness-95 ${
        highlight ? "border-2 border-gold" : ""
      }`}
    >
      <p
        className={`font-display text-[30px] ${highlight ? "text-gold" : "text-brand"}`}
      >
        {value}
      </p>
      <p className="text-small text-muted">{label}</p>
    </Link>
  );
}
