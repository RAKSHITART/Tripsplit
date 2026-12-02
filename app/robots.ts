import type { MetadataRoute } from "next";
import { buildBaseUrl } from "@/lib/app-url-pure";
export default function robots(): MetadataRoute.Robots {
  const base = buildBaseUrl({ configured: process.env.NEXT_PUBLIC_APP_URL, host: "localhost:3000" }) ?? "http://localhost:3000";
  return { rules: [{ userAgent: "*", allow: ["/", "/privacy", "/terms", "/contact"], disallow: ["/dashboard", "/trips", "/inbox", "/reminders", "/settings", "/join", "/auth", "/reset-password"] }], sitemap: `${base}/sitemap.xml` };
}
