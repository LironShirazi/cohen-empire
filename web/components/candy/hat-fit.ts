import * as THREE from "three";

/**
 * מה כובע מכסה — כדי לקפל מתחתיו את השיער של הדגם (`tuckUnderHat`).
 *
 * יחידות הכובעים (hats.tsx): רדיוס ראש = 1, ראשית בקודקוד. `position` ו-`rotation`
 * הם של הקבוצה העליונה של הכובע — **אותם ערכים בדיוק** שב-JSX, וה-`wall` נמדד
 * במרחב שלה.
 */
export type HatWall = {
  position: [number, number, number];
  rotation: [number, number, number];
  /** ברירת מחדל 1,1,1. כובע סגלגל (`scale` ב-z) — הדופן נמדדת לפני הכיווץ */
  scale?: [number, number, number];
  /**
   * הדופן הפנימית (רדיוס, גובה), מהשפה התחתונה ועד הגג, בגובה עולה. מעל
   * הנקודה האחרונה הכל נחשב מכוסה (גג סגור).
   */
  wall: [number, number][];
};

/** כמה פנימה מהדופן השיער נשאר (ביחידות רדיוס ראש) — שלא יהבהב דרך הדופן */
const MARGIN = 0.05;
/**
 * רצועת המעבר מתחת לשפה: שם השיער נאסף בהדרגה אל השפה, כמו שכובע לוחץ
 * שיער. בלעדיה הייתה מדרגה — שיער מלא מתחת לשפה ומקופל מעליה.
 */
const TAPER = 0.3;

/** רדיוס הדופן בגובה `y` (בין שתי הנקודות הקרובות) */
function wallAt(wall: [number, number][], y: number) {
  if (y <= wall[0][1]) return wall[0][0];
  for (let i = 1; i < wall.length; i++) {
    const [r1, y1] = wall[i];
    if (y <= y1) {
      const [r0, y0] = wall[i - 1];
      return y1 === y0 ? Math.min(r0, r1) : r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
    }
  }
  return wall[wall.length - 1][0];
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** הגובה מעל השפה שבו השיער כבר `MARGIN` פנימה מהדופן — עד שם הוא נוגע בה */
const RIM = 0.08;

/**
 * הכובעים הם מצולעים (24 פאות), והפאה עוברת **בתוך** המעגל של הקודקודים
 * שלה (cos(π/24) ≈ 0.991). שיער שנוגע ברדיוס הנומינלי מבצבץ בין הקודקודים
 * לאורך השפה, ולכן אפילו בשפה הוא נשאר `FACET` פנימה.
 */
const FACET = 0.985;
const RIM_GAP = 0.015;

/** הרדיוס המותר בגובה `y` מעל השפה: צמוד לדופן בשפה, ו-MARGIN פנימה מעליה */
function inside(wall: [number, number][], y: number, bottom: number) {
  const r = wallAt(wall, y) * FACET - RIM_GAP;
  return Math.max(0, r - MARGIN * smooth(Math.min(1, (y - bottom) / RIM)));
}

/**
 * המיקומים של הרשת (במרחב הגיאומטריה, לפני skinning) אחרי קיפול השיער אל
 * תוך הכובע: כל ורטקס שמעל השפה ומחוץ לדופן מוזז אופקית פנימה עד
 * `דופן − MARGIN`; מעל הגג — גם למטה. מתחת לשפה, ברצועת `TAPER`, חלק
 * מההזזה. שאר הרשת (פנים, אוזניים, גוף) לא זזה.
 *
 * הכיפה המצוירת מתחת לשפה לא זזה כאן — היא נצבעת כשיער (`hairOnlyMap`
 * ב-gltf-grandpa.tsx). הרמה של הורטקסים שלה קיפלה את הרשת לכיס כהה.
 *
 * `toHat`: ממרחב הגיאומטריה למרחב הכובע (קודקוד, רדיוס ראש). בתוך הכובע זה
 * לא נראה ממילא — מה שמשתנה על המסך הוא רק השיער שבלט דרך הדופן.
 */
export function tuckUnderHat(
  rest: Float32Array,
  toHat: THREE.Matrix4,
  hat: HatWall
): Float32Array {
  const group = new THREE.Matrix4().compose(
    new THREE.Vector3(...hat.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...hat.rotation)),
    new THREE.Vector3(...(hat.scale ?? [1, 1, 1]))
  );
  const toWall = group.clone().invert().multiply(toHat);
  const back = toWall.clone().invert();
  const bottom = hat.wall[0][1];
  const top = hat.wall[hat.wall.length - 1][1];
  const out = rest.slice();
  const q = new THREE.Vector3();
  for (let i = 0; i < out.length; i += 3) {
    q.set(rest[i], rest[i + 1], rest[i + 2]).applyMatrix4(toWall);
    if (q.y < bottom - TAPER) continue;
    const r = Math.hypot(q.x, q.z);
    let y = q.y;
    let allowed: number;
    let share = 1;
    if (y < bottom) {
      // ⚠️ השיער פוגש את השפה (כמעט) בדיוק, לא MARGIN פנימה: אחרת נפתח
      // רווח ורואים מהצד אל תוך הכובע
      allowed = inside(hat.wall, bottom, bottom);
      share = smooth((y - (bottom - TAPER)) / TAPER);
    } else {
      if (y > top - MARGIN) y = top - MARGIN;
      allowed = inside(hat.wall, y, bottom);
    }
    if (r <= allowed && y === q.y) continue;
    const nr = r > allowed ? r + (allowed - r) * share : r;
    const k = r > 1e-6 ? nr / r : 1;
    q.set(q.x * k, y, q.z * k).applyMatrix4(back);
    out[i] = q.x;
    out[i + 1] = q.y;
    out[i + 2] = q.z;
  }
  return out;
}
