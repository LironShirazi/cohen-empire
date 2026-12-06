import { createHash, createHmac, type BinaryLike } from "node:crypto";

/**
 * חתימת AWS SigV4 ל-Cloudflare R2, בלי SDK.
 *
 * R2 מדבר S3. כאן רק מה שהגלריה צריכה: PUT חתום לדפדפן, ו-DELETE
 * מהשרת. המפתחות לא נכנסים לקובץ הזה — הקורא מעביר אותם.
 *
 * `content-length` נחתם בכוונה: מי שקיבל כתובת לקובץ של 300KB לא יכול
 * להעלות במקומו גוף גדול יותר. R2 דוחה חתימה שלא תואמת, וזו התקרה
 * שה-bucket של Supabase כפה לבד.
 */

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicBase: string;
};

export type R2Read =
  | { status: "missing" }
  | { status: "invalid"; error: string }
  | { status: "ready"; config: R2Config };

function isHttpsOrigin(value: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      url.pathname === "/" &&
      url.search === "" &&
      url.hash === ""
    );
  } catch {
    return false;
  }
}

/**
 * חסר לגמרי → הגלריה נשארת על Supabase.
 * חלק מהמשתנים, או כתובת ציבורית שהיא לא origin של https → שגיאה,
 * כדי שהעלאות לא ייפלו בשקט ל-Supabase בגלל טעות הקלדה.
 */
export function readR2Config(env: Record<string, string | undefined>): R2Read {
  const accountId = env.R2_ACCOUNT_ID?.trim().toLowerCase();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = env.R2_BUCKET?.trim();
  const publicBase = env.R2_PUBLIC_URL?.trim().replace(/\/+$/, "");
  if (!accountId && !accessKeyId && !secretAccessKey && !bucket && !publicBase) {
    return { status: "missing" };
  }
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicBase) {
    return {
      status: "invalid",
      error: "חסרים משתני R2 — צריך את כל החמישה, או אף אחד",
    };
  }
  if (!/^[a-f0-9]{32}$/.test(accountId)) {
    return { status: "invalid", error: "R2_ACCOUNT_ID לא תקין" };
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
    return { status: "invalid", error: "R2_BUCKET לא תקין" };
  }
  if (!isHttpsOrigin(publicBase)) {
    return {
      status: "invalid",
      error: "R2_PUBLIC_URL צריך להיות כתובת https בלי נתיב",
    };
  }
  return {
    status: "ready",
    config: { accountId, accessKeyId, secretAccessKey, bucket, publicBase },
  };
}

const REGION = "auto";
const SERVICE = "s3";

/** RFC 3986 — encodeURIComponent משאיר את !'()* , ו-SigV4 לא */
export function awsUriEncode(value: string) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

export function sha256Hex(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function hmac(key: BinaryLike, value: string) {
  return createHmac("sha256", key).update(value).digest();
}

/**
 * חתימה על מחרוזת מוכנה. מפורקת כדי שאפשר יהיה לבדוק אותה מול
 * הדוגמה הרשמית של AWS (us-east-1), לא רק מול האזור `auto` של R2.
 */
export function signatureFor(
  secretAccessKey: string,
  day: string,
  region: string,
  service: string,
  stringToSign: string
) {
  // date → region → service → aws4_request
  const signingKey = [region, service, "aws4_request"].reduce<Buffer>(
    (key, part) => hmac(key, part),
    hmac(`AWS4${secretAccessKey}`, day)
  );
  return createHmac("sha256", signingKey).update(stringToSign).digest("hex");
}

export function amzDate(now: Date) {
  return now.toISOString().replace(/[-:]|\.\d{3}/g, "");
}

function canonicalQuery(params: Record<string, string>) {
  return Object.entries(params)
    .map(([name, value]) => [awsUriEncode(name), awsUriEncode(value)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
}

function canonicalHeaders(headers: Record<string, string>) {
  const signed = Object.entries(headers)
    .map(
      ([name, value]) =>
        [name.toLowerCase(), value.trim().replace(/\s+/g, " ")] as const
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return {
    block: signed.map(([name, value]) => `${name}:${value}\n`).join(""),
    names: signed.map(([name]) => name).join(";"),
  };
}

/** בקשה קנונית. `payloadHash` הוא hex, או המחרוזת UNSIGNED-PAYLOAD */
export function canonicalRequest(parts: {
  method: string;
  path: string;
  query: string;
  headers: Record<string, string>;
  payloadHash: string;
}) {
  const headers = canonicalHeaders(parts.headers);
  const canonical = [
    parts.method,
    parts.path,
    parts.query,
    headers.block,
    headers.names,
    parts.payloadHash,
  ].join("\n");
  return { canonical, signedHeaders: headers.names };
}

function objectPath(bucket: string, key: string) {
  return `/${[bucket, ...key.split("/")].map(awsUriEncode).join("/")}`;
}

function endpoint(accountId: string) {
  return `${accountId}.r2.cloudflarestorage.com`;
}

function presign(
  config: R2Config,
  method: "PUT" | "DELETE",
  key: string,
  headers: Record<string, string>,
  now: Date,
  expiresSeconds: number
) {
  const stamp = amzDate(now);
  const day = stamp.slice(0, 8);
  const scope = `${day}/${REGION}/${SERVICE}/aws4_request`;
  const host = endpoint(config.accountId);
  const signed = canonicalHeaders({ host, ...headers });

  const query = canonicalQuery({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${config.accessKeyId}/${scope}`,
    "X-Amz-Date": stamp,
    "X-Amz-Expires": String(expiresSeconds),
    "X-Amz-SignedHeaders": signed.names,
  });

  const path = objectPath(config.bucket, key);
  const { canonical } = canonicalRequest({
    method,
    path,
    query,
    headers: { host, ...headers },
    payloadHash: "UNSIGNED-PAYLOAD",
  });
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    stamp,
    scope,
    sha256Hex(canonical),
  ].join("\n");
  const signature = signatureFor(
    config.secretAccessKey,
    day,
    REGION,
    SERVICE,
    stringToSign
  );

  return `https://${host}${path}?${query}&X-Amz-Signature=${signature}`;
}

/**
 * כתובת העלאה לדפדפן. כל header שמועבר כאן נחתם, והדפדפן חייב
 * לשלוח אותו בדיוק — אחרת R2 דוחה את החתימה.
 */
export function putPresignedUrl(
  config: R2Config,
  options: {
    key: string;
    size: number;
    headers: Record<string, string>;
    now?: Date;
    expiresSeconds?: number;
  }
) {
  return presign(
    config,
    "PUT",
    options.key,
    { ...options.headers, "content-length": String(options.size) },
    options.now ?? new Date(),
    options.expiresSeconds ?? 1200
  );
}

/** מחיקה מהשרת. לדפדפן אין סיבה לקבל כתובת מחיקה */
export function deletePresignedUrl(config: R2Config, key: string, now = new Date()) {
  return presign(config, "DELETE", key, {}, now, 60);
}

export function publicObjectUrl(publicBase: string, key: string) {
  const base = publicBase.replace(/\/+$/, "");
  return `${base}/${key.split("/").map(awsUriEncode).join("/")}`;
}
