import { parseMinor } from "@/src/lib/money";
export const CATEGORIES = ["food", "transport", "accommodation", "shopping", "activities", "groceries", "fuel", "other"] as const;
export type Method = "equal" | "exact" | "percentage" | "weight";
export type Parsed = { title: string; amountMinor: number; category: string; method: Method; payer: string; spentAt: string; notes: string | null; parts: { user_id: string; value?: number }[] };
const fail = (error: string) => ({ ok: false as const, error });
/** Friendly first-line validation. The database re-validates everything and is the real authority. */
export function parseExpenseForm(fd: FormData, memberIds: string[]): { ok: true; value: Parsed } | { ok: false; error: string } {
  const g = (k: string) => String(fd.get(k) ?? "").trim();
  const title = g("title"); if (!title || title.length > 200) return fail("Enter a title (up to 200 characters).");
  let amountMinor: number;
  try { amountMinor = parseMinor(g("amount")); } catch { return fail("Enter a valid amount greater than zero, like 450 or 450.50."); }
  const category = g("category"); if (!(CATEGORIES as readonly string[]).includes(category)) return fail("Choose a category.");
  const method = g("method") as Method; if (!["equal", "exact", "percentage", "weight"].includes(method)) return fail("Choose how to split the expense.");
  const payer = g("payer"); if (!memberIds.includes(payer)) return fail("Choose who paid.");
  const date = g("date"); if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return fail("Choose a valid date.");
  const notes = g("notes"); if (notes.length > 2000) return fail("Notes are too long (max 2000 characters).");
  const parts: Parsed["parts"] = [];
  for (const id of memberIds) {
    if (fd.get("in_" + id) == null) continue;
    const raw = g("v_" + id);
    if (method === "equal") { parts.push({ user_id: id }); continue; }
    if (method === "exact") { try { parts.push({ user_id: id, value: parseMinor(raw) }); } catch { return fail("Enter each selected person's exact share as an amount, or untick them."); } continue; }
    if (method === "percentage") {
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw)) return fail("Enter each selected person's percentage (up to 2 decimals), or untick them.");
      const [i = "", f = ""] = raw.split("."); const bp = Number(i + f.padEnd(2, "0"));
      if (bp <= 0) return fail("A percentage must be greater than 0. Untick people who do not share the cost.");
      parts.push({ user_id: id, value: bp }); continue;
    }
    if (!/^\d{1,4}$/.test(raw) || Number(raw) < 1 || Number(raw) > 1000) return fail("Enter a weight from 1 to 1000 for each selected person.");
    parts.push({ user_id: id, value: Number(raw) });
  }
  if (parts.length === 0) return fail("Select at least one person who shares this expense.");
  return { ok: true, value: { title, amountMinor, category, method, payer, spentAt: `${date}T12:00:00Z`, notes: notes || null, parts } };
}
