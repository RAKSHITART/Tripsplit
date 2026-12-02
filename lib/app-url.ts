import { headers } from "next/headers";
import { buildBaseUrl } from "./app-url-pure";
export { buildBaseUrl };
/** The site's public URL. Prefers NEXT_PUBLIC_APP_URL; otherwise the address the visitor is actually using (so production links never say localhost). */
export async function getAppUrl(): Promise<string> {
  const h = await headers();
  const url = buildBaseUrl({ configured: process.env.NEXT_PUBLIC_APP_URL, host: h.get("x-forwarded-host") ?? h.get("host"), proto: h.get("x-forwarded-proto") });
  if (!url) throw new Error("Could not work out the site address. Set NEXT_PUBLIC_APP_URL in .env.local.");
  return url;
}
export const inviteLink = (base: string, code: string) => `${base}/join?code=${encodeURIComponent(code)}`;
