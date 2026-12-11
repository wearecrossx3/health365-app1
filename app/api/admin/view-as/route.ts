import { NextRequest, NextResponse } from "next/server";
import { verifySessionCookieValue, ADMIN_SESSION_COOKIE_NAME } from "@/lib/session";
import { getAdminAccess } from "@/lib/admin";
import { getDietitianApplicationById } from "@/lib/kv";
import { OWN_DT, VIEW_AS_COOKIE } from "@/lib/portal";

export const dynamic = "force-dynamic";

// POST { id } → the owner opens that dietitian's portal, view only (2 hours). { id: "" } → stop.
export async function POST(req: NextRequest) {
  const session = verifySessionCookieValue(req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value);
  const access = await getAdminAccess(session);
  if (!session || !access.isSuperAdmin) return NextResponse.json({ error: "Only the owner can do this." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const id = String(b?.id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
  const res = NextResponse.json({ ok: true });
  if (!id) { res.cookies.set(VIEW_AS_COOKIE, "", { path: "/", maxAge: 0 }); return res; }
  if (id !== OWN_DT && !(await getDietitianApplicationById(id).catch(() => null))) return NextResponse.json({ error: "Dietitian not found." }, { status: 404 });
  res.cookies.set(VIEW_AS_COOKIE, id, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 2 * 3600 });
  return res;
}
