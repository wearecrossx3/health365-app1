import { NextRequest, NextResponse } from "next/server";
import { adminFromRequest, denied } from "@/lib/adminGuard";
import { listAllAppointments, listApprovedDietitians, getDietitianApplicationById, createOrUpdateDietitianApplication, transferAppointment } from "@/lib/kv";
import { threadsForOwner, getActivity, OWN_DIETITIAN, getAppt, addMessage, logActivity } from "@/lib/consultChat";
import { addNotice } from "@/lib/dietitianNotices";
import { listPayouts } from "@/lib/payouts";
import { getAsthaPortalEmail, setAsthaPortalEmail, dietitianInfo } from "@/lib/portal";

// Owner/team view of every consultation chat with joined dietitians, plus
// each dietitian's portal switch and activity log.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!(await adminFromRequest(req, "users"))) return denied();
  const [appts, dts] = await Promise.all([listAllAppointments(), listApprovedDietitians()]);
  const threads = await threadsForOwner(appts);
  const dietitians = await Promise.all(
    dts.filter((d) => d.id !== OWN_DIETITIAN).map(async (d) => ({ id: d.id, name: d.name, email: d.email, portal: d.portal !== false, activity: await getActivity(d.id) }))
  );
  return NextResponse.json({ threads, dietitians, astha: { email: await getAsthaPortalEmail(), activity: await getActivity(OWN_DIETITIAN) } });
}

export async function POST(req: NextRequest) {
  if (!(await adminFromRequest(req, "users"))) return denied();
  const b = await req.json().catch(() => ({}));
  if (b.action === "asthaEmail") {
    const e = String(b.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
    await setAsthaPortalEmail(e);
    return NextResponse.json({ ok: true, email: e });
  }
  if (b.action === "portal") {
    const d = await getDietitianApplicationById(String(b.dietitianId || ""));
    if (!d) return NextResponse.json({ error: "Not found." }, { status: 404 });
    d.portal = !!b.portal;
    await createOrUpdateDietitianApplication(d);
    return NextResponse.json({ ok: true, portal: d.portal });
  }
  // Move a client's consultation (and its chat history) to another dietitian.
  if (b.action === "transfer") {
    const a = await getAppt(String(b.id || ""));
    const to = String(b.to || "");
    if (!a) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    if (!to || to === a.dietitianId) return NextResponse.json({ error: "Choose a different dietitian." }, { status: 400 });
    const target = to === OWN_DIETITIAN ? { status: "approved" as const } : await getDietitianApplicationById(to).catch(() => null);
    if (!target || target.status !== "approved") return NextResponse.json({ error: "That dietitian isn't approved." }, { status: 400 });
    if ((await listPayouts()).some((p) => p.status !== "rejected" && p.consultIds.includes(a.id))) return NextResponse.json({ error: "This consultation is already in a payout for the current dietitian, so it can't be moved." }, { status: 400 });
    const from = { id: a.dietitianId, name: a.dietitianName };
    const toName = (await dietitianInfo(to)).name;
    const moved = await transferAppointment(a.id, to, toName);
    if (!moved) return NextResponse.json({ error: "Couldn't move it. Please try again." }, { status: 500 });
    const client = a.userName.split(" ")[0] || "the client";
    const why = String(b.note || "").trim().slice(0, 300);
    await Promise.all([
      addMessage(a.id, "team", `🔄 This consultation is now with ${toName}. Your chat history is kept, and ${toName} will continue from here.`).catch(() => {}),
      addNotice(to, { title: "New client transferred to you", body: `${a.userName}'s consultation (${a.date}) has been moved to you by the Health365 team. The full chat history is in Chats — please message them soon.${why ? "\n\nNote: " + why : ""}` }).catch(() => {}),
      from.id !== OWN_DIETITIAN ? addNotice(from.id, { title: "Consultation moved", body: `${client}'s consultation (${a.date}) has been moved to another Health365 dietitian. You don't need to do anything.` }).catch(() => {}) : Promise.resolve(),
      logActivity(to, `Client ${client} transferred in from ${from.name}`).catch(() => {}),
      logActivity(from.id, `Client ${client} transferred out to ${toName}`).catch(() => {}),
    ]);
    return NextResponse.json({ ok: true, dietitianId: to, dietitianName: toName });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
