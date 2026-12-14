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
  // הסומבררו: שוליים רחבים מקופלים בקצה, כתר גבוה ומעוגל, קליעה וסרט צבעוני
  sombrero: (
    <>
      <path d="M1.5 31.5c1.5 3.4 9.4 6.2 22.5 6.2s21-2.8 22.5-6.2c-2.2 1-6 1.6-9 1.4H10.5c-3 .2-6.8-.4-9-1.4z" fill="#b98a3a" />
      <ellipse cx="24" cy="33" rx="20.5" ry="4.2" fill="#e2b35e" />
      <path d="M14 32.6C14 20 16.4 9 24 9s10 11 10 23.6z" fill="#e8c06a" stroke="#b98a3a" strokeWidth="1.2" />
      <path d="M15.6 19.5h16.8M14.8 25h18.4M8 34.6c5 1.4 27 1.4 32 0" stroke="#c4964a" strokeWidth="1" fill="none" strokeLinecap="round" />
      <path d="M14.2 27.6h19.6v4.6H14.2z" fill="#e4002b" />
      <path d="M14.2 27.6h19.6v1.1H14.2zM14.2 31.1h19.6v1.1H14.2z" fill="#1f9e55" />
      <path d="m15.5 31 2-2.4 2 2.4 2-2.4 2 2.4 2-2.4 2 2.4 2-2.4 2 2.4 2-2.4" stroke="#fff" strokeWidth="0.9" fill="none" strokeLinejoin="round" />
      <path d="M1.5 31.5c2.2 1 6 1.6 9 1.4" stroke="#e4002b" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <path d="M46.5 31.5c-2.2 1-6 1.6-9 1.4" stroke="#e4002b" strokeWidth="1.6" fill="none" strokeLinecap="round" />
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
  // הפפאחה: גליל פרוותי שמתרחב מעט למעלה, קו מתאר מסולסל וציציות בהירות
  papakha: (
    <>
      <path
        d="M9 38c-1-5-.6-11 0-16-.6-3.6.4-7.6 4-8.6 2.3-2 5.6-2.4 8.4-1.6 2.2-1.3 5.2-1.4 7.3 0 3-.9 6.4-.2 8.4 1.8 3.4 1.2 4 4.9 3.5 8.4.6 5 1 11 0 16-2 1.6-4 .9-5.6 1.6-2.3-1.1-4.4-.2-6.6.4-2.4-1-4.6-.7-7 0-2.3-.8-4.3-1.2-6.4-.4-2.2-.7-4-.2-6-1.6z"
        fill="#8b6a45"
      />
      <path
        d="M12 17c2-.6 4-.2 5.6.8M22 14.6c2-.8 4.4-.6 6 .6M31 15.6c2-.4 4 .4 5 1.6M13 24c1.4 1 1.6 2.6 1 4M20 22c1.6.8 2 2.6 1.2 4.2M28 22.4c1.4 1 1.6 2.8.8 4.2M35 23.6c1 1.2.8 3-.2 4.2M11.6 32c1.4.6 2 2 1.6 3.4M18 31c1.6.8 2 2.4 1.2 3.8M25.4 30.6c1.4 1 1.6 2.6.8 4M32 31.6c1.4.8 1.8 2.4 1 3.6"
        stroke="#c9a165"
        strokeWidth="1.8"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M16.4 19.4c1.2 1.2 1.2 2.8.4 4M25 18c1 1.2 1 2.8.2 4M32.6 19.6c1 1 1.2 2.6.4 3.8M15 27.6c1.2 1 1.4 2.6.6 3.8M23.4 27c1.2 1 1.4 2.6.6 3.8M31 27.6c1.2 1 1.2 2.6.4 3.8"
        stroke="#5a4029"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
      />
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
