import { getJSON, setJSON, listApprovedDietitians, getAppointmentsForDietitian } from "./kv";

// Who gets a new consultation.
// - Serious illnesses go only to the Lead Dietitian (Dt. Astha).
// - Otherwise the client sees Dt. Astha plus one other dietitian chosen fairly
//   (matches their condition / language, and has had the fewest bookings lately).
// - Dt. Astha is never paused or capped. Other dietitians can be paused or capped in Admin › Dietitians.
export const LEAD_ID = "dr-astha";

export type DtAvail = { paused?: boolean; max?: number };
export type DtRules = { serious: string[]; words: string[] };
export const DEFAULT_RULES: DtRules = {
  serious: ["oncology"],
  words: ["cancer", "tumour", "tumor", "chemo", "kidney", "dialysis", "liver", "cirrhosis", "heart", "cardiac", "stroke", "transplant"],
};

export async function getAvail(): Promise<Record<string, DtAvail>> { return (await getJSON<Record<string, DtAvail>>("dt_avail").catch(() => null)) || {}; }
export async function setAvail(id: string, a: DtAvail) {
  if (id === LEAD_ID) return;
  const all = await getAvail();
  all[id] = { paused: !!a.paused, max: Math.max(0, Math.min(500, Math.round(Number(a.max) || 0))) || undefined };
  await setJSON("dt_avail", all);
}
export async function getRules(): Promise<DtRules> {
  const r = await getJSON<DtRules>("dt_rules").catch(() => null);
  return r ? { serious: r.serious || [], words: r.words || [] } : DEFAULT_RULES;
}
export async function setRules(r: Partial<DtRules>) {
  const clean = {
    serious: (Array.isArray(r.serious) ? r.serious : []).map(String).filter((x) => /^[a-z]{2,20}$/.test(x)).slice(0, 20),
    words: (Array.isArray(r.words) ? r.words : []).map((w) => String(w).toLowerCase().trim().slice(0, 30)).filter(Boolean).slice(0, 40),
  };
  await setJSON("dt_rules", clean);
  return clean;
}

/** Bookings in the last 7 days and active clients (booked, from 30 days ago onward) per dietitian. Cached 10 minutes. */
export async function dtLoads(): Promise<Record<string, { week: number; active: number }>> {
  const c = await getJSON<{ at: number; v: Record<string, { week: number; active: number }> }>("dt_loads").catch(() => null);
  if (c && Date.now() - c.at < 10 * 60 * 1000) return c.v;
  const ist = (ms: number) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);
  const weekAgo = Date.now() - 7 * 864e5, from = ist(Date.now() - 30 * 864e5);
  const v: Record<string, { week: number; active: number }> = {};
  const dts = await listApprovedDietitians().catch(() => []);
  await Promise.all(dts.map(async (d) => {
    const appts = (await getAppointmentsForDietitian(d.id).catch(() => [])).filter((a) => a.status === "booked");
    v[d.id] = { week: appts.filter((a) => new Date(a.createdAt).getTime() > weekAgo).length, active: appts.filter((a) => a.date >= from).length };
  }));
  await setJSON("dt_loads", { at: Date.now(), v }).catch(() => {});
  return v;
}
