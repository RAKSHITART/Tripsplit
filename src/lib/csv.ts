/** Neutralises CSV/Excel formula injection by prefixing risky text cells with an apostrophe. */
export function csvText(v: unknown): string {
  let s = String(v ?? "");
  if (/^\s*[=+\-@]|^[\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csvRow = (cells: (string | number)[]) =>
  cells.map(c => (typeof c === "number" ? String(c) : csvText(c))).join(",");
