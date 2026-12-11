"use client";

import { useEffect, useState } from "react";

type PayTo = { method: "upi" | "bank"; upi?: string; accName?: string; accNo?: string; ifsc?: string; bank?: string };
type Hist = { id: string; amount: number; paidAmount?: number; count: number; status: "requested" | "paid" | "rejected"; createdAt: string; doneAt?: string; ref?: string; note?: string };
type Data = { fee: number; perConsult: number; platformFee: number; available: { count: number; amount: number }; pending: Hist | null; payTo: PayTo | null; history: Hist[] };

const rs = (n: number) => "₹" + Math.round(n || 0).toLocaleString("en-IN");
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const mask = (s = "") => (s.length > 4 ? "•••• " + s.slice(-4) : s);

// Dietitian portal › Me › Payouts: ask Health365 for your share of completed, paid consultations.
export default function PayoutCard() {
  const [d, setD] = useState<Data | null>(null);
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState<PayTo>({ method: "upi" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const load = async () => {
    const r = await fetch("/api/admin/my-clients/payouts", { cache: "no-store" }).catch(() => null);
    if (r && r.ok) { const j = await r.json(); setD(j); if (j.payTo) setF(j.payTo); }
  };
  useEffect(() => { load(); }, []);
  if (!d) return null;
  const post = async (body: object) => {
    setBusy(true); setErr(""); setMsg("");
    const r = await fetch("/api/admin/my-clients/payouts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r || !r.ok) { setErr(j.error || "Something went wrong. Please try again."); return false; }
    return true;
  };
  const saveDetails = async () => { if (await post({ action: "details", payTo: f })) { setEdit(false); setMsg("Payout details saved."); load(); } };
  const request = async () => { if (await post({ action: "request" })) { setMsg("Payout requested. Health365 will pay it and let you know here."); load(); } };
  const showForm = edit || !d.payTo;
  return (
    <div className="dta-card">
      <style>{CSS}</style>
      <h3>💰 Payouts</h3>
      <div className="dpo-big">
        <small>Ready to request</small>
        <b>{rs(d.available.amount)}</b>
        <span>{d.available.count} completed paid consultation{d.available.count === 1 ? "" : "s"}{d.perConsult ? ` × ${rs(d.perConsult)}` : ""}</span>
      </div>
      <p className="dpo-mute">You get {100 - d.platformFee}% of your fee ({rs(d.fee)}) for every paid consultation. Health365 keeps {d.platformFee}%.</p>

      {d.pending ? (
        <div className="dpo-pend">⏳ Payout of <b>{rs(d.pending.amount)}</b> requested on {day(d.pending.createdAt)}. We&apos;ll pay it soon.</div>
      ) : (
        <button className="dpo-btn" disabled={busy || !d.payTo || d.available.count === 0} onClick={request}>
          {busy ? "Please wait…" : d.available.count === 0 ? "Nothing to request yet" : `Request payout of ${rs(d.available.amount)}`}
        </button>
      )}
      {!d.payTo && <p className="dpo-mute" style={{ marginTop: 8 }}>Add your UPI ID or bank account below to request payouts.</p>}

      <div className="dpo-sec">
        <b>Pay me at</b>
        {!showForm && d.payTo && (
          <div className="dpo-row">
            <span>{d.payTo.method === "upi" ? `UPI · ${d.payTo.upi}` : `${d.payTo.bank || "Bank"} · ${d.payTo.accName} · ${mask(d.payTo.accNo)}`}</span>
            <button onClick={() => setEdit(true)}>Change</button>
          </div>
        )}
        {showForm && (
          <div className="dpo-form">
            <div className="dpo-seg">
              <button className={f.method === "upi" ? "on" : ""} onClick={() => setF({ ...f, method: "upi" })}>UPI</button>
              <button className={f.method === "bank" ? "on" : ""} onClick={() => setF({ ...f, method: "bank" })}>Bank account</button>
            </div>
            {f.method === "upi" ? (
              <input placeholder="UPI ID, e.g. name@okaxis" value={f.upi || ""} onChange={(e) => setF({ ...f, upi: e.target.value })} autoCapitalize="none" />
            ) : (<>
              <input placeholder="Account holder name" value={f.accName || ""} onChange={(e) => setF({ ...f, accName: e.target.value })} />
              <input placeholder="Account number" inputMode="numeric" value={f.accNo || ""} onChange={(e) => setF({ ...f, accNo: e.target.value.replace(/\D/g, "") })} />
              <input placeholder="IFSC, e.g. SBIN0001234" value={f.ifsc || ""} onChange={(e) => setF({ ...f, ifsc: e.target.value.toUpperCase() })} autoCapitalize="characters" />
              <input placeholder="Bank name (optional)" value={f.bank || ""} onChange={(e) => setF({ ...f, bank: e.target.value })} />
            </>)}
            <div style={{ display: "flex", gap: 8 }}>
              <button className="dpo-btn" style={{ marginTop: 0 }} disabled={busy} onClick={saveDetails}>{busy ? "Saving…" : "Save"}</button>
              {d.payTo && <button className="dpo-ghost" onClick={() => { setEdit(false); setF(d.payTo!); setErr(""); }}>Cancel</button>}
            </div>
          </div>
        )}
      </div>
      {err && <p className="dpo-err">{err}</p>}
      {msg && <p className="dpo-ok">{msg}</p>}

      {d.history.filter((h) => h.status !== "requested").length > 0 && (
        <div className="dpo-sec">
          <b>Past payouts</b>
          {d.history.filter((h) => h.status !== "requested").map((h) => (
            <div key={h.id} className="dpo-hist">
              <span><b>{rs(h.status === "paid" ? h.paidAmount || h.amount : h.amount)}</b><small>{h.count} consultation{h.count === 1 ? "" : "s"} · {day(h.doneAt || h.createdAt)}{h.ref ? ` · Ref ${h.ref}` : ""}</small>{h.note && <small>{h.note}</small>}</span>
              <em className={h.status}>{h.status === "paid" ? "Paid" : "Not approved"}</em>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const CSS = `
.dpo-big{background:var(--gs);border-radius:16px;padding:14px 16px}
.dpo-big small{display:block;font-size:12.5px;color:var(--mute);font-weight:600}
.dpo-big b{display:block;font-size:30px;font-weight:800;letter-spacing:-.5px;margin:2px 0}
.dpo-big span{font-size:13px;color:var(--mute)}
.dpo-mute{font-size:12.5px;color:var(--mute);margin-top:8px;line-height:1.45}
.dpo-btn{display:block;width:100%;margin-top:12px;background:var(--ink);color:#fff;border-radius:14px;padding:13px;font-weight:700;font-size:14.5px}
.dpo-btn:disabled{opacity:.45}
.dpo-ghost{background:var(--bg);border-radius:14px;padding:13px 16px;font-weight:700;font-size:14px;color:var(--ink)}
.dpo-pend{margin-top:12px;background:#FFF7E0;border-radius:14px;padding:12px 14px;font-size:13.5px;line-height:1.45}
.dpo-sec{margin-top:16px;border-top:1px solid var(--line);padding-top:12px}
.dpo-sec>b{font-size:14px}
.dpo-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:6px;font-size:13.5px}
.dpo-row button{color:var(--g);font-weight:700;font-size:13.5px}
.dpo-form{display:flex;flex-direction:column;gap:8px;margin-top:8px}
.dpo-form input{border:1px solid var(--line);border-radius:12px;padding:12px;font-size:15px;background:#fff;color:var(--ink);width:100%}
.dpo-seg{display:flex;background:var(--bg);border-radius:12px;padding:3px}
.dpo-seg button{flex:1;padding:9px;border-radius:10px;font-weight:700;font-size:13.5px;color:var(--mute)}
.dpo-seg button.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.08)}
.dpo-err{color:var(--red);font-size:13px;margin-top:8px}
.dpo-ok{color:#1E7A45;font-size:13px;margin-top:8px}
.dpo-hist{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--line)}
.dpo-hist:last-child{border-bottom:0}
.dpo-hist span b{display:block;font-size:15px}.dpo-hist small{display:block;font-size:12px;color:var(--mute)}
.dpo-hist em{font-style:normal;font-size:12px;font-weight:700;padding:3px 9px;border-radius:99px}
.dpo-hist em.paid{background:var(--gs);color:#1E7A45}.dpo-hist em.rejected{background:#FDE2E0;color:#A3322A}
`;
