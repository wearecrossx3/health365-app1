import { NextRequest, NextResponse } from "next/server";
import { adminFromRequest, denied } from "@/lib/adminGuard";
import { setTags } from "@/lib/dtTags";

export const dynamic = "force-dynamic";

// Admin › Dietitians › Tags: save one dietitian's tags.
export async function POST(req: NextRequest) {
  if (!(await adminFromRequest(req, "dashboard"))) return denied();
  const b = await req.json().catch(() => ({}));
  const id = String(b?.id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
  if (!id) return NextResponse.json({ error: "Missing dietitian." }, { status: 400 });
  return NextResponse.json({ ok: true, tags: await setTags(id, b?.tags) });
}
