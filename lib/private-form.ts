import { parseMinor } from "@/src/lib/money";
import { CATEGORIES } from "@/lib/expense-form";
export type PrivateParsed = { title: string; amountMinor: number; category: string; spentAt: string; notes: string | null };
export function parsePrivateForm(fd: FormData): { ok: true; value: PrivateParsed } | { ok: false; error: string } {
  const g = (k: string) => String(fd.get(k) ?? "").trim();
  const title = g("title"); if (!title || title.length > 200) return { ok: false, error: "Enter a title (up to 200 characters)." };
  let amountMinor: number;
  try { amountMinor = parseMinor(g("amount")); } catch { return { ok: false, error: "Enter a valid amount greater than zero, like 450 or 450.50." }; }
  const category = g("category"); if (!(CATEGORIES as readonly string[]).includes(category)) return { ok: false, error: "Choose a category." };
  const date = g("date"); if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return { ok: false, error: "Choose a valid date." };
  const notes = g("notes"); if (notes.length > 2000) return { ok: false, error: "Notes are too long (max 2000 characters)." };
  return { ok: true, value: { title, amountMinor, category, spentAt: `${date}T12:00:00Z`, notes: notes || null } };
}
