import { requireAdminPage } from "@/lib/adminGuard";
import { listAllDietitianApplications, getUserById, getAppointmentsForDietitian } from "@/lib/kv";
import { threadsForDietitian, getActivity } from "@/lib/consultChat";
import DietitianList, { DtRow } from "./DietitianList";
import { TERMS_VERSION } from "@/lib/dietitianTerms";
import { ratingsFor } from "@/lib/ratings";
import { allTags, TAG_SUGGESTIONS } from "@/lib/dtTags";
import TagEditor from "./TagEditor";
import { RulesEditor, AvailEditor } from "./RoutingEditor";
import { getAvail, getRules, dtLoads } from "@/lib/dtRouting";

export const dynamic = "force-dynamic";

// Every joined dietitian in one list: tap a row to see contact details,
// profile, bookings, money and recent activity.
export default async function DietitiansPage() {
  await requireAdminPage("dashboard");
  const ist = new Date(Date.now() + 5.5 * 3600e3);
  const today = ist.toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const apps = await listAllDietitianApplications();
  const [tags, avail, rules, loads] = await Promise.all([allTags().catch(() => ({} as Record<string, string[]>)), getAvail().catch(() => ({} as Awaited<ReturnType<typeof getAvail>>)), getRules(), dtLoads().catch(() => ({} as Awaited<ReturnType<typeof dtLoads>>))]);

  const rows: DtRow[] = await Promise.all(
    apps.map(async (d) => {
      const [user, appts, threads, activity, rating] = await Promise.all([
        getUserById(d.userId).catch(() => null),
        getAppointmentsForDietitian(d.id).catch(() => []),
        threadsForDietitian(d.id).catch(() => []),
        getActivity(d.id).catch(() => []),
        ratingsFor(d.id).catch(() => ({ avg: 0, count: 0, recent: [] })),
      ]);
      const booked = appts.filter((a) => a.status === "booked");
      const fee = Number(String(d.fee || "").replace(/[^\d.]/g, "")) || 0;
      const monthCount = booked.filter((a) => a.date.startsWith(month)).length;
      return {
        id: d.id,
        name: d.name,
        email: d.email,
        userId: user ? user.id : "",
        loginEmail: user?.email || "",
        phone: user?.phone || d.phone || "",
        status: d.status,
        portal: d.portal !== false,
        qualification: d.qualification,
        experienceYears: d.experienceYears,
        specializations: d.specializations || [],
        languages: d.languages || [],
        location: d.location,
        fee,
        feeText: d.fee,
        about: d.about,
        joinedAt: d.createdAt,
        termsAt: d.termsAcceptedAt || "",
        termsOk: d.termsVersion === TERMS_VERSION,
        photoUrl: d.photoUrl || "",
        pending: d.pendingChanges || null,
        total: booked.length,
        thisMonth: monthCount,
        clients: new Set(booked.map((a) => a.userId)).size,
        cancelled: appts.filter((a) => a.status === "cancelled").length,
        waiting: threads.filter((t) => t.unread).length,
        plansSent: activity.filter((x) => /plan/i.test(x.what)).length,
        lastActive: activity[0]?.at || 0,
        activity: activity.slice(0, 6),
        rating: { avg: rating.avg, count: rating.count, recent: rating.recent.slice(0, 5).map((x) => ({ stars: x.stars, comment: x.comment, client: x.client, at: x.at })) },
        upcoming: booked
          .filter((a) => a.date >= today)
          .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
          .slice(0, 5)
          .map((a) => ({ date: a.date, time: a.time, client: a.userName })),
      };
    })
  );
  rows.sort((a, b) => ({ pending: 0, approved: 1, rejected: 2 }[a.status] - { pending: 0, approved: 1, rejected: 2 }[b.status]) || b.joinedAt.localeCompare(a.joinedAt));

  return (
    <main style={{ minHeight: "70vh", background: "var(--paper)", padding: "40px 20px" }}>
      <div className="wrap" style={{ maxWidth: 980, padding: 0 }}>
        <span className="eyebrow">Admin</span>
        <h1 style={{ fontSize: "1.9rem" }}>Dietitians</h1>
        <p style={{ marginTop: 8, color: "var(--ink-soft)", fontSize: ".92rem", maxWidth: 680 }}>
          Everyone who joined or applied. Tap a dietitian to see their phone, profile, bookings and what they did recently.
        </p>
        <div className="panel" style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 10 }}>
          <RulesEditor serious={rules.serious} words={rules.words} />
          <b style={{ fontSize: ".98rem", marginTop: 12 }}>🏷️ Tags and new bookings</b>
          <small style={{ color: "var(--ink-soft)" }}>Up to 3 tags per dietitian (the first shows in gold with a ★). Pause a dietitian, or set the most active clients they can take; when paused or full they aren&apos;t offered to new clients. Dt. Astha is always available.</small>
          <TagEditor id="dr-astha" name="Dt. Astha (Lead)" initial={tags["dr-astha"] || []} suggestions={TAG_SUGGESTIONS} />
          {rows.filter((r) => r.status === "approved").map((r) => (
            <div key={r.id}>
              <TagEditor id={r.id} name={r.name} initial={tags[r.id] || []} suggestions={TAG_SUGGESTIONS} />
              <div style={{ padding: "0 0 8px 176px" }}><AvailEditor id={r.id} paused={!!avail[r.id]?.paused} max={avail[r.id]?.max || 0} week={loads[r.id]?.week || 0} active={loads[r.id]?.active || 0} /></div>
            </div>
          ))}
        </div>
        <DietitianList rows={rows} />
      </div>
    </main>
  );
}
