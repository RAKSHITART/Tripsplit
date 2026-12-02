import { describe, it, expect } from "vitest";
import { parseExpenseForm } from "../lib/expense-form";
const ids = ["u1", "u2", "u3"];
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) if (v !== undefined) f.set(k, v); return f; };
const base = { title: "Dinner", amount: "450.50", category: "food", method: "equal", payer: "u1", date: "2026-10-24", in_u1: "on", in_u2: "on" };
describe("parseExpenseForm", () => {
  it("equal: only ticked people are participants; amount becomes minor units", () => {
    const r = parseExpenseForm(fd(base), ids); expect(r.ok).toBe(true);
    if (r.ok) { expect(r.value.amountMinor).toBe(45050); expect(r.value.parts).toEqual([{ user_id: "u1" }, { user_id: "u2" }]); expect(r.value.spentAt).toBe("2026-10-24T12:00:00Z"); }
  });
  it("exact / percentage / weight values are converted to minor units, basis points, integers", () => {
    const e = parseExpenseForm(fd({ ...base, method: "exact", v_u1: "100.50", v_u2: "350" }), ids);
    const p = parseExpenseForm(fd({ ...base, method: "percentage", v_u1: "33.33", v_u2: "66.67" }), ids);
    const w = parseExpenseForm(fd({ ...base, method: "weight", v_u1: "2", v_u2: "1" }), ids);
    expect(e.ok && e.value.parts).toEqual([{ user_id: "u1", value: 10050 }, { user_id: "u2", value: 35000 }]);
    expect(p.ok && p.value.parts).toEqual([{ user_id: "u1", value: 3333 }, { user_id: "u2", value: 6667 }]);
    expect(w.ok && w.value.parts).toEqual([{ user_id: "u1", value: 2 }, { user_id: "u2", value: 1 }]);
  });
  it("rejects bad input with a readable message", () => {
    const bad = (o: Record<string, string>) => { const r = parseExpenseForm(fd(o), ids); expect(r.ok).toBe(false); };
    bad({ ...base, amount: "0" }); bad({ ...base, amount: "12.345" }); bad({ ...base, amount: "abc" }); bad({ ...base, title: " " });
    bad({ ...base, payer: "stranger" }); bad({ ...base, category: "weapons" }); bad({ ...base, method: "magic" }); bad({ ...base, date: "24/10/2026" });
    bad({ ...base, in_u1: undefined as unknown as string, in_u2: undefined as unknown as string });
    bad({ ...base, method: "exact", v_u1: "10" }); bad({ ...base, method: "percentage", v_u1: "0", v_u2: "100" }); bad({ ...base, method: "weight", v_u1: "0", v_u2: "1" });
    bad({ ...base, in_stranger: "on", in_u1: undefined as unknown as string, in_u2: undefined as unknown as string });   // non-members are ignored -> nobody selected
  });
});
