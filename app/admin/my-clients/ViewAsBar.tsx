"use client";

import { useState } from "react";

// Shown when the owner opened a dietitian's portal from Admin › Dietitians.
// View only: nothing can be sent or changed from here.
export default function ViewAsBar({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  const exit = async () => {
    setBusy(true);
    await fetch("/api/admin/view-as", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: "" }) }).catch(() => null);
    window.location.href = "/admin/dietitians";
  };
  return (
    <>
      <div style={{ position: "fixed", left: 0, right: 0, top: 0, zIndex: 1000, height: 46, boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center", gap: 12, flexWrap: "wrap", padding: "0 14px", background: "#1E2B31", color: "#fff", fontSize: 14, fontFamily: "inherit" }}>
        <span>👁️ Viewing <b>{name}</b>&apos;s portal · view only</span>
        <button onClick={exit} disabled={busy} style={{ border: 0, borderRadius: 999, padding: "7px 14px", background: "#46B276", color: "#fff", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}>{busy ? "Closing…" : "Exit"}</button>
      </div>
      <style>{"body{padding-top:46px}.dta-top{top:46px!important}"}</style>
    </>
  );
}
