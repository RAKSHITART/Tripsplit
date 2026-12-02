/** Redirect plain-HTTP requests to HTTPS in production, but never for local addresses (so `npm run build && npm start` works on your own computer). */
export function shouldForceHttps(o: { nodeEnv?: string; proto?: string | null; host?: string | null; allowHttp?: string | null }): boolean {
  if (o.nodeEnv !== "production" || o.allowHttp === "true") return false;
  if ((o.proto ?? "").split(",")[0]?.trim().toLowerCase() !== "http") return false;
  const host = (o.host ?? "").split(",")[0]!.trim().toLowerCase().replace(/:\d+$/, "");
  if (!host || host === "localhost" || host === "[::1]" || host === "::1" || /^127\./.test(host) || host.endsWith(".localhost") || host.endsWith(".local")) return false;
  return true;
}
