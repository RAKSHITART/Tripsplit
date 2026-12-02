export type TripParsed = { name: string; destination: string | null; start: string | null; end: string | null; currency: string; description: string | null };
const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
/** Friendly first-line validation (the database re-checks everything and is the real authority). */
export function parseTripForm(fd: FormData): { ok: true; value: TripParsed } | { ok: false; error: string; field?: string } {
  const g = (k: string) => String(fd.get(k) ?? "").trim();
  const name = g("name"); if (!name) return { ok: false, error: "Give your trip a name, for example “Goa weekend”.", field: "name" }; if (name.length > 120) return { ok: false, error: "The trip name is too long (120 characters at most).", field: "name" };
  const destination = g("destination"); if (destination.length > 120) return { ok: false, error: "The destination is too long (120 characters at most).", field: "destination" };
  const start = g("start"), end = g("end");
  if (start && !validDate(start)) return { ok: false, error: "The start date is not a valid date.", field: "start" }; if (end && !validDate(end)) return { ok: false, error: "The end date is not a valid date.", field: "end" };
  if (start && end && end < start) return { ok: false, error: "The end date cannot be before the start date.", field: "end" };
  const currency = (g("currency") || "INR").toUpperCase(); if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "Currency must be a 3-letter code such as INR, USD or EUR.", field: "currency" };
  const description = g("description"); if (description.length > 2000) return { ok: false, error: "The description is too long (2000 characters at most).", field: "description" };
  return { ok: true, value: { name, destination: destination || null, start: start || null, end: end || null, currency, description: description || null } };
}
/** Explains database/API errors from create_trip so a failure is never silent. */
export function tripError(e: { message?: string; code?: string } | null | undefined): string {
  const m = e?.message ?? "", c = e?.code ?? "";
  if (c === "PGRST202" || /could not find the function|schema cache/i.test(m)) return "The database is not fully set up yet: the create_trip function was not found. Run all the migration files in order (0001 to 0007), then run supabase/verify.sql. See SETUP-WINDOWS.md, step 4.";
  if (/too many trips/i.test(m)) return "You have created a lot of trips today. Please try again tomorrow.";
  if (/end date/i.test(m)) return "The end date cannot be before the start date.";
  if (/trip name/i.test(m)) return "The trip name must be between 1 and 120 characters.";
  if (/currency/i.test(m)) return "Currency must be a 3-letter code such as INR.";
  if (/auth required|jwt|not authenticated/i.test(m) || c === "PGRST301" || c === "401") return "Your session has expired. Please sign in again.";
  if (c === "42501" || /permission denied/i.test(m)) return "The database refused this action (permission denied). Run migration 0007 and then supabase/verify.sql; it re-applies all permissions.";
  return `The trip could not be created. Details: ${[c, m].filter(Boolean).join(" ") || "unknown error"}`;
}
