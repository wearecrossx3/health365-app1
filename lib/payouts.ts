import { getJSON, setJSON, getAppointmentsForDietitian } from "./kv";
import { planAllowed } from "./consultChat";

// Dietitian payouts. Per the dietitian terms, Health365 keeps 15% of every
// consultation and pays the rest to the dietitian. A dietitian asks for a
// payout from their portal; the owner pays it (UPI / bank) and marks it paid
// in Admin › Payouts. Each consultation can be in only one payout.
export const PLATFORM_FEE = 0.15;

export type PayTo = { method: "upi" | "bank"; upi?: string; accName?: string; accNo?: string; ifsc?: string; bank?: string };
export type Payout = {
  id: string; dietitianId: string; dietitianName: string;
  consultIds: string[]; fee: number; perConsult: number; amount: number;
  payTo: PayTo; status: "requested" | "paid" | "rejected";
  createdAt: string; doneAt?: string; doneBy?: string;
  paidAmount?: number; ref?: string; note?: string;
};

const ALL = "payouts";
const payToKey = (id: string) => `dt_payto:${id}`;

export async function listPayouts(): Promise<Payout[]> { return (await getJSON<Payout[]>(ALL)) || []; }
async function savePayouts(all: Payout[]) { await setJSON(ALL, all.slice(0, 2000)); }
export async function payoutsFor(dietitianId: string) { return (await listPayouts()).filter((p) => p.dietitianId === dietitianId); }

export async function getPayTo(dietitianId: string): Promise<PayTo | null> { return getJSON<PayTo>(payToKey(dietitianId)); }
export async function setPayTo(dietitianId: string, p: PayTo) { await setJSON(payToKey(dietitianId), p); }

export function cleanPayTo(b: unknown): PayTo | null {
  const o = (b || {}) as Record<string, unknown>;
  const s = (k: string, n = 60) => String(o[k] ?? "").trim().slice(0, n);
  if (o.method === "upi") {
    const upi = s("upi").replace(/\s/g, "");
    return /^[\w.\-]{2,}@[a-zA-Z][\w.\-]{1,}$/.test(upi) ? { method: "upi", upi } : null;
  }
  if (o.method === "bank") {
    const accNo = s("accNo", 24).replace(/\s/g, ""), ifsc = s("ifsc", 11).toUpperCase(), accName = s("accName", 80), bank = s("bank", 60);
    return accName && /^\d{6,20}$/.test(accNo) && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc) ? { method: "bank", accName, accNo, ifsc, bank } : null;
  }
  return null;
}

// Given free by the owner, or no fee at all: nothing to share. (A 100% coupon still counts — the terms say the share is on the fee you set.)
const unpaidFree = (reason?: string) => reason === "Free consultation" || reason === "No fee set";
const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

/** Paid consultations (date reached) that aren't in a payout yet. */
export async function unpaidConsults(dietitianId: string, all?: Payout[]) {
  const used = new Set((all || (await listPayouts())).filter((p) => p.dietitianId === dietitianId && p.status !== "rejected").flatMap((p) => p.consultIds));
  const t = todayIST();
  return (await getAppointmentsForDietitian(dietitianId).catch(() => []))
    .filter((a) => a.status === "booked" && planAllowed(a) && !unpaidFree(a.free?.reason) && a.date <= t && !used.has(a.id));
}

export const share = (fee: number) => Math.round((fee || 0) * (1 - PLATFORM_FEE));

export async function requestPayout(dietitianId: string, dietitianName: string, fee: number): Promise<{ ok: true; payout: Payout } | { error: string }> {
  const all = await listPayouts();
  if (all.some((p) => p.dietitianId === dietitianId && p.status === "requested")) return { error: "You already have a payout request waiting. We'll pay it soon." };
  const payTo = await getPayTo(dietitianId);
  if (!payTo) return { error: "Add your UPI ID or bank details first." };
  if (!fee) return { error: "Your consultation fee isn't set yet. Please contact the Health365 team." };
  const list = await unpaidConsults(dietitianId, all);
  if (!list.length) return { error: "No completed paid consultations to pay out yet." };
  const perConsult = share(fee);
  const payout: Payout = {
    id: "po_" + Math.random().toString(36).slice(2, 10), dietitianId, dietitianName,
    consultIds: list.map((a) => a.id), fee, perConsult, amount: perConsult * list.length,
    payTo, status: "requested", createdAt: new Date().toISOString(),
  };
  all.unshift(payout); await savePayouts(all);
  return { ok: true, payout };
}

export async function decidePayout(id: string, by: string, d: { decision: "paid" | "rejected"; paidAmount?: number; ref?: string; note?: string }): Promise<Payout | null> {
  const all = await listPayouts();
  const p = all.find((x) => x.id === id);
  if (!p || p.status !== "requested") return null;
  p.status = d.decision; p.doneAt = new Date().toISOString(); p.doneBy = by;
  if (d.decision === "paid") { p.paidAmount = Math.max(0, Math.round(Number(d.paidAmount) || p.amount)); p.ref = String(d.ref || "").trim().slice(0, 60); }
  p.note = String(d.note || "").trim().slice(0, 300) || undefined;
  await savePayouts(all);
  return p;
}
