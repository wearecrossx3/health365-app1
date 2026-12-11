"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import DietitianActionButtons from "../DietitianActionButtons";
import MessageBox, { MB_CSS } from "./MessageBox";
import { feeBelowSuggested } from "@/lib/fee";

// Ready-made WhatsApp message telling a dietitian that Health365 has set their fee to the suggested minimum.
function feeMsg(name: string) {
  const first = (name || "").trim().split(/\s+/)[0] || "there";
  return `Hi ${first}, this is the Health365 team 🌿\n\nThank you for being a part of Health365.\n\nHealth365 keeps a minimum consultation fee of ₹1,000, so we have updated your fee to ₹1,000 per consultation. Clients value expert, personalised guidance, and a fair fee reflects your experience and keeps the quality of consultations high on the platform.\n\nYou don't need to do anything. If you have any questions, just reply here.\n\nThank you!\nTeam Health365`;
}

// Sets the fee to ₹1,000 and opens WhatsApp with the message (the tab is opened first so the browser doesn't block it).
async function setMinFeeAndSend(id: string, name: string, ph: string, done: () => void) {
  const w = ph ? window.open("", "_blank") : null;
  const r = await fetch("/api/admin/dietitians", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "setFee", id, fee: "₹1,000" }) }).catch(() => null);
  if (!r || !r.ok) { if (w) w.close(); alert("Couldn't update the fee. Please try again."); return; }
  if (w) w.location.href = `https://wa.me/91${ph}?text=${encodeURIComponent(feeMsg(name))}`;
  done();
}


export type DtRow = {
  id: string; name: string; email: string; phone: string; userId: string; loginEmail: string;
  rating?: { avg: number; count: number; recent: { stars: number; comment: string; client: string; at: string }[] };
  status: "pending" | "approved" | "rejected"; portal: boolean;
  qualification: string; experienceYears: number; specializations: string[]; languages: string[];
  location: string; fee: number; feeText: string; about: string; joinedAt: string; termsAt: string; termsOk: boolean; photoUrl: string;
  pending: { qualification?: string; experienceYears?: number; fee?: string; at: string } | null;
  total: number; thisMonth: number; clients: number; cancelled: number; waiting: number; plansSent: number;
  lastActive: number; activity: { at: number; what: string }[];
  upcoming: { date: string; time: string; client: string }[];
};

const SHARE = 0.85; // dietitian keeps 85%, Health365 keeps 15%
const rs = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const day = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const joined = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");
const ago = (t: number) => {
  if (!t) return "Never";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};
const digits = (p: string) => p.replace(/\D/g, "").slice(-10);
const STATUS = { approved: ["Approved", "dl-ok"], pending: ["Waiting", "dl-wait"], rejected: ["Rejected", "dl-no"] } as const;

export default function DietitianList({ rows }: { rows: DtRow[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [f, setF] = useState<"all" | DtRow["status"]>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState("");
  const [bulk, setBulk] = useState<"" | "terms" | "all">("");

  const count = (s: DtRow["status"]) => rows.filter((r) => r.status === s).length;
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows
      .filter((r) => f === "all" || r.status === f)
      .filter((r) => !t || [r.name, r.email, r.phone, r.location, ...r.specializations].join(" ").toLowerCase().includes(t));
  }, [rows, q, f]);

  const copy = async (text: string, key: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(""), 1500); } catch {}
  };
  const portal = async (r: DtRow) => {
    setBusy(r.id);
    await fetch("/api/admin/consult-chats", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "portal", dietitianId: r.id, portal: !r.portal }) }).catch(() => null);
    setBusy("");
    router.refresh();
  };

  const decide = async (r: DtRow, decision: "approve" | "reject") => {
    setBusy(r.id);
    await fetch("/api/admin/dietitians", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "changes", id: r.id, decision }) }).catch(() => null);
    setBusy("");
    router.refresh();
  };
  const approved = rows.filter((r) => r.status === "approved");
  const monthFees = approved.reduce((a, r) => a + r.fee * r.thisMonth, 0);

  return (
    <div className="dl">
      <style dangerouslySetInnerHTML={{ __html: CSS + MB_CSS }} />
      <div className="dl-stats">
        <div><small>Approved</small><b>{count("approved")}</b></div>
        <div><small>Waiting for approval</small><b style={{ color: count("pending") ? "var(--terracotta)" : undefined }}>{count("pending")}</b></div>
        <div><small>Consults this month</small><b>{approved.reduce((a, r) => a + r.thisMonth, 0)}</b></div>
        <div><small>Health365 share this month</small><b>{rs(monthFees * (1 - SHARE))}</b></div>
      </div>

      {(() => {
        const noTerms = rows.filter((r) => r.status === "approved" && !r.termsOk);
        const appr = rows.filter((r) => r.status === "approved");
        return (
          <div className="dl-bulk">
            <div className="dl-bulkb">
              <b>Message dietitians</b>
              <button className={bulk === "terms" ? "on" : ""} disabled={!noTerms.length} onClick={() => setBulk(bulk === "terms" ? "" : "terms")}>Not accepted terms ({noTerms.length})</button>
              <button className={bulk === "all" ? "on" : ""} disabled={!appr.length} onClick={() => setBulk(bulk === "all" ? "" : "all")}>All approved ({appr.length})</button>
            </div>
            {bulk && <MessageBox key={bulk} ids={(bulk === "terms" ? noTerms : appr).map((r) => r.id)} onClose={() => setBulk("")} />}
          </div>
        );
      })()}

      <input className="dl-search" placeholder="Search by name, phone, city or speciality" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search dietitians" />
      <div className="dl-chips">
        {([["all", `All ${rows.length}`], ["approved", `Approved ${count("approved")}`], ["pending", `Waiting ${count("pending")}`], ["rejected", `Rejected ${count("rejected")}`]] as const).map(([k, l]) => (
          <button key={k} className={f === k ? "on" : ""} onClick={() => setF(k)}>{l}</button>
        ))}
      </div>

      {list.length === 0 && <p className="dl-empty">{rows.length ? "No dietitian matches this search." : "No dietitians have applied yet."}</p>}

      {list.map((r) => {
        const isOpen = open === r.id;
        const ph = digits(r.phone);
        return (
          <div key={r.id} className={"dl-card" + (isOpen ? " open" : "")}>
            <button className="dl-head" onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen}>
              {r.photoUrl
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={r.photoUrl} alt="" className="dl-av dl-img" />
                : <span className="dl-av">{(r.name || "?")[0].toUpperCase()}</span>}
              <span className="dl-t">
                <b>{r.name}</b>
                <small>{[r.location, r.experienceYears ? `${r.experienceYears} yrs` : "", r.feeText ? `Fee ${r.feeText}${feeBelowSuggested(r.feeText) ? " ⚠️ below ₹1,000" : ""}` : ""].filter(Boolean).join(" · ")}</small>
              </span>
              <span className="dl-right">
                <span className={"dl-pill " + STATUS[r.status][1]}>{STATUS[r.status][0]}</span>
                {r.pending && <span className="dl-pill dl-wait">Change to approve</span>}
                {r.status === "approved" && <small>{r.rating?.count ? `★ ${r.rating.avg} (${r.rating.count}) · ` : ""}{r.total} consult{r.total === 1 ? "" : "s"}{r.waiting ? ` · ${r.waiting} waiting` : ""}</small>}
              </span>
              <span className="dl-chev" aria-hidden>{isOpen ? "▴" : "▾"}</span>
            </button>

            {isOpen && (
              <div className="dl-body">
                {r.pending && (
                  <div className="dl-pend">
                    <b>Wants to change (sent {ago(Date.parse(r.pending.at))})</b>
                    <ul>
                      {r.pending.fee !== undefined && <li>Fee: <s>{r.feeText || "—"}</s> → <b>{r.pending.fee || "(blank)"}</b>{feeBelowSuggested(r.pending.fee) && <span style={{ color: "#B45309" }}> ⚠️ below the suggested ₹1,000</span>}</li>}
                      {r.pending.qualification !== undefined && <li>Qualification: <s>{r.qualification || "—"}</s> → <b>{r.pending.qualification}</b></li>}
                      {r.pending.experienceYears !== undefined && <li>Experience: <s>{r.experienceYears} yrs</s> → <b>{r.pending.experienceYears} yrs</b></li>}
                    </ul>
                    <div className="dl-pbtn">
                      <button className="pill pill-primary" disabled={busy === r.id} onClick={() => decide(r, "approve")} style={{ padding: "8px 16px", fontSize: ".8rem" }}>Approve change</button>
                      <button className="pill pill-outline" disabled={busy === r.id} onClick={() => decide(r, "reject")} style={{ padding: "8px 16px", fontSize: ".8rem" }}>Keep old</button>
                    </div>
                  </div>
                )}
                <h4>Contact</h4>
                <div className="dl-contact">
                  <div className="dl-line"><span>Phone</span><b>{r.phone || "Not added"}</b>
                    {ph && (<span className="dl-acts">
                      <a href={`tel:+91${ph}`}>Call</a>
                      <a href={`https://wa.me/91${ph}`} target="_blank" rel="noopener">WhatsApp</a>
                      <button onClick={() => copy(r.phone, r.id + "p")}>{copied === r.id + "p" ? "Copied" : "Copy"}</button>
                    </span>)}
                  </div>
                  <LoginTools r={r} ph={ph} />
                  <div className="dl-line"><span>Email</span><b>{r.email}</b>
                    <span className="dl-acts"><a href={`mailto:${r.email}`}>Email</a><button onClick={() => copy(r.email, r.id + "e")}>{copied === r.id + "e" ? "Copied" : "Copy"}</button></span>
                  </div>
                </div>

                {(feeBelowSuggested(r.feeText) || feeBelowSuggested(r.pending?.fee)) && (
                  <div style={{ margin: "12px 0 4px", padding: "12px 14px", borderRadius: 12, background: "#FFF7E6", border: "1px solid #F5D9A8" }}>
                    <b style={{ display: "block", fontSize: 14, color: "#8A4B12" }}>⚠️ Fee is below the suggested ₹1,000</b>
                    <small style={{ display: "block", margin: "4px 0 10px", color: "#6B5A45" }}>One tap sets their fee to ₹1,000 and opens WhatsApp with a message telling them.</small>
                    <span className="dl-acts">
                      <button onClick={() => setMinFeeAndSend(r.id, r.name, ph, () => router.refresh())}>{ph ? "Set ₹1,000 & send on WhatsApp" : "Set ₹1,000"}</button>
                      <button onClick={() => copy(feeMsg(r.name), r.id + "fm")}>{copied === r.id + "fm" ? "Copied" : "Copy message"}</button>
                    </span>
                  </div>
                )}
                <h4>Profile</h4>
                <div className="dl-grid">
                  <div><span>Qualification</span><b>{r.qualification || "—"}</b></div>
                  <div><span>Experience</span><b>{r.experienceYears ? `${r.experienceYears} years` : "—"}</b></div>
                  <div><span>City</span><b>{r.location || "—"}</b></div>
                  <div><span>Fee per consult</span><FeeEdit id={r.id} fee={r.feeText} onSaved={() => router.refresh()} /></div>
                  <div><span>Languages</span><b>{r.languages.join(", ") || "—"}</b></div>
                  <div><span>Applied on</span><b>{joined(r.joinedAt)}</b></div>
                  <div><span>Rating</span><b>{r.rating?.count ? `★ ${r.rating.avg} from ${r.rating.count} client${r.rating.count > 1 ? "s" : ""}` : "No ratings yet"}</b></div>
                  {r.rating?.recent?.filter((x) => x.comment).slice(0, 3).map((x, i) => <div key={i}><span>{"★".repeat(x.stars)} {x.client}</span><b style={{ fontWeight: 500 }}>“{x.comment}”</b></div>)}
                  <div><span>Terms</span><b style={{ color: r.termsOk ? undefined : "var(--terracotta)" }}>{r.termsOk ? `Accepted ${joined(r.termsAt)}` : r.termsAt ? "Old version, asked again" : "Not accepted yet"}</b></div>
                </div>
                {r.specializations.length > 0 && <div className="dl-tags">{r.specializations.map((s) => <span key={s}>{s}</span>)}</div>}
                {r.about && <p className="dl-about">{r.about}</p>}

                {r.status === "approved" && (
                  <>
                    <h4>Work</h4>
                    <div className="dl-grid four">
                      <div><span>Total consults</span><b>{r.total}</b></div>
                      <div><span>This month</span><b>{r.thisMonth}</b></div>
                      <div><span>Clients</span><b>{r.clients}</b></div>
                      <div><span>Plans sent</span><b>{r.plansSent}</b></div>
                      <div><span>Waiting for reply</span><b style={{ color: r.waiting ? "var(--terracotta)" : undefined }}>{r.waiting}</b></div>
                      <div><span>Cancelled</span><b>{r.cancelled}</b></div>
                      <div><span>Last active</span><b>{ago(r.lastActive)}</b></div>
                      <div><span>App login</span><b>{r.portal ? "On" : "Off"}</b></div>
                    </div>

                    <h4>Money this month</h4>
                    <div className="dl-money">
                      <div><span>Consult fees</span><b>{rs(r.fee * r.thisMonth)}</b></div>
                      <div><span>Dietitian gets (85%)</span><b>{rs(r.fee * r.thisMonth * SHARE)}</b></div>
                      <div><span>Health365 keeps (15%)</span><b>{rs(r.fee * r.thisMonth * (1 - SHARE))}</b></div>
                    </div>
                    <p className="dl-note">Worked out from their listed fee. Coupons or discounts can make the real amount lower.</p>

                    <h4>Upcoming consults</h4>
                    {r.upcoming.length === 0 ? <p className="dl-empty sm">None booked.</p> : (
                      <ul className="dl-ul">{r.upcoming.map((u, i) => <li key={i}><b>{u.client}</b><span>{day(u.date)} · {u.time}</span></li>)}</ul>
                    )}

                    <h4>Recent activity</h4>
                    {r.activity.length === 0 ? <p className="dl-empty sm">Nothing yet.</p> : (
                      <ul className="dl-ul">{r.activity.map((a, i) => <li key={i}><b>{a.what}</b><span>{ago(a.at)}</span></li>)}</ul>
                    )}
                  </>
                )}

                <h4>Send a message</h4>
                <MessageBox ids={[r.id]} name={r.name} phone={r.phone} />

                <div className="dl-foot">
                  {r.status === "approved" && (
                    <button className="pill pill-outline" disabled={busy === r.id} onClick={() => portal(r)} style={{ padding: "8px 16px", fontSize: ".8rem" }}>
                      {busy === r.id ? "…" : r.portal ? "Turn off app login" : "Turn on app login"}
                    </button>
                  )}
                  <DietitianActionButtons id={r.id} status={r.status} />
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

const CSS = `
.dl{margin-top:22px}
.dl-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.dl-stats div{background:#fff;border-radius:16px;padding:14px 16px;border:1px solid var(--line)}
.dl-stats small{display:block;font-size:.72rem;font-weight:700;color:var(--ink-soft);text-transform:uppercase;letter-spacing:.03em}
.dl-stats b{display:block;font-size:1.5rem;margin-top:4px}
.dl-search{width:100%;margin-top:16px;padding:12px 16px;border-radius:14px;border:1px solid var(--line);background:#fff;font:inherit;font-size:.95rem}
.dl-chips{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 14px}
.dl-chips button{padding:7px 14px;border-radius:99px;border:1px solid var(--line);background:#fff;font-size:.82rem;font-weight:600;cursor:pointer}
.dl-chips button.on{background:var(--teal);border-color:var(--teal);color:#fff}
.dl-empty{color:var(--ink-soft);text-align:center;padding:30px 0}.dl-empty.sm{text-align:left;padding:2px 0;font-size:.88rem}
.dl-card{background:#fff;border:1px solid var(--line);border-radius:18px;margin-bottom:10px;overflow:hidden}
.dl-card.open{border-color:var(--teal)}
.dl-head{display:flex;align-items:center;gap:12px;width:100%;padding:14px 16px;background:none;border:0;text-align:left;cursor:pointer;font:inherit}
.dl-av{width:42px;height:42px;border-radius:50%;background:var(--teal);color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;flex:none}
.dl-t{flex:1;min-width:0}.dl-t b{display:block;font-size:1rem}.dl-t small{display:block;color:var(--ink-soft);font-size:.8rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dl-right{display:flex;flex-direction:column;align-items:flex-end;gap:3px}.dl-right small{font-size:.74rem;color:var(--ink-soft);white-space:nowrap}
.dl-pill{font-size:.72rem;font-weight:700;padding:3px 10px;border-radius:99px;white-space:nowrap}
.dl-ok{background:#E3F1EC;color:var(--teal-deep)}.dl-wait{background:#FCEBDD;color:#A4511F}.dl-no{background:#EEE;color:#666}
.dl-img{object-fit:cover;background:var(--paper)}
.dl-pend{background:#FCEBDD;border-radius:14px;padding:12px 14px;margin-top:14px;font-size:.9rem}
.dl-pend ul{margin:8px 0 0;padding-left:18px;display:flex;flex-direction:column;gap:4px}.dl-pend s{color:var(--ink-soft)}
.dl-pbtn{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.dl-chev{color:var(--ink-soft);font-size:.9rem;width:14px;text-align:center}
.dl-body{padding:4px 16px 16px;border-top:1px solid var(--line)}
.dl-body h4{font-size:.74rem;text-transform:uppercase;letter-spacing:.05em;color:var(--ink-soft);margin:16px 0 8px}
.dl-contact{display:flex;flex-direction:column;gap:8px}
.dl-line{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:var(--paper);border-radius:12px;padding:10px 12px}
.dl-line>span:first-child{font-size:.78rem;color:var(--ink-soft);width:48px}.dl-line>b{flex:1 1 170px;min-width:0;overflow-wrap:anywhere}
.dl-acts{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}
.dl-acts a,.dl-acts button{font-size:.78rem;font-weight:700;color:var(--teal-deep);background:#fff;border:1px solid var(--line);border-radius:99px;padding:6px 12px;cursor:pointer;text-decoration:none}
.dl-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.dl-grid.four{grid-template-columns:repeat(4,minmax(0,1fr))}
.dl-grid div,.dl-money div{background:var(--paper);border-radius:12px;padding:10px 12px;min-width:0}
.dl-grid span,.dl-money span{display:block;font-size:.72rem;color:var(--ink-soft)}
.dl-grid b,.dl-money b{display:block;font-size:.92rem;margin-top:2px;overflow-wrap:anywhere}
.dl-tags{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}.dl-tags span{font-size:.76rem;font-weight:600;background:#E3F1EC;color:var(--teal-deep);padding:5px 11px;border-radius:99px}
.dl-about{margin-top:10px;font-size:.9rem;line-height:1.55;color:var(--ink-soft)}
.dl-money{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.dl-note{font-size:.76rem;color:var(--ink-soft);margin-top:6px}
.dl-ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.dl-ul li{display:flex;justify-content:space-between;gap:10px;background:var(--paper);border-radius:12px;padding:9px 12px;font-size:.88rem}
.dl-ul li span{color:var(--ink-soft);white-space:nowrap}
.dl-bulk{margin-top:14px;background:#fff;border:1px solid var(--line);border-radius:16px;padding:12px;display:flex;flex-direction:column;gap:10px}
.dl-bulkb{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.dl-bulkb b{font-size:.9rem;margin-right:4px}
.dl-bulkb button{font-size:.8rem;font-weight:600;padding:7px 12px;border-radius:99px;border:1px solid var(--line);background:#fff;cursor:pointer}
.dl-bulkb button.on{background:var(--teal);border-color:var(--teal);color:#fff}.dl-bulkb button:disabled{opacity:.45;cursor:default}
.dl-foot{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;margin-top:16px}
@media (max-width:640px){
  .dl-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dl-grid,.dl-grid.four{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dl-money{grid-template-columns:1fr}
  .dl-right small{display:none}
}
`;

// Owner can change any dietitian's fee here. The dietitian gets a notice in their app.
function FeeEdit({ id, fee, onSaved }: { id: string; fee: string; onSaved: () => void }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(fee || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  if (!edit) return (
    <b style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      {fee || "—"}{done && <span style={{ color: "var(--teal)", fontSize: ".75rem" }}>Saved ✓</span>}
      <button onClick={() => { setV(fee || ""); setEdit(true); setErr(""); setDone(false); }} style={{ background: "none", border: "none", color: "var(--teal)", fontWeight: 700, fontSize: ".78rem", cursor: "pointer", padding: 0 }}>✏️ Change</button>
    </b>
  );
  const save = async () => {
    setBusy(true); setErr("");
    const r = await fetch("/api/admin/dietitians", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "setFee", id, fee: v }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r || !r.ok) { setErr(j.error || "Couldn't save."); return; }
    setEdit(false); setDone(true); onSaved();
  };
  return (
    <span style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder="e.g. ₹500 per session" maxLength={60} autoFocus
          style={{ flex: "1 1 140px", padding: "7px 10px", borderRadius: 10, border: "1px solid var(--line)", font: "inherit", fontSize: ".85rem" }} />
        <button className="pill pill-primary" disabled={busy} onClick={save} style={{ padding: "6px 14px", fontSize: ".78rem" }}>{busy ? "Saving…" : "Save"}</button>
        <button className="pill pill-outline" onClick={() => setEdit(false)} style={{ padding: "6px 12px", fontSize: ".78rem" }}>Cancel</button>
      </span>
      <small style={{ color: "var(--ink-soft)", fontSize: ".72rem" }}>New bookings use this fee. The dietitian gets a notice in their app.</small>
      {err && <small style={{ color: "#B4442A", fontWeight: 600 }}>{err}</small>}
    </span>
  );
}

// Owner tools for a dietitian's login: open their portal (view only) and send a password reset link.
function LoginTools({ r, ph }: { r: DtRow; ph: string }) {
  const [busy, setBusy] = useState("");
  const [link, setLink] = useState("");
  const [err, setErr] = useState("");
  const viewAs = async () => {
    setBusy("view"); setErr("");
    const res = await fetch("/api/admin/view-as", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: r.id }) }).catch(() => null);
    if (!res || !res.ok) { setBusy(""); setErr("Couldn't open their portal. Please try again."); return; }
    window.location.href = "/admin/my-clients";
  };
  const reset = async () => {
    setBusy("reset"); setErr("");
    const res = await fetch("/api/admin/users/reset-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: r.userId }) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    setBusy("");
    if (!res || !res.ok || !j.link) { setErr(j.error || "Couldn't make a reset link."); return; }
    setLink(j.link);
  };
  const first = (r.name || "").replace(/^(dt\.?|dr\.?)\s+/i, "").split(" ")[0] || "there";
  const msg = `Hi ${first}, this is the Health365 team 🌿\n\nHere is a link to set a new password for your Health365 dietitian account (${r.loginEmail}):\n${link}\n\nAfter setting it, open the Health365 app → I'm a dietitian → log in with this email and your new password. The link works only once.\n\nTeam Health365`;
  return (
    <div className="dl-line" style={{ flexWrap: "wrap" }}>
      <span>Login</span>
      <b>{r.loginEmail || "⚠️ No login account linked"}</b>
      <span className="dl-acts">
        {r.status === "approved" && <button onClick={viewAs} disabled={!!busy}>{busy === "view" ? "Opening…" : "👁️ Open their portal"}</button>}
        {r.userId && <button onClick={reset} disabled={!!busy}>{busy === "reset" ? "Making link…" : "🔑 Password reset link"}</button>}
      </span>
      {r.loginEmail && r.email && r.loginEmail.toLowerCase() !== r.email.toLowerCase() && (
        <small style={{ flexBasis: "100%", color: "#B45309", marginTop: 4 }}>They must log in with {r.loginEmail}, not {r.email}.</small>
      )}
      {err && <small style={{ flexBasis: "100%", color: "#B3261E", marginTop: 4 }}>{err}</small>}
      {link && (
        <span style={{ flexBasis: "100%", marginTop: 6, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <small style={{ color: "var(--ink-soft)" }}>One-time link ready.</small>
          <span className="dl-acts">
            {ph && <a href={`https://wa.me/91${ph}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener">Send on WhatsApp</a>}
            <button onClick={() => navigator.clipboard?.writeText(link).catch(() => {})}>Copy link</button>
          </span>
        </span>
      )}
    </div>
  );
}
