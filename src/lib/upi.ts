import { minorToDecimalString } from "./money";
/** Truncate by code point so we never split a surrogate pair (encodeURIComponent would throw). */
const clip = (s: string, n: number) => Array.from(s).slice(0, n).join("");
export const UPI_ID_RE = /^[a-zA-Z0-9.\-_]{2,255}@[a-zA-Z]{2,64}$/;
/** Format check only. Does NOT verify the VPA exists. */
export const isValidUpiId = (s: string) => UPI_ID_RE.test(s);
/** Opening this link is NOT proof of payment; settlements need manual confirmation. */
export function buildUpiUri(p: { pa: string; pn: string; amountMinor: number; note?: string; currency?: string }): string {
  if (!isValidUpiId(p.pa)) throw new Error("Invalid UPI ID");
  if (!Number.isSafeInteger(p.amountMinor) || p.amountMinor <= 0) throw new Error("Amount must be a positive integer of minor units");
  if ((p.currency ?? "INR") !== "INR") throw new Error("UPI supports INR only");
  const q = [`pa=${encodeURIComponent(p.pa)}`, `pn=${encodeURIComponent(clip(p.pn, 50))}`,
    `am=${minorToDecimalString(p.amountMinor)}`, "cu=INR"];
  if (p.note) q.push(`tn=${encodeURIComponent(clip(p.note, 80))}`);
  return `upi://pay?${q.join("&")}`;
}
