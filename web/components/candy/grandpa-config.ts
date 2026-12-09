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

export type GrandpaAction = "idle" | "throw" | "celebrate" | "sad" | "happy";

/**
 * שמות הקליפים שמחפשים בקובץ, לפי סדר עדיפות. ההתאמה לא תלויה
 * באותיות גדולות/קטנות ומספיק שהשם **מכיל** את המילה — "Armature|Throw_01"
 * יתאים ל-`throw`. מומלץ פשוט לקרוא לקליפים idle / throw / celebrate / sad / happy.
 * ⚠️ "happy" מופיע גם אצל celebrate: קליף בשם celebrate נמצא קודם, ולכן
 * בקובץ שיש בו את שניהם כל אחד מקבל את שלו. בלי קליף happy — שמחת הסיום
 * היא celebrate בלולאה (gltf-grandpa.tsx).
 */
export const CLIP_ALIASES: Record<GrandpaAction, string[]> = {
  idle: ["idle", "stand", "breath"],
  throw: ["throw", "toss", "pitch", "attack"],
  celebrate: ["celebrate", "cheer", "victory", "dance", "happy", "clap", "jump"],
  sad: ["sad", "miss", "defeat", "disappoint", "cry", "fail"],
  happy: ["happy", "joy", "glad", "proud"],
};

/** משך (שניות) של פעולה חד-פעמית לפני חזרה ל-idle, בדמות המצוירת */
export const ACTION_SECONDS: Record<Exclude<GrandpaAction, "idle">, number> = {
  throw: 0.6,
  celebrate: 1.3,
  sad: 1.3,
  happy: 1.6,
};

/**
 * תזמון קליף הזריקה של ה-.glb (שניות **בזמן הקליף**). הקליף של attempt P
 * (Rodin, "Throw", 2.2 שניות, מרוכך: גו/ראש פחות מתכופפים, תנופת היד ×0.75 —
 * build-grandpa-glb_v3.mjs) מתחיל בעמידה איטית, ולכן לא מנגנים אותו
 * מההתחלה: הוא נכנס ב-`start` (הזרוע כבר מתחילה לעלות), מואץ כך שהיד
 * מגיעה ל-`release` בדיוק `WINDUP` שניות אחרי `play("throw")`
 * (lib/candy-engine.ts) — שם הסוכריה יוצאת — וב-`end` (היד חזרה למטה)
 * חוזרים ל-idle בלי לחכות לסוף הקליף.
 *
 * מאיפה המספרים: FK על הקליף המרוכך — ב-0.45 יד ימין מתחילה לעלות, ב-0.76
 * היא בשיא, ב-0.8 היא כבר לפני הגוף ונעה קדימה, ב-1.6 היא חזרה לצד הגוף.
 * קליף זריקה אחר (או ריכוך אחר) = למדוד מחדש.
 */
export const GLB_THROW = { start: 0.45, release: 0.8, end: 1.6 } as const;

/**
 * העצם שממנה הסוכריה יוצאת בדגם ה-.glb — בסיס האצבע האמצעית של יד ימין
 * (שלד בסגנון Mixamo). בדגם מ-attempt P יד ימין היא בצד **שמאל** של
 * המסך (הוא מסתכל אל המצלמה), ולכן `RELEASE_POS` הקבוע — שמכוון ליד
 * של הדמות המצוירת בצד ימין — לא מתאים לו. עצם שלא נמצאה = `RELEASE_POS`.
 */
export const GLB_RELEASE_BONES = ["RightHandMiddle1", "RightHand"];

export type PlayOptions = {
  /** להישאר בפעולה (בלולאה) עד הפעולה הבאה — למשל עצב בסוף המשחק */
  hold?: boolean;
};

export type GrandpaHandle = {
  play: (action: GrandpaAction, options?: PlayOptions) => void;
  /**
   * רשות: נקודת השחרור בעולם, ברגע הזה. ה-.glb מחזיר את המיקום החי של
   * היד הזורקת; הדמות המצוירת לא מגדירה — ואז `RELEASE_POS`.
   */
  releasePoint?: (out: { x: number; y: number; z: number }) => boolean;
};
