import type { MetadataRoute } from "next";
import { buildBaseUrl } from "@/lib/app-url-pure";
export default function sitemap(): MetadataRoute.Sitemap {
  const base = buildBaseUrl({ configured: process.env.NEXT_PUBLIC_APP_URL, host: "localhost:3000" }) ?? "http://localhost:3000";
  return ["/", "/signup", "/login", "/privacy", "/terms", "/contact"].map(p => ({ url: base + (p === "/" ? "" : p), changeFrequency: "monthly" as const, priority: p === "/" ? 1 : 0.5 }));
}
