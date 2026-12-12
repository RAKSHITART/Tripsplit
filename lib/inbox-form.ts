import { parseMinor } from "@/src/lib/money";
import { CATEGORIES } from "@/lib/expense-form";
import { todayIn } from "@/lib/dates";
export type DraftParsed = { title: string; amount_minor: number | null; category: string; spent_on: string; note: string | null; intended: "shared" | "private" };
export function parseDraftForm(fd: FormData): { ok: true; value: DraftParsed } | { ok: false; error: string } {
  const g = (k: string) => String(fd.get(k) ?? "").trim();
  const title = g("title"); if (!title || title.length > 200) return { ok: false, error: "Enter what it was for (up to 200 characters)." };
  let amount_minor: number | null = null;
  if (g("amount")) { try { amount_minor = parseMinor(g("amount")); } catch { return { ok: false, error: "The amount must be a number greater than zero, like 150 or 150.50 (or leave it blank for now)." }; } }
  const category = g("category") || "other"; if (!(CATEGORIES as readonly string[]).includes(category)) return { ok: false, error: "Choose a category." };
  const spent_on = g("date") || todayIn(); if (!/^\d{4}-\d{2}-\d{2}$/.test(spent_on) || Number.isNaN(Date.parse(spent_on))) return { ok: false, error: "Choose a valid date." };
  const note = g("note"); if (note.length > 2000) return { ok: false, error: "The note is too long (max 2000 characters)." };
  const intended = g("intended") === "private" ? "private" : "shared";
  return { ok: true, value: { title, amount_minor, category, spent_on, note: note || null, intended } };
}
