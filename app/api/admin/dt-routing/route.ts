import { NextRequest, NextResponse } from "next/server";
import { adminFromRequest, denied } from "@/lib/adminGuard";
import { setAvail, setRules } from "@/lib/dtRouting";
import { setJSON } from "@/lib/kv";

export const dynamic = "force-dynamic";

// Admin › Dietitians: pause / cap a dietitian's new bookings, and which illnesses go only to the Lead Dietitian.
export async function POST(req: NextRequest) {
  if (!(await adminFromRequest(req, "dashboard"))) return denied();
  const b = await req.json().catch(() => ({}));
  if (b?.action === "avail") {
    const id = String(b.id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
    if (!id) return NextResponse.json({ error: "Missing dietitian." }, { status: 400 });
    await setAvail(id, { paused: !!b.paused, max: Number(b.max) || 0 });
    await setJSON("dt_loads", { at: 0, v: {} }).catch(() => {});
    return NextResponse.json({ ok: true });
  }
  if (b?.action === "rules") return NextResponse.json({ ok: true, rules: await setRules({ serious: b.serious, words: String(b.words || "").split(",") }) });
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
