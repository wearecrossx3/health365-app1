import { NextRequest } from "next/server";
import { verifySessionCookieValue, ADMIN_SESSION_COOKIE_NAME, SessionPayload } from "./session";
import { portalDietitian, viewAsDietitian, VIEW_AS_COOKIE } from "./portal";

// Dietitian portal requests: a joined dietitian's own login, or the login set for Dt. Astha.
// The owner can also look at a dietitian's portal ("view as"): read only, nothing can be changed or sent.
export async function dietitianFromRequest(req: NextRequest): Promise<{ session: SessionPayload; dietitianId: string; viewOnly?: boolean } | null> {
  const session = verifySessionCookieValue(req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value);
  const va = await viewAsDietitian(session, req.cookies.get(VIEW_AS_COOKIE)?.value);
  if (session && va) return req.method === "GET" ? { session, dietitianId: va.id, viewOnly: true } : null;
  const dietitianId = await portalDietitian(session);
  if (!session || !dietitianId) return null;
  return { session, dietitianId };
}
