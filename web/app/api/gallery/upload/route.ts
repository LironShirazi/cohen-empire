import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getUser } from "@/lib/data";
import {
  GALLERY_CACHE_CONTROL,
  decideGalleryUpload,
  isR2GalleryPath,
  r2ObjectKey,
  supabaseObjectKey,
} from "@/lib/gallery-keys";
import {
  deleteGalleryObject,
  galleryPublicUrl,
  presignGalleryPut,
  readR2Config,
} from "@/lib/r2";
import { createClient } from "@/lib/supabase/server";

/**
 * העלאה חדשה לגלריה הולכת ל-R2 כשהמפתחות מוגדרים, ול-Supabase אחרת.
 *
 * ל-R2 אין RLS. מה ש-Storage של Supabase אכף לבד נאכף כאן:
 * משתמש מחובר, אלבום שקיים (כל בן משפחה רואה כל אלבום — 0013),
 * סוג וגודל. השורה עצמה עדיין נכתבת מהדפדפן מול `gallery_insert`,
 * ולכן `uploaded_by` חייב להיות המשתמש. הקובץ עולה ב-PUT חתום
 * ישר ל-R2, בלי לעבור דרך Vercel — גוף של 50MB לא נכנס לפונקציה.
 *
 * מחיקה מ-R2 מותרת רק לקובץ שאין לו שורה. המחיקה של השורה כבר
 * עברה ב-RLS (`gallery_delete`: מי שהעלה, או מנהל-על).
 */

export const runtime = "nodejs";

const PUT_HEADERS = {
  "cache-control": GALLERY_CACHE_CONTROL,
} as const;

export async function POST(request: NextRequest) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "צריך להתחבר" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const decision = decideGalleryUpload(body ?? {});
  if (!decision.ok) {
    return NextResponse.json({ error: decision.error }, { status: decision.status });
  }

  const supabase = await createClient();
  const { data: album, error: albumError } = await supabase
    .from("gallery_albums")
    .select("id")
    .eq("id", decision.albumId)
    .maybeSingle();
  if (albumError) {
    console.error("gallery upload album lookup", albumError);
    return NextResponse.json({ error: "ההעלאה נכשלה" }, { status: 500 });
  }
  if (!album) {
    return NextResponse.json({ error: "האלבום לא נמצא" }, { status: 404 });
  }

  const objectId = randomUUID();
  const r2 = readR2Config();
  if (r2.status === "invalid") {
    console.error("gallery upload R2 config", r2.error);
    return NextResponse.json({ error: r2.error }, { status: 500 });
  }
  if (r2.status === "missing") {
    return NextResponse.json({
      provider: "supabase",
      path: supabaseObjectKey(decision.albumId, objectId, decision.extension),
    });
  }

  const path = r2ObjectKey(decision.albumId, objectId, decision.extension);
  const headers = {
    ...PUT_HEADERS,
    "content-type": decision.contentType,
  };
  return NextResponse.json({
    provider: "r2",
    path,
    headers,
    uploadUrl: presignGalleryPut(r2.config, path, decision.size, headers),
    publicUrl: galleryPublicUrl(r2.config, path),
  });
}

export async function DELETE(request: NextRequest) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "צריך להתחבר" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const path = body?.path;
  if (typeof path !== "string" || !isR2GalleryPath(path)) {
    return NextResponse.json({ error: "נתיב לא תקין" }, { status: 400 });
  }

  const r2 = readR2Config();
  if (r2.status !== "ready") {
    console.error("gallery delete R2 config", r2.status === "invalid" ? r2.error : "missing");
    return NextResponse.json({ error: "המחיקה נכשלה" }, { status: 500 });
  }

  const supabase = await createClient();
  // `gallery_read` פתוח לכל מחובר, אז הבדיקה רואה את כל השורות
  const { count, error } = await supabase
    .from("gallery_photos")
    .select("id", { count: "exact", head: true })
    .eq("storage_path", path);
  if (error || count === null) {
    console.error("gallery delete lookup", error);
    return NextResponse.json({ error: "המחיקה נכשלה" }, { status: 500 });
  }
  if (count > 0) {
    return NextResponse.json({ error: "הקובץ עדיין בשימוש" }, { status: 409 });
  }

  try {
    await deleteGalleryObject(r2.config, path);
  } catch (err) {
    console.error("gallery delete R2", err);
    return NextResponse.json({ error: "המחיקה נכשלה" }, { status: 502 });
  }
  return new NextResponse(null, { status: 204 });
}
