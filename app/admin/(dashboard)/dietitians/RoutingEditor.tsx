"use client";

import { useState } from "react";

const CONDS: [string, string][] = [["oncology", "Cancer Care"], ["diabetes", "Diabetes"], ["pcos", "PCOS"], ["thyroid", "Thyroid"], ["weight", "Weight Management"], ["cholesterol", "Cholesterol"], ["digestive", "Digestive Health"]];

async function post(body: object) {
  const r = await fetch("/api/admin/dt-routing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  return !!r && r.ok;
}

// Which illnesses go only to the Lead Dietitian.
export function RulesEditor({ serious, words }: { serious: string[]; words: string[] }) {
  const [s, setS] = useState<string[]>(serious);
  const [w, setW] = useState(words.join(", "));
  const [state, setState] = useState("");
  const save = async (ns = s, nw = w) => { setState("Saving…"); setState((await post({ action: "rules", serious: ns, words: nw })) ? "Saved ✓" : "Couldn't save"); setTimeout(() => setState(""), 1800); };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <b style={{ fontSize: ".95rem" }}>🩺 Serious illnesses → only the Lead Dietitian</b>
      <small style={{ color: "var(--ink-soft)" }}>Clients with these conditions are booked only with Dt. Astha. Everyone else sees Dt. Astha plus one other dietitian, picked fairly (matching their condition and language, fewest bookings this week).</small>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {CONDS.map(([k, l]) => {
          const on = s.includes(k);
          return <button key={k} onClick={() => { const ns = on ? s.filter((x) => x !== k) : [...s, k]; setS(ns); save(ns); }} style={{ padding: "6px 12px", borderRadius: 99, border: "1px solid " + (on ? "#A3322A" : "var(--line)"), background: on ? "#FDE2E0" : "#fff", color: on ? "#A3322A" : "var(--ink)", fontWeight: 600, fontSize: ".82rem", cursor: "pointer" }}>{on ? "✓ " : ""}{l}</button>;
        })}
      </div>
      <label style={{ fontSize: ".82rem", color: "var(--ink-soft)" }}>Also when the client types any of these words (comma separated)
        <input value={w} onChange={(e) => setW(e.target.value)} onBlur={() => save()} style={{ display: "block", width: "100%", marginTop: 4, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line)", fontSize: ".88rem", color: "var(--ink)" }} />
      </label>
      {state && <small style={{ color: "var(--ink-soft)" }}>{state}</small>}
    </div>
  );
}

// Pause new bookings / cap active clients for one dietitian.
export function AvailEditor({ id, paused, max, week, active }: { id: string; paused: boolean; max: number; week: number; active: number }) {
  const [p, setP] = useState(paused);
  const [m, setM] = useState(max ? String(max) : "");
  const [state, setState] = useState("");
  const save = async (np = p, nm = m) => { setState("Saving…"); setState((await post({ action: "avail", id, paused: np, max: Number(nm) || 0 })) ? "Saved ✓" : "Couldn't save"); setTimeout(() => setState(""), 1800); };
  const full = !!Number(m) && active >= Number(m);
  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: ".82rem" }}>
      <span style={{ color: "var(--ink-soft)" }}>{week} this week · {active} active</span>
      <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}><input type="checkbox" checked={p} onChange={(e) => { setP(e.target.checked); save(e.target.checked); }} />Pause new bookings</label>
      <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>Max active<input inputMode="numeric" value={m} placeholder="no limit" onChange={(e) => setM(e.target.value.replace(/\D/g, ""))} onBlur={() => save()} style={{ width: 70, padding: "4px 6px", borderRadius: 6, border: "1px solid var(--line)" }} /></label>
      {(p || full) && <b style={{ color: "#A3322A" }}>{p ? "Paused" : "Full"}</b>}
      {state && <small style={{ color: "var(--ink-soft)" }}>{state}</small>}
    </span>
  );
}
