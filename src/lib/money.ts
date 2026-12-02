/** All authoritative money is integer minor units (paise). No floats. */
export function parseMinor(input: string, decimals = 2): number {
  const s = input.trim();
  if (!new RegExp(`^\\d{1,12}(\\.\\d{1,${decimals}})?$`).test(s)) throw new Error("Invalid amount");
  const [i = "", f = ""] = s.split(".");
  const v = Number(i + f.padEnd(decimals, "0"));
  if (!Number.isSafeInteger(v) || v <= 0) throw new Error("Amount must be positive");
  return v;
}
export function minorToDecimalString(minor: number, decimals = 2): string {
  if (!Number.isSafeInteger(minor) || minor < 0) throw new Error("Invalid minor amount");
  const s = String(minor).padStart(decimals + 1, "0");
  return `${s.slice(0, -decimals)}.${s.slice(-decimals)}`;
}
/** Display only; never feed back into calculations. */
export function formatMinor(minor: number, currency = "INR", decimals = 2): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(minor / 10 ** decimals);
}
