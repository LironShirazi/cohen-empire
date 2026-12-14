import type { HatId } from "@/lib/candy-config";

/**
 * איור קטן של כל כובע לבורר (DOM, לא three). מלא בצבעי הכובע בתלת-ממד
 * (hats.tsx) — כדי שיהיה ברור מה מקבלים. לא אייקון ממשק ולא אימוג׳י.
 */
export function HatIcon({ id, size = 40 }: { id: HatId; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ display: "block" }}>
      {art[id]}
    </svg>
  );
}

const art: Record<HatId, React.ReactNode> = {
  kippah: (
    <>
      <path d="M8 32c0-9 7-15 16-15s16 6 16 15z" fill="#1b2a4a" />
      <path d="M8 32h32" stroke="#5a7bc0" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M17 24c2-2 4.5-3 7-3" stroke="#3b5390" strokeWidth="2" fill="none" strokeLinecap="round" />
    </>
  ),
  party: (
    <>
      <path d="M24 5 36 40H12z" fill="#ff4f9a" />
      <path d="M15.6 30h16.8l1.4 4H14.2zM19.3 19h9.4l1.3 3.8H18z" fill="#ffd400" />
      <circle cx="24" cy="6" r="4" fill="#ffd400" />
    </>
  ),
  chef: (
    <>
      <circle cx="15" cy="18" r="8" fill="#fff" stroke="#d9d2c4" strokeWidth="1.2" />
      <circle cx="33" cy="18" r="8" fill="#fff" stroke="#d9d2c4" strokeWidth="1.2" />
      <circle cx="24" cy="14" r="10" fill="#fff" stroke="#d9d2c4" strokeWidth="1.2" />
      <path d="M13 22h22v17H13z" fill="#fff" />
      <path d="M13 34h22v6H13z" fill="#eee6d6" />
      <path d="M13 22h22" stroke="#fff" strokeWidth="3" />
    </>
  ),
  straw: (
    <>
      <ellipse cx="24" cy="33" rx="22" ry="6" fill="#e8c26a" />
      <path d="M14 33c0-10 3-16 10-16s10 6 10 16z" fill="#e8c26a" stroke="#c99e45" strokeWidth="1.2" />
      <path d="M14.3 28h19.4v4.4H14.3z" fill="#e4002b" />
    </>
  ),
  fedora: (
    <>
      <ellipse cx="24" cy="34" rx="20" ry="5" fill="#4b4f5c" />
      <path d="M13 34c0-12 3-19 11-19s11 7 11 19z" fill="#4b4f5c" />
      <path d="M19 18c3 2 7 2 10 0" stroke="#33363f" strokeWidth="2" fill="none" strokeLinecap="round" />
      <path d="M13.3 28h21.4v4.6H13.3z" fill="#1d1d22" />
    </>
  ),
  crown: (
    <>
      <path d="M7 38 5 14l10 10 9-15 9 15 10-10-2 24z" fill="#ffc93c" stroke="#c48a00" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="24" cy="31" r="3.4" fill="#e4002b" />
      <circle cx="14" cy="32" r="2.4" fill="#2e6fde" />
      <circle cx="34" cy="32" r="2.4" fill="#2e6fde" />
    </>
  ),
};
