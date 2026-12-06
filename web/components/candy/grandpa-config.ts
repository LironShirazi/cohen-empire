/**
 * איפה סבא האמיתי יושב, ואיך קוראים לאנימציות שלו.
 * המדריך המלא: docs/candy-game.md.
 *
 * כדי להחליף את סבא-הפרימיטיבים בדמות אמיתית מספיק לשים את הקובץ
 * ב-`web/public/models/grandpa.glb` — בלי לגעת בקוד. אם הקובץ לא קיים
 * (או נכשל בטעינה) המשחק נשאר עם הדמות המצוירת.
 */
export const GRANDPA_MODEL_URL = "/models/grandpa.glb";
/**
 * רשות: קובץ אנימציות נפרד (Rodin מייצא את השלד והאנימציות בנפרד מהדגם).
 * הקליפים ממנו מצורפים לקליפים של הדגם — שמות העצמות חייבים להתאים,
 * כלומר שני הקבצים מאותו פרויקט.
 */
export const GRANDPA_ANIMATIONS_URL = "/models/grandpa-animations.glb";

/** גובה סבא בעולם (מטרים). הדגם מנורמל לגובה הזה, מה שלא יהיה הקנה שלו */
export const GRANDPA_HEIGHT = 1.8;
/**
 * סיבוב סביב Y ברדיאנים. ברירת המחדל מניחה שהדגם מסתכל ל-+Z (המוסכמה
 * של glTF). דגם שעומד עם הגב למצלמה — `Math.PI`.
 */
export const GRANDPA_ROTATION_Y = 0;

export type GrandpaAction = "idle" | "throw" | "celebrate" | "sad";

/**
 * שמות הקליפים שמחפשים בקובץ, לפי סדר עדיפות. ההתאמה לא תלויה
 * באותיות גדולות/קטנות ומספיק שהשם **מכיל** את המילה — "Armature|Throw_01"
 * יתאים ל-`throw`. מומלץ פשוט לקרוא לקליפים idle / throw / celebrate / sad.
 */
export const CLIP_ALIASES: Record<GrandpaAction, string[]> = {
  idle: ["idle", "stand", "breath"],
  throw: ["throw", "toss", "pitch", "attack"],
  celebrate: ["celebrate", "cheer", "victory", "dance", "happy", "clap", "jump"],
  sad: ["sad", "miss", "defeat", "disappoint", "cry", "fail"],
};

/** משך (שניות) של פעולה חד-פעמית לפני חזרה ל-idle, בדמות המצוירת */
export const ACTION_SECONDS: Record<Exclude<GrandpaAction, "idle">, number> = {
  throw: 0.6,
  celebrate: 1.3,
  sad: 1.3,
};

export type GrandpaHandle = {
  play: (action: GrandpaAction) => void;
};
