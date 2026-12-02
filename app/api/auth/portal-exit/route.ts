import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE_NAME } from "@/lib/session";
import { hostBase } from "@/lib/site";

// Used by the app when someone signs in as a normal user on a phone that was
// signed in to the dietitian portal: ends the portal session on this phone so
// the app stops opening the portal on every start.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const base = hostBase(req.headers.get("x-forwarded-host") || req.headers.get("host"), req.nextUrl.protocol.replace(":", "") || "https");
  const res = NextResponse.redirect(`${base}/admin/login?bye=1`);
  res.cookies.set(ADMIN_SESSION_COOKIE_NAME, "", { path: "/", maxAge: 0 });
  return res;
}
