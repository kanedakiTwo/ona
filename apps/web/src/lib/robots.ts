import type { MetadataRoute } from "next"
import { SITE_URL } from "./site"

/**
 * The rules of /robots.txt (`app/robots.ts`): search engines may crawl
 * everything but the private or account zones — the app behind login, admin,
 * personal links (shop orders, invitations, newsletter clicks, waitlist
 * pages). The public pages and recipes stay open and the sitemap is the one
 * `app/sitemap.ts` serves (PRO-1077). The sign-in forms (/login, /register,
 * /recuperar, /reset) are crawlable on purpose: blocked here, Google indexed
 * them anyway without ever reading their noindex (Search Console,
 * 2026-12-16; the noindex is in lib/pageHead.ts). Pure, so the tests can
 * check it without a server.
 */
export const PRIVATE_PATHS = [
  "/admin",
  "/api/",
  "/profile",
  "/menu",
  "/shopping",
  "/compra",
  "/cocinar",
  "/afinar",
  "/repertorio",
  "/advisor",
  "/onboarding",
  "/whatsapp",
  "/cookbooks",
  "/curator",
  "/debug-advisor",
  "/invites",
  "/offline",
  "/entrar/",
  "/c/",
  "/i/",
  "/n/",
  "/lista/",
  "/newsletter/",
  "/recipes/new",
  "/recipes/*/edit",
]

export function robotsRules(siteUrl = SITE_URL): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: PRIVATE_PATHS }],
    sitemap: `${siteUrl}/sitemap.xml`,
  }
}

/**
 * Only mimoia.com goes to search engines: staging, the Railway addresses and
 * any other host answer every page with `X-Robots-Tag: noindex` (next.config.ts
 * `headers()`). Search Console, 2026-12-16: Google had found recipes through
 * ona-web-staging.up.railway.app. The host is matched as an anchored regex.
 */
export const NOINDEX_OTHER_HOSTS = {
  source: "/:path*",
  missing: [{ type: "host" as const, value: "mimoia\\.com" }],
  headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
}
