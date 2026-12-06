import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  GALLERY_IMAGE_UPLOAD_MAX_BYTES,
  GALLERY_VIDEO_UPLOAD_MAX_BYTES,
  decideGalleryUpload,
  isR2GalleryPath,
  r2ObjectKey,
} from "./gallery-keys.ts";

const ALBUM = "11111111-1111-4111-8111-111111111111";

function decide(
  over: Partial<{ albumId: unknown; extension: unknown; contentType: unknown; size: unknown }> = {}
) {
  return decideGalleryUpload({
    albumId: ALBUM,
    extension: "jpg",
    contentType: "image/jpeg",
    size: 300_000,
    ...over,
  });
}

describe("החלטת העלאה", () => {
  it("תמונה רגילה עוברת, ו-svg לא", () => {
    const ok = decide();
    assert.equal(ok.ok, true);
    assert.equal(decide({ extension: "svg", contentType: "image/svg+xml" }).ok, false);
    assert.equal(decide({ contentType: "text/html" }).ok, false);
  });

  it("שומר על שתי התקרות: 10MB לתמונה, 50MB לסרטון", () => {
    assert.equal(decide({ size: GALLERY_IMAGE_UPLOAD_MAX_BYTES }).ok, true);
    assert.equal(decide({ size: GALLERY_IMAGE_UPLOAD_MAX_BYTES + 1 }).status, 413);
    assert.equal(
      decide({ extension: "mp4", contentType: "video/mp4", size: GALLERY_VIDEO_UPLOAD_MAX_BYTES })
        .ok,
      true
    );
    assert.equal(
      decide({
        extension: "mp4",
        contentType: "video/mp4",
        size: GALLERY_VIDEO_UPLOAD_MAX_BYTES + 1,
      }).status,
      413
    );
    assert.equal(decide({ extension: "mov", contentType: "" }).ok, true);
  });

  it("אלבום וגודל חייבים להיות תקינים", () => {
    assert.equal(decide({ albumId: "not-a-uuid" }).status, 400);
    assert.equal(decide({ size: 0 }).status, 400);
    assert.equal(decide({ size: 1.5 }).status, 400);
  });
});

describe("נתיב", () => {
  const key = r2ObjectKey(ALBUM, "22222222-2222-4222-8222-222222222222", "jpg");

  it("קידומת r2 מזהה קובץ חדש, ונתיב ישן נשאר של Supabase", () => {
    assert.equal(isR2GalleryPath(key), true);
    assert.equal(isR2GalleryPath(`${ALBUM}/22222222-2222-4222-8222-222222222222.jpg`), false);
    assert.equal(isR2GalleryPath(`r2/${ALBUM}/../../../etc/passwd`), false);
  });
});

describe("התקרות לא נסחפות מהקליינט", () => {
  it("10MB ו-50MB כמו ב-image.ts וב-media.ts", () => {
    const image = readFileSync(new URL("./image.ts", import.meta.url), "utf8");
    const media = readFileSync(new URL("./media.ts", import.meta.url), "utf8");
    assert.match(image, /GALLERY_IMAGE_MAX_MB = 10/);
    assert.match(media, /STORAGE_MAX_MB = 50/);
    assert.equal(GALLERY_IMAGE_UPLOAD_MAX_BYTES, 10 * 1024 * 1024);
    assert.equal(GALLERY_VIDEO_UPLOAD_MAX_BYTES, 50 * 1024 * 1024);
  });
});
