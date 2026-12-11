import { NextRequest, NextResponse } from "next/server";
import { dietitianFromRequest } from "@/lib/dietitianGuard";
import { dietitianInfo } from "@/lib/portal";
import { getPayTo, setPayTo, cleanPayTo, payoutsFor, unpaidConsults, requestPayout, share, PLATFORM_FEE } from "@/lib/payouts";
import { sendPushToAdmins } from "@/lib/push";

export const dynamic = "force-dynamic";

// Dietitian portal › Payouts: what they can ask for, their UPI / bank details, and past payouts.
export async function GET(req: NextRequest) {
  const me = await dietitianFromRequest(req);
  if (!me) return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  const [d, payTo, history, list] = await Promise.all([dietitianInfo(me.dietitianId), getPayTo(me.dietitianId), payoutsFor(me.dietitianId), unpaidConsults(me.dietitianId)]);
  const perConsult = share(d.fee);
  return NextResponse.json({
    fee: d.fee, perConsult, platformFee: Math.round(PLATFORM_FEE * 100),
    available: { count: list.length, amount: perConsult * list.length },
    pending: history.find((p) => p.status === "requested") || null,
    payTo, history: history.slice(0, 20).map(({ consultIds, ...p }) => ({ ...p, count: consultIds.length })),
  });
}

export async function POST(req: NextRequest) {
  const me = await dietitianFromRequest(req);
  if (!me) return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  if (b?.action === "details") {
    const p = cleanPayTo(b.payTo);
    if (!p) return NextResponse.json({ error: b?.payTo?.method === "bank" ? "Please check the account name, account number and IFSC." : "Please enter a valid UPI ID, like name@okaxis." }, { status: 400 });
    await setPayTo(me.dietitianId, p);
    return NextResponse.json({ ok: true, payTo: p });
  }
  if (b?.action === "request") {
    const d = await dietitianInfo(me.dietitianId);
    const r = await requestPayout(me.dietitianId, d.name, d.fee);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    await sendPushToAdmins({ title: "🏦 Payout request", body: `${d.name} asked for ₹${r.payout.amount.toLocaleString("en-IN")} (${r.payout.consultIds.length} consultation${r.payout.consultIds.length > 1 ? "s" : ""})`, url: "/admin/payouts" }).catch(() => {});
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
