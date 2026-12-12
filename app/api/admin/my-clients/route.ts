import { NextRequest, NextResponse } from "next/server";
import { dietitianFromRequest } from "@/lib/dietitianGuard";
import { threadsForDietitian } from "@/lib/consultChat";
import { getConsultationsForUser, getDietitianApplicationById, getSiteContent } from "@/lib/kv";
import { TERMS_VERSION } from "@/lib/dietitianTerms";
import { OWN_DT } from "@/lib/portal";
import { listNotices } from "@/lib/dietitianNotices";
import { dietitianInfo } from "@/lib/portal";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await dietitianFromRequest(req);
  if (!me) return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  const [rows, d, appl] = await Promise.all([
    threadsForDietitian(me.dietitianId),
    dietitianInfo(me.dietitianId),
    me.dietitianId === OWN_DT ? Promise.resolve(null) : getDietitianApplicationById(me.dietitianId),
  ]);
  // Joined dietitians must accept the current terms before they can work.
  const termsNeeded = !me.viewOnly && !!appl && appl.termsVersion !== TERMS_VERSION;
  const notices = (await listNotices(me.dietitianId).catch(() => [])).filter((n) => !n.seen).slice(0, 5);
  // A short profile line per client (goal, conditions, food) for the cards — never contact details.
  const byUser = new Map<string, { goal: string; conditions: string[]; diet: string }>();
  await Promise.all([...new Set(rows.map((r) => r.userId))].map(async (uid) => {
    const c = (await getConsultationsForUser(uid).catch(() => [])).sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt))[0];
    if (c) byUser.set(uid, { goal: c.goal || "", conditions: c.conditions || [], diet: c.dietType || "" });
  }));
  const threads = rows.map(({ userId, ...t }) => ({ ...t, profile: byUser.get(userId) || null }));
  const fee = d.fee || 0;
  const month = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7);
  const booked = rows.filter((t) => t.status === "booked");
  return NextResponse.json({
    me: { name: d.name, fee, photoUrl: appl?.photoUrl || (me.dietitianId === OWN_DT ? (await getSiteContent().catch(() => null))?.asthaPhotoUrl || "" : "") },
    termsNeeded,
    viewOnly: !!me.viewOnly,
    notices,
    threads,
    earnings: { fee, thisMonth: booked.filter((t) => t.date.startsWith(month)).length, total: booked.length },
  });
}
