/**
 * הכתובת המלאה של האתר — ל-`metadataBase` (og:image) ול-manifest.
 *
 * בוורסל `VERCEL_PROJECT_PRODUCTION_URL` מצביע על דומיין הפרודקשן גם
 * מתוך preview — בשונה מ-`VERCEL_URL` שמשתנה לכל דיפלוי, והיה גורם
 * לקישור משותף להצביע על דיפלוי חולף (CLAUDE.md §13).
 */
export const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000");
