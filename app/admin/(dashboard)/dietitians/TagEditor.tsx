"use client";

import { useState } from "react";

// One dietitian's tags (e.g. "Lead Dietitian", "Top Rated"). Saved at once.
export default function TagEditor({ id, name, initial, suggestions }: { id: string; name: string; initial: string[]; suggestions: string[] }) {
  const [tags, setTags] = useState<string[]>(initial);
  const [txt, setTxt] = useState("");
  const [state, setState] = useState("");
  const save = async (next: string[]) => {
    setTags(next); setState("Saving…");
    const r = await fetch("/api/admin/dt-tags", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, tags: next }) }).catch(() => null);
    setState(r && r.ok ? "Saved ✓" : "Couldn't save");
    setTimeout(() => setState(""), 1800);
  };
  const add = (t: string) => { const v = t.trim(); if (!v || tags.includes(v) || tags.length >= 3) return; save([...tags, v]); setTxt(""); };
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, padding: "10px 0", borderTop: "1px solid var(--line)" }}>
      <b style={{ minWidth: 170, fontSize: ".9rem" }}>{name}</b>
      {tags.map((t, i) => (
        <span key={t} style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 6px 4px 10px", borderRadius: 99, fontSize: ".8rem", fontWeight: 700, background: i === 0 ? "#FFF1CC" : "#E8F1F7", color: i === 0 ? "#8A5A00" : "#245A7A" }}>
          {i === 0 ? "★ " : ""}{t}
          <button onClick={() => save(tags.filter((x) => x !== t))} aria-label={`Remove ${t}`} style={{ border: 0, background: "transparent", cursor: "pointer", fontSize: 14, color: "inherit", padding: "0 4px" }}>×</button>
        </span>
      ))}
      {tags.length < 3 && (
        <>
          <select value="" onChange={(e) => e.target.value && add(e.target.value)} style={{ padding: "5px 8px", borderRadius: 8, border: "1px solid var(--line)", fontSize: ".82rem" }}>
            <option value="">+ Add tag</option>
            {suggestions.filter((s) => !tags.includes(s)).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <input value={txt} onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(txt); }} placeholder="or type your own" maxLength={24} style={{ padding: "5px 8px", borderRadius: 8, border: "1px solid var(--line)", fontSize: ".82rem", width: 140 }} />
          {txt.trim() && <button className="pill pill-outline" style={{ padding: "4px 10px", fontSize: ".78rem" }} onClick={() => add(txt)}>Add</button>}
        </>
      )}
      {state && <small style={{ color: "var(--ink-soft)" }}>{state}</small>}
    </div>
  );
}
