"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Payout } from "@/lib/payouts";

export type PayoutRow = Omit<Payout, "consultIds"> & { count: number };

const rs = (n: number) => "₹" + Math.round(n || 0).toLocaleString("en-IN");
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");

export default function PayoutList({ rows }: { rows: PayoutRow[] }) {
  const [f, setF] = useState<"requested" | "done">("requested");
  const pending = rows.filter((r) => r.status === "requested");
  const done = rows.filter((r) => r.status !== "requested");
  const list = f === "requested" ? pending : done;
  const paidTotal = done.filter((r) => r.status === "paid").reduce((s, r) => s + (r.paidAmount || 0), 0);
  return (
    <div style={{ marginTop: 22 }}>
      <style>{CSS}</style>
      <div className="po-tabs">
        <button className={f === "requested" ? "on" : ""} onClick={() => setF("requested")}>To pay {pending.length > 0 && <span className="po-n">{pending.length}</span>}</button>
        <button className={f === "done" ? "on" : ""} onClick={() => setF("done")}>History · {rs(paidTotal)} paid</button>
      </div>
      {list.length === 0 && <p className="po-empty">{f === "requested" ? "No payout requests right now. 👍" : "No payouts yet."}</p>}
      {list.map((r) => <Card key={r.id} r={r} />)}
    </div>
  );
}

function Card({ r }: { r: PayoutRow }) {
  const router = useRouter();
  const [amt, setAmt] = useState(String(r.amount));
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");
  const copy = (t: string, k: string) => { navigator.clipboard?.writeText(t).catch(() => {}); setCopied(k); setTimeout(() => setCopied(""), 1500); };
  const decide = async (decision: "paid" | "rejected") => {
    setErr("");
    let reason = note;
    if (decision === "rejected") { reason = window.prompt("Reason for not approving (the dietitian will see this):", note) || ""; if (!reason.trim()) return; }
    if (decision === "paid" && !window.confirm(`Mark ${rs(Number(amt) || 0)} as paid to ${r.dietitianName}?`)) return;
    setBusy(true);
    const res = await fetch("/api/admin/payouts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: r.id, decision, paidAmount: Number(amt) || r.amount, ref, note: reason }) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res || !res.ok) { setErr(j.error || "Couldn't save. Please try again."); return; }
    router.refresh();
  };
  const p = r.payTo;
  const upiLink = p.method === "upi" && p.upi ? `upi://pay?pa=${encodeURIComponent(p.upi)}&pn=${encodeURIComponent(r.dietitianName)}&am=${Number(amt) || r.amount}&cu=INR&tn=${encodeURIComponent("Health365 payout")}` : "";
  const st = r.status === "requested" ? ["Waiting", "wait"] : r.status === "paid" ? ["Paid", "ok"] : ["Not approved", "no"];
  return (
    <div className="po-card">
      <div className="po-top">
        <div><b className="po-name">{r.dietitianName}</b><small>Asked {when(r.createdAt)}</small></div>
        <span className={"po-st " + st[1]}>{st[0]}</span>
      </div>
      <div className="po-amt">{rs(r.status === "paid" ? r.paidAmount || r.amount : r.amount)}<small>{r.count} consultation{r.count > 1 ? "s" : ""} × {rs(r.perConsult)} (fee {rs(r.fee)})</small></div>
      <div className="po-pay">
        {p.method === "upi" ? (
          <div className="po-line"><span>UPI ID</span><b>{p.upi}</b><button onClick={() => copy(p.upi || "", "upi")}>{copied === "upi" ? "Copied" : "Copy"}</button></div>
        ) : (<>
          <div className="po-line"><span>Name</span><b>{p.accName}</b><button onClick={() => copy(p.accName || "", "n")}>{copied === "n" ? "Copied" : "Copy"}</button></div>
          <div className="po-line"><span>Account</span><b>{p.accNo}</b><button onClick={() => copy(p.accNo || "", "a")}>{copied === "a" ? "Copied" : "Copy"}</button></div>
          <div className="po-line"><span>IFSC</span><b>{p.ifsc}</b><button onClick={() => copy(p.ifsc || "", "i")}>{copied === "i" ? "Copied" : "Copy"}</button></div>
          {p.bank && <div className="po-line"><span>Bank</span><b>{p.bank}</b></div>}
        </>)}
      </div>
      {r.status === "requested" ? (
        <>
          {upiLink && <a className="po-upi" href={upiLink}>Pay {rs(Number(amt) || r.amount)} in a UPI app</a>}
          <div className="po-form">
            <label>Amount paid (₹)<input inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d]/g, ""))} /></label>
            <label>UPI / bank reference<input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. UTR 4123…" /></label>
            <label style={{ gridColumn: "1 / -1" }}>Note for the dietitian (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 2 refunds taken out" /></label>
          </div>
          {err && <p className="po-err">{err}</p>}
          <div className="po-acts">
            <button className="po-ok" disabled={busy} onClick={() => decide("paid")}>{busy ? "Saving…" : "✓ Mark as paid"}</button>
            <button className="po-no" disabled={busy} onClick={() => decide("rejected")}>Don&apos;t approve</button>
          </div>
        </>
      ) : (
        <p className="po-done">{r.status === "paid" ? `Paid ${when(r.doneAt)}${r.ref ? " · Ref " + r.ref : ""}` : `Not approved ${when(r.doneAt)}`}{r.note ? ` · ${r.note}` : ""}{r.doneBy ? ` · by ${r.doneBy}` : ""}</p>
      )}
    </div>
  );
}

const CSS = `
.po-tabs{display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap}
.po-tabs button{border:1px solid var(--line);background:#fff;border-radius:999px;padding:9px 16px;font-weight:600;font-size:.9rem;cursor:pointer;color:var(--ink)}
.po-tabs button.on{background:var(--ink);color:#fff;border-color:var(--ink)}
.po-n{display:inline-grid;place-items:center;min-width:20px;height:20px;border-radius:99px;background:#E5484D;color:#fff;font-size:.75rem;margin-left:6px;padding:0 6px}
.po-empty{color:var(--ink-soft);padding:30px 0}
.po-card{background:#fff;border:1px solid var(--line);border-radius:18px;padding:18px 20px;margin-bottom:14px}
.po-top{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}
.po-name{font-size:1.08rem;display:block}.po-top small{color:var(--ink-soft);font-size:.82rem}
.po-st{font-size:.78rem;font-weight:700;padding:4px 10px;border-radius:99px;white-space:nowrap}
.po-st.wait{background:#FFF3C9;color:#7A5600}.po-st.ok{background:#E6F6EC;color:#1E7A45}.po-st.no{background:#FDE2E0;color:#A3322A}
.po-amt{font-size:1.9rem;font-weight:800;margin:10px 0 12px;letter-spacing:-.5px}
.po-amt small{display:block;font-size:.84rem;font-weight:500;color:var(--ink-soft);letter-spacing:0}
.po-pay{background:var(--paper);border-radius:12px;padding:8px 12px}
.po-line{display:flex;align-items:center;gap:10px;padding:6px 0;font-size:.92rem}
.po-line span{width:70px;color:var(--ink-soft);flex-shrink:0}.po-line b{flex:1;min-width:0;word-break:break-all}
.po-line button{border:1px solid var(--line);background:#fff;border-radius:8px;padding:4px 10px;font-size:.8rem;cursor:pointer}
.po-upi{display:block;text-align:center;margin-top:12px;padding:11px;border-radius:12px;background:#E6F6EC;color:#1E7A45;font-weight:700;text-decoration:none}
.po-form{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}
.po-form label{font-size:.8rem;color:var(--ink-soft);display:flex;flex-direction:column;gap:4px}
.po-form input{border:1px solid var(--line);border-radius:10px;padding:10px 12px;font-size:.95rem;color:var(--ink)}
.po-acts{display:flex;gap:10px;margin-top:12px;flex-wrap:wrap}
.po-acts button{border:0;border-radius:12px;padding:11px 18px;font-weight:700;font-size:.92rem;cursor:pointer}
.po-ok{background:#46B276;color:#fff}.po-no{background:#F3F4F3;color:#A3322A}
.po-err{color:#A3322A;font-size:.88rem;margin-top:8px}
.po-done{margin-top:12px;font-size:.86rem;color:var(--ink-soft)}
@media(max-width:560px){.po-form{grid-template-columns:1fr}}
`;
