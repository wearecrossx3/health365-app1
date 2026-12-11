import { NextRequest, NextResponse } from "next/server";
import { adminFromRequest, denied } from "@/lib/adminGuard";
import { decidePayout } from "@/lib/payouts";
import { addNotice } from "@/lib/dietitianNotices";

export const dynamic = "force-dynamic";

// Owner marks a dietitian's payout request as paid (with the UPI / bank reference) or rejects it.
export async function POST(req: NextRequest) {
  const session = await adminFromRequest(req, "dashboard");
  if (!session) return denied();
  const b = await req.json().catch(() => ({}));
  const decision = b?.decision === "paid" ? "paid" : b?.decision === "rejected" ? "rejected" : null;
  if (!decision) return NextResponse.json({ error: "Unknown decision." }, { status: 400 });
  if (decision === "rejected" && !String(b.note || "").trim()) return NextResponse.json({ error: "Please write a reason." }, { status: 400 });
  const p = await decidePayout(String(b.id || ""), session.name || session.email, { decision, paidAmount: b.paidAmount, ref: b.ref, note: b.note });
  if (!p) return NextResponse.json({ error: "This request was already handled or not found." }, { status: 404 });
  await addNotice(p.dietitianId, decision === "paid"
    ? { title: "💰 Payout sent", body: `We've sent ₹${(p.paidAmount || 0).toLocaleString("en-IN")} for ${p.consultIds.length} consultation${p.consultIds.length > 1 ? "s" : ""}${p.ref ? ` (reference ${p.ref})` : ""}.${p.note ? "\n\n" + p.note : ""}\n\nThank you for your great work! 💚` }
    : { title: "Payout request not approved", body: `${p.note}\n\nThe consultations in this request are available again, so you can ask for a payout once this is sorted.` }).catch(() => {});
  return NextResponse.json({ ok: true, payout: p });
}
