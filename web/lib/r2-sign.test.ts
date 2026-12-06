import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  awsUriEncode,
  canonicalRequest,
  publicObjectUrl,
  putPresignedUrl,
  readR2Config,
  sha256Hex,
  signatureFor,
  type R2Config,
} from "./r2-sign.ts";

const EXAMPLE_SECRET = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";

/**
 * הדוגמה הרשמית של AWS ל-GET עם כותרת Range.
 * https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
 */
describe("SigV4 מול הדוגמה של AWS", () => {
  const { canonical, signedHeaders } = canonicalRequest({
    method: "GET",
    path: "/test.txt",
    query: "",
    headers: {
      host: "examplebucket.s3.amazonaws.com",
      range: "bytes=0-9",
      "x-amz-content-sha256":
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      "x-amz-date": "20130524T000000Z",
    },
    payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  });

  it("חותם את הכותרות לפי סדר בתים", () => {
    assert.equal(signedHeaders, "host;range;x-amz-content-sha256;x-amz-date");
  });

  it("ה-hash של הבקשה הקנונית זהה לפרסום", () => {
    assert.equal(
      sha256Hex(canonical),
      "7344ae5b7ee6c3e7e6b0fe0640412a37625d1fbfff95c48bbb2dc43964946972"
    );
  });

  it("החתימה זהה לפרסום", () => {
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      "20130524T000000Z",
      "20130524/us-east-1/s3/aws4_request",
      sha256Hex(canonical),
    ].join("\n");
    assert.equal(
      signatureFor(EXAMPLE_SECRET, "20130524", "us-east-1", "s3", stringToSign),
      "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
    );
  });
});

describe("כתובת PUT ל-R2", () => {
  const config: R2Config = {
    accountId: "abc123",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: EXAMPLE_SECRET,
    bucket: "cohen-gallery",
    publicBase: "https://pub-example.r2.dev",
  };
  const now = new Date("2026-12-06T06:09:00.000Z");
  const key = "r2/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.jpg";

  it("מקדדת תווים ש-encodeURIComponent משאיר", () => {
    assert.equal(awsUriEncode("a b*"), "a%20b%2A");
    assert.equal(
      publicObjectUrl(config.publicBase, key),
      `https://pub-example.r2.dev/${key}`
    );
  });

  it("חותמת את הגודל ואת סוג הקובץ, ולא משתנה בין קריאות", () => {
    const headers = {
      "content-type": "image/jpeg",
      "cache-control": "public, max-age=31536000, immutable",
    };
    const url = putPresignedUrl(config, {
      key,
      size: 320_000,
      headers,
      now,
      expiresSeconds: 1200,
    });
    assert.equal(
      url,
      putPresignedUrl(config, { key, size: 320_000, headers, now, expiresSeconds: 1200 })
    );
    const parsed = new URL(url);
    assert.equal(parsed.hostname, "abc123.r2.cloudflarestorage.com");
    assert.equal(parsed.pathname, `/cohen-gallery/${key}`);
    assert.equal(
      parsed.searchParams.get("X-Amz-SignedHeaders"),
      "cache-control;content-length;content-type;host"
    );
    assert.equal(parsed.searchParams.get("X-Amz-Expires"), "1200");
    assert.match(parsed.searchParams.get("X-Amz-Signature") ?? "", /^[0-9a-f]{64}$/);

    const signed = parsed.searchParams.get("X-Amz-Signature");
    parsed.searchParams.delete("X-Amz-Signature");
    const query = [...parsed.searchParams.entries()]
      .map(([name, value]) => [awsUriEncode(name), awsUriEncode(value)] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, value]) => `${name}=${value}`)
      .join("&");
    const { canonical } = canonicalRequest({
      method: "PUT",
      path: parsed.pathname,
      query,
      headers: { host: parsed.hostname, "content-length": "320000", ...headers },
      payloadHash: "UNSIGNED-PAYLOAD",
    });
    const stamp = "20261206T060900Z";
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      stamp,
      "20261206/auto/s3/aws4_request",
      sha256Hex(canonical),
    ].join("\n");
    assert.equal(signatureFor(EXAMPLE_SECRET, "20261206", "auto", "s3", stringToSign), signed);
  });
});

describe("קריאת משתני הסביבה", () => {
  const full = {
    R2_ACCOUNT_ID: "a".repeat(32),
    R2_ACCESS_KEY_ID: "key",
    R2_SECRET_ACCESS_KEY: "secret",
    R2_BUCKET: "cohen-gallery",
    R2_PUBLIC_URL: "https://pub-example.r2.dev/",
  };

  it("בלי אף משתנה — Supabase", () => {
    assert.deepEqual(readR2Config({}), { status: "missing" });
  });

  it("חלק מהמשתנים זו שגיאה, לא נפילה שקטה", () => {
    const read = readR2Config({ R2_BUCKET: "cohen-gallery" });
    assert.equal(read.status, "invalid");
  });

  it("כתובת עם נתיב נדחית, ולוכסן בסוף יורד", () => {
    assert.equal(
      readR2Config({ ...full, R2_PUBLIC_URL: "https://pub-example.r2.dev/gallery" }).status,
      "invalid"
    );
    const read = readR2Config(full);
    assert.equal(read.status, "ready");
    if (read.status === "ready") {
      assert.equal(read.config.publicBase, "https://pub-example.r2.dev");
    }
  });
});
