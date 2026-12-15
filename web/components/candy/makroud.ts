import * as THREE from "three";

/**
 * מַקְרוּד — מה שסבתא זורקת במקום סוכריה (`GRANDMA.makroudPoints`).
 *
 * פרוסה אלכסונית של גליל סולת: אליפסה ~1.7:1, עבה כמו מטבע-כרית, גוף
 * בצבע זהוב-שזוף וגס, ובפני החתך ספירלה כהה ומבריקה של ממרח תמרים.
 * הכל נבנה בקוד — בלי קבצים ובלי רשת.
 *
 * ⚠️ גאומטריה אחת ושני חומרים (פני החתך / הדופן) — עדיין InstancedMesh
 * אחת וקריאת ציור לכל חומר, מה שלא יהיה מספר העוגיות באוויר.
 * פני החתך במישור xy (הנורמל ב-z, אל המצלמה) — `draw` מסובב סביב z
 * ומנדנד קצת, כדי שהספירלה תפנה לשחקן רוב הזמן.
 *
 * הניגוד בין הבצק לממרח מוגזם בכוונה: בגודל המשחק העוגייה היא כמה
 * עשרות פיקסלים, והספירלה היא מה שאומר "מקרוד" ולא "ביסקוויט".
 */

/** חצאי הצירים של פני החתך (מ') — כמו רוחב סוכריה עם הפפיונים */
const A = 0.2;
const B = 0.118;
/** עובי: הגוף + שני צידי השיפוע ≈ 0.42 מהרוחב */
const DEPTH = 0.105;
const BEVEL = { thickness: 0.03, size: 0.022 };
/** סיבובי הספירלה — בתמונות 2.5–3 */
const TURNS = 2.75;

const DOUGH = "#d29548";
const RIM = "#9c5a22";
const PASTE = "#2a1107";
/** הברק של הממרח — חום חם, כדי שהשתקפות לא תאפיר אותו */
const PASTE_SPECULAR = "#7a4520";

/** אקראי עם זרע — אותה עוגייה בכל טעינה */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function makroudGeometry() {
  const rand = seeded(7);
  // שוליים לא מושלמים: רדיוס עם גלים קטנים (בצק שנחתך בסכין)
  const N = 40;
  const wob = Array.from({ length: 4 }, () => [rand() * Math.PI * 2, 0.012 + rand() * 0.014]);
  const shape = new THREE.Shape();
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    let k = 1;
    wob.forEach(([ph, amp], j) => (k += amp * Math.sin(t * (j + 2) + ph)));
    const x = Math.cos(t) * A * k;
    const y = Math.sin(t) * B * k;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: DEPTH,
    bevelEnabled: true,
    bevelThickness: BEVEL.thickness,
    bevelSize: BEVEL.size,
    bevelSegments: 3,
    curveSegments: 1,
  });
  g.translate(0, 0, -DEPTH / 2);

  // UV: פני החתך (קבוצה 0) — מיפוי מישורי שממלא את הטקסטורה; הדופן
  // (קבוצה 1) — גלילי, כדי שהגרעיניות לא תימרח לפסים
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  const cap = g.groups.find((gr) => gr.materialIndex === 0);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const isCap = cap && i >= cap.start && i < cap.start + cap.count;
    if (isCap) uv.setXY(i, x / (2 * A * 1.08) + 0.5, y / (2 * B * 1.08) + 0.5);
    else uv.setXY(i, (Math.atan2(y / B, x / A) / (Math.PI * 2) + 0.5) * 6, pos.getZ(i) * 6 + 0.5);
  }
  uv.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/** [פני החתך, הדופן] — לפי סדר הקבוצות של ExtrudeGeometry */
export function makroudMaterials(): THREE.MeshStandardMaterial[] {
  const { color, rough } = faceCanvases();
  const map = new THREE.CanvasTexture(color);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const roughMap = new THREE.CanvasTexture(rough);
  // Physical בשביל specularColor: ברק לבן על ממרח כהה נראה אפור-סגול
  const face = new THREE.MeshPhysicalMaterial({
    map,
    specularColor: new THREE.Color(PASTE_SPECULAR),
    specularIntensity: 0.55,
    roughnessMap: roughMap,
    roughness: 1,
    metalness: 0,
    // הממרח שקוע מעט בין שכבות הבצק
    bumpMap: roughMap,
    bumpScale: 0.6,
  });
  const sideMap = new THREE.CanvasTexture(crumbCanvas());
  sideMap.colorSpace = THREE.SRGBColorSpace;
  sideMap.wrapS = sideMap.wrapT = THREE.RepeatWrapping;
  const side = new THREE.MeshStandardMaterial({ map: sideMap, roughness: 0.92, metalness: 0 });
  return [face, side];
}

/** נקודה על הספירלה (0..1 לאורכה) במרחב הטקסטורה, 0..1 */
function spiralPoint(u: number, out: { x: number; y: number }) {
  const th = u * TURNS * Math.PI * 2;
  // מתחילה ליד המרכז (מוסטת מעט — בפרוסה אמיתית הגליל לא חתוך באמצע) ונגמרת לפני השפה
  const r = 0.05 + u * 0.37;
  out.x = 0.5 + 0.03 * (1 - u) + Math.cos(th) * r;
  out.y = 0.5 + Math.sin(th) * r;
  return out;
}

function faceCanvases() {
  const S = 512;
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = c.height = S;
    return [c, c.getContext("2d")!] as const;
  };
  const [color, cx] = mk();
  const [rough, rx] = mk();
  const rand = seeded(11);

  // בצק: שזוף, עם שפה זהובה-חומה כהה יותר (הקצה שנאפה)
  const rim = cx.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.5);
  rim.addColorStop(0, DOUGH);
  rim.addColorStop(0.75, DOUGH);
  rim.addColorStop(0.93, RIM);
  rim.addColorStop(1, RIM);
  cx.fillStyle = rim;
  cx.fillRect(0, 0, S, S);
  rx.fillStyle = "rgb(235,235,235)";
  rx.fillRect(0, 0, S, S);

  // הספירלה: פס כהה עבה (~80% מהמרווח) — הממרח הוא המסה, הבצק קווים דקים ביניה
  const p = { x: 0, y: 0 };
  const steps = 700;
  const pitch = (0.37 / TURNS) * S;
  cx.lineCap = rx.lineCap = "round";
  cx.lineJoin = rx.lineJoin = "round";
  for (let i = 0; i < steps; i++) {
    spiralPoint(i / steps, p);
    const x0 = p.x * S;
    const y0 = p.y * S;
    spiralPoint((i + 1) / steps, p);
    const w = pitch * (0.8 + 0.06 * (i / steps));
    cx.strokeStyle = PASTE;
    cx.lineWidth = w;
    cx.beginPath();
    cx.moveTo(x0, y0);
    cx.lineTo(p.x * S, p.y * S);
    cx.stroke();
    rx.strokeStyle = "rgb(165,165,165)";
    rx.lineWidth = w * 0.92;
    rx.beginPath();
    rx.moveTo(x0, y0);
    rx.lineTo(p.x * S, p.y * S);
    rx.stroke();
  }
  // ברק לח בתוך הממרח — פס דק לאורך חלק מהסיבובים, ובמפת החספוס חלק
  // יותר: הברק נשאר נקודות קטנות ולא שטיפה על כל הממרח
  cx.strokeStyle = "rgba(112,60,26,0.55)";
  rx.strokeStyle = "rgb(70,70,70)";
  cx.lineWidth = rx.lineWidth = pitch * 0.08;
  cx.beginPath();
  rx.beginPath();
  for (let i = Math.floor(steps * 0.15); i < steps * 0.95; i++) {
    spiralPoint(i / steps, p);
    const lx = p.x * S - pitch * 0.12;
    const ly = p.y * S - pitch * 0.12;
    if (i % 90 < 45) {
      cx.lineTo(lx, ly);
      rx.lineTo(lx, ly);
    } else {
      cx.moveTo(lx, ly);
      rx.moveTo(lx, ly);
    }
  }
  cx.stroke();
  rx.stroke();

  // גרעיני סולת: נקודות בהירות וכהות על הבצק (והפרורים מחוספסים)
  const img = cx.getImageData(0, 0, S, S);
  const rimg = rx.getImageData(0, 0, S, S);
  const d = img.data;
  const rd = rimg.data;
  for (let i = 0; i < d.length; i += 4) {
    const paste = rd[i] < 200;
    const n = (rand() - 0.5) * (paste ? 18 : 46);
    d[i] = clamp(d[i] + n);
    d[i + 1] = clamp(d[i + 1] + n * 0.85);
    d[i + 2] = clamp(d[i + 2] + n * 0.6);
    rd[i] = rd[i + 1] = rd[i + 2] = clamp(rd[i] + (rand() - 0.5) * (paste ? 20 : 50));
  }
  cx.putImageData(img, 0, 0);
  rx.putImageData(rimg, 0, 0);
  // פירורים גדולים יותר — על הבצק בלבד (על הממרח הם נראו ככוכבים)
  for (let i = 0; i < 260; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 1 + rand() * 2.2;
    if (rd[(Math.floor(y) * S + Math.floor(x)) * 4] < 200) continue;
    const light = rand() < 0.5;
    cx.fillStyle = light ? "rgba(246,206,140,0.75)" : "rgba(130,74,30,0.6)";
    cx.beginPath();
    cx.arc(x, y, r, 0, Math.PI * 2);
    cx.fill();
  }
  return { color, rough };
}

/** הדופן: בצק אפוי, זהוב-חום וגס */
function crumbCanvas() {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d")!;
  x.fillStyle = "#d4954a";
  x.fillRect(0, 0, S, S);
  const rand = seeded(23);
  const img = x.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * 60;
    d[i] = clamp(d[i] + n);
    d[i + 1] = clamp(d[i + 1] + n * 0.85);
    d[i + 2] = clamp(d[i + 2] + n * 0.6);
  }
  x.putImageData(img, 0, 0);
  return c;
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
