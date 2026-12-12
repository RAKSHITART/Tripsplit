export type FormState = { error: string | null; values: Record<string, string>; warning?: string[]; notice?: string };
/** Text fields only (never files). Returned to the same user's browser so the form keeps what they typed; never put in a URL. */
export const snapshot = (fd: FormData): Record<string, string> => {
  const o: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") o[k] = v;
  return o;
};
