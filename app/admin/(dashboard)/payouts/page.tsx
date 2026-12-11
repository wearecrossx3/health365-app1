import { requireAdminPage } from "@/lib/adminGuard";
import { listPayouts, PLATFORM_FEE } from "@/lib/payouts";
import PayoutList from "./PayoutList";

export const dynamic = "force-dynamic";

// Dietitians ask for their share from their portal; the owner pays and marks it here.
export default async function PayoutsPage() {
  await requireAdminPage("dashboard");
  const all = await listPayouts();
  return (
    <main style={{ minHeight: "70vh", background: "var(--paper)", padding: "40px 20px" }}>
      <div className="wrap" style={{ maxWidth: 980, padding: 0 }}>
        <span className="eyebrow">Admin</span>
        <h1 style={{ fontSize: "1.9rem" }}>Dietitian Payouts</h1>
        <p style={{ marginTop: 8, color: "var(--ink-soft)", fontSize: ".92rem", maxWidth: 720 }}>
          Dietitians ask for a payout from their portal. The amount is their share ({100 - Math.round(PLATFORM_FEE * 100)}% of their fee) for every completed, paid consultation not paid before. Pay it to their UPI ID or bank account, then tap <b>Mark as paid</b> with the reference number. The dietitian gets a message in their portal.
        </p>
        <PayoutList rows={all.map(({ consultIds, ...p }) => ({ ...p, count: consultIds.length }))} />
      </div>
    </main>
  );
}
