"use client";

import { useEffect, useMemo, useState } from "react";
import { warningsFor } from "@/lib/planSafety";
import { openPrint, sharePlanText } from "@/lib/planPrint";

// Shared by Admin → Plan Generator and Admin → Users & Plans.
// Generates a realistic Indian plan, lets the dietitian tweak any meal,
// then assigns it to a user (it shows up in their app).

// _b = per-unit values from the food database, kept only while editing so a
// new portion ("150 g", "2 medium") re-works the calories. Removed on send.
interface Base { kcal: number; protein: number; per: "100g" | "serving"; serving: string; servingG?: number }
interface Item { name: string; portion: string; kcal: number; protein: number; _b?: Base }
type FoodRow = [string, string, string, string, number, number, number, number, number, string, string, number?];
export interface ClientInfo { kg?: number; goal?: string; diet?: string; conditions?: string[]; allergens?: string[]; kcal?: number; basis?: string; notes?: string }
interface Meal { slot: string; label: string; time: string; title: string; items: Item[]; kcal: number; protein: number; carbs: number; fat: number; fibre: number; alt: string }
interface Day { day: number; label: string; meals: Meal[]; kcal: number; protein: number }
export interface Plan { title: string; goal: string; diet: string; region: string; conditions: string[]; targetKcal: number; days: Day[]; tips: string[]; source: string; lang?: string }
interface UserRow { id: string; name: string; email: string; phone: string }
type Tpl = { id: string; name: string; savedAt: string; by: string; plan: Plan };

const GOALS = [["lose", "Lose weight"], ["maintain", "Maintain"], ["gain", "Gain weight"], ["better", "Eat better"]];
const DIETS = [["veg", "Vegetarian"], ["eggetarian", "Eggetarian"], ["nonveg", "Non-veg"], ["jain", "Jain"], ["vegan", "Vegan"]];
const REGIONS = [["gujarati", "Gujarati"], ["north", "North Indian"], ["south", "South Indian"], ["mixed", "Mixed"]];
const CONDS = [["diabetes", "Diabetes"], ["pcos", "PCOS"], ["thyroid", "Thyroid"], ["cholesterol", "Cholesterol"], ["digestive", "Digestive"], ["weight", "Weight mgmt"], ["oncology", "Cancer care"]];

const LANGS = [["en", "English"], ["gu", "ગુજરાતી"], ["hi", "हिंदी"], ["mr", "मराठी"], ["pa", "ਪੰਜਾਬੀ"], ["bn", "বাংলা"], ["ta", "தமிழ்"], ["te", "తెలుగు"], ["kn", "ಕನ್ನಡ"], ["ml", "മലയാളം"], ["ur", "اردو"], ["hinglish", "Hinglish"], ["gujlish", "Gujarati in English letters"]];

const chip = (on: boolean) => ({
  padding: "7px 12px", borderRadius: 999, fontSize: ".8rem", fontWeight: 600, cursor: "pointer",
  border: `1.5px solid ${on ? "#287379" : "var(--line)"}`, background: on ? "#E3F0F0" : "#fff", color: on ? "#1E5A5F" : "var(--ink)",
});

// `portal` = Dietitian portal mode: its own generate/assign endpoints, and the
// plan is always signed with the dietitian's own name (set on the server).
// Work out kcal/protein for a typed portion from the food's base values.
// Always the same answer for the same food and portion. Understands "50 g", "200 ml", "¾ katori",
// "1 1/2 roti", "2 pieces", "1 cup"; grams of a per-serving food use the serving's weight.
// Returns null when it can't tell (the kcal is then left as it is, for the dietitian to type).
const FRAC: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125 };
function qtyOf(s: string): number | null {
  const t = s.replace(/(\d)\s*([½¼¾⅓⅔⅛])/g, (_, a, f) => String(Number(a) + FRAC[f])).replace(/[½¼¾⅓⅔⅛]/g, (f) => String(FRAC[f]));
  const m = t.match(/(\d+(?:\.\d+)?)(?:\s+(\d+)\s*\/\s*(\d+)|\s*\/\s*(\d+))?/);
  if (!m) return null;
  let n = Number(m[1]);
  if (m[2] && m[3]) n += Number(m[2]) / Number(m[3]);
  else if (m[4]) n = n / Number(m[4]);
  return n > 0 && isFinite(n) ? n : null;
}
// household measures → grams (typical Indian kitchen sizes)
const UNIT_G: [RegExp, number][] = [
  [/\b(g|gm|gms|gram|grams)\b|ગ્રામ|ग्राम/i, 1], [/\b(ml)\b|મિલી|मिली/i, 1], [/\b(kg)\b/i, 1000], [/\b(l|litre|liter)\b/i, 1000],
  [/small bowl/i, 120], [/\b(katori|katoris|vati|vatki)\b|વાટકી|कटोरी/i, 150], [/\b(bowl|bowls)\b|બાઉલ/i, 250],
  [/\b(cup|cups)\b|કપ|कप/i, 200], [/\b(glass|glasses)\b|ગ્લાસ|गिलास/i, 250],
  [/\b(tbsp|tablespoons?)\b|ચમચો/i, 15], [/\b(tsp|teaspoons?)\b|ચમચી|चम्मच/i, 5],
];
const unitWord = (s: string) => (s.toLowerCase().replace(/[\d.\s½¼¾⅓⅔⅛/()]+/g, " ").trim().split(" ")[0] || "").replace(/(es|s)$/, "");
function gramsOf(portion: string, q: number): number | null {
  for (const [re, g] of UNIT_G) if (re.test(portion)) return q * g;
  return null;
}
function scale(b: Base, portion: string): { kcal: number; protein: number } | null {
  const q = qtyOf(portion);
  if (!q) return null;
  const out = (factor: number) => ({ kcal: Math.round(b.kcal * factor), protein: Math.round(b.protein * factor * 10) / 10 });
  if (b.per === "100g") {
    const g = gramsOf(portion, q);
    return g ? out(g / 100) : null;
  }
  // per serving, e.g. "1 katori", "2 pieces", "50 g"
  const sq = qtyOf(b.serving) || 1;
  const sg = b.servingG || gramsOf(b.serving, sq) || 0; // grams in one serving
  const g = gramsOf(portion, q);
  if (g !== null) {
    // same kind of measure as the serving (e.g. both katori) → compare counts; else compare grams
    if (unitWord(portion) && unitWord(portion) === unitWord(b.serving)) return out(q / sq);
    return sg ? out(g / sg) : null;
  }
  const w = unitWord(portion);
  if (!w && gramsOf(b.serving, 1) === 1) return null; // "5" for a food measured in grams: unclear
  if (!w || w === unitWord(b.serving) || /^(piece|pc|no|nos|serving|medium|roti|thepla|egg|slice)$/.test(w)) return out(q / sq);
  return null;
}
const clean = (p: Plan): Plan => ({ ...p, tips: (p.tips || []).map((t) => t.trim()).filter(Boolean), days: p.days.map((d) => ({ ...d, meals: d.meals.map((m) => ({ ...m, items: m.items.map(({ _b, ...it }) => it) })) })) }); // eslint-disable-line @typescript-eslint/no-unused-vars

export default function PlanBuilder({ fixedUser, onAssigned, portal, initialPlan, initialInput, editId, client }: { fixedUser?: UserRow; onAssigned?: () => void; portal?: { generateUrl: string; assignUrl: string }; initialPlan?: Plan | null; initialInput?: { goal: string; diet: string; conditions: string[]; kcal: number; basis: string } | null; editId?: string; client?: ClientInfo | null }) {
  const [goal, setGoal] = useState(initialInput?.goal || "lose");
  const [diet, setDiet] = useState(initialInput?.diet || "veg");
  const [region, setRegion] = useState("gujarati");
  const [conds, setConds] = useState<string[]>(initialInput?.conditions || []);
  const [kcal, setKcal] = useState(editId && initialPlan?.targetKcal ? String(initialPlan.targetKcal) : initialInput?.kcal ? String(initialInput.kcal) : "");
  const [days, setDays] = useState(7);
  const [plan, setPlan] = useState<Plan | null>(initialPlan || null);
  const [openDay, setOpenDay] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [foods, setFoods] = useState<FoodRow[]>([]);
  const [sugAt, setSugAt] = useState<string>(""); // "day-meal-item" whose name box shows suggestions
  const [tpls, setTpls] = useState<{ mine: Tpl[]; team: Tpl[] }>({ mine: [], team: [] });
  const [tplMsg, setTplMsg] = useState("");
  const loadTpls = () => fetch("/api/admin/plan-templates", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => j && setTpls({ mine: j.mine || [], team: j.team || [] })).catch(() => {});
  useEffect(() => { loadTpls(); }, []);
  async function saveTpl() {
    if (!plan) return;
    const name = prompt("Name this template (e.g. PCOS 1400 veg Gujarati):", plan.title);
    if (!name) return;
    const r = await fetch("/api/admin/plan-templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, plan: clean(plan) }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setTplMsg(r && r.ok ? `✓ Saved as template “${name}”` : j.error || "Couldn't save the template.");
    loadTpls();
  }
  async function delTpl(id: string) {
    if (!confirm("Delete this template?")) return;
    await fetch("/api/admin/plan-templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", id }) }).catch(() => null);
    loadTpls();
  }
  function applyTpl(t: Tpl) {
    setPlan(structuredClone(t.plan)); setOpenDay(0); setMsg(null); setEnPlan(null); setTrMsg("");
    if (t.plan.targetKcal && !kcal) setKcal(String(t.plan.targetKcal));
    setTplMsg(`Started from “${t.name}”. Change anything, then send.`);
  }

  useEffect(() => {
    fetch("/api/app/foods?compact=1").then((r) => r.json()).then((j) => setFoods(j.rows || [])).catch(() => {});
  }, []);
  // Food names in the plan's language: type in English, pick the local name.
  const [locNames, setLocNames] = useState<{ lang: string; names: Record<string, string>; servings: Record<string, string> } | null>(null);
  const [locBusy, setLocBusy] = useState(false);
  const loadNames = (lang: string) => {
    if (!lang || lang === "en" || locNames?.lang === lang) return;
    setLocBusy(true);
    fetch(`/api/food-names?lang=${encodeURIComponent(lang)}`).then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j && j.names) setLocNames({ lang, names: j.names, servings: j.servings || {} }); })
      .catch(() => {}).finally(() => setLocBusy(false));
  };
  const loc = (f: FoodRow) => (locNames ? locNames.names[f[0]] || "" : "");
  const suggestFor = (text: string) => {
    const words = text.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    if (!words.length) return [];
    return foods
      .filter((f) => { const h = `${f[1]} ${f[2]} ${loc(f)}`.toLowerCase(); return words.every((w) => h.includes(w)); })
      .sort((a, b) => (a[9] === "serving" ? 0 : 1) - (b[9] === "serving" ? 0 : 1) || a[1].length - b[1].length)
      .slice(0, 8);
  };
  const target = Number(kcal) || plan?.targetKcal || 0;

  const [users, setUsers] = useState<UserRow[]>([]);
  const [q, setQ] = useState("");
  const [userId, setUserId] = useState(fixedUser?.id || "");
  const [note, setNote] = useState(editId ? String((initialPlan as unknown as { note?: string } | null)?.note || "") : "");
  // Language: the English version is kept so "English" brings it back.
  const [enPlan, setEnPlan] = useState<{ plan: Plan; note: string } | null>(null);
  const [trBusy, setTrBusy] = useState("");
  const [trMsg, setTrMsg] = useState("");
  const [planLang, setPlanLang] = useState("en"); // chosen before generating
  const curLang = plan?.lang || planLang;
  useEffect(() => { loadNames(curLang); }, [curLang]); // eslint-disable-line react-hooks/exhaustive-deps
  async function translateTo(l: string, fresh?: Plan) {
    const cur = fresh || plan;
    if (!cur) return;
    setTrMsg(""); setPlanLang(l);
    if (l === "en") { if (enPlan && !fresh) { setPlan(enPlan.plan); setNote(enPlan.note); setEnPlan(null); } return; }
    const base = fresh ? null : enPlan;
    const src = base || { plan: cur, note };
    setTrBusy(l);
    const r = await fetch("/api/plan-translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan: clean(src.plan), lang: l, note: src.note }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setTrBusy("");
    if (!r || !r.ok || !j.plan) { setTrMsg((j.error || "Couldn't translate — try again.") + (j.detail ? ` (${j.detail})` : "")); return; }
    if (!base) setEnPlan({ plan: cur, note });
    setPlan(j.plan); if (src.note) setNote(j.note || src.note);
    setTrMsg("✓ Translated. Read it once before sending — you can still edit any line.");
  }
  // Plan length tools: make it a 1-day plan, add or remove a day.
  function keepOnlyThisDay() {
    if (!plan) return;
    const dd = plan.days[openDay];
    setPlan({ ...plan, title: plan.title.replace(/\b(7|10)-day/i, "1-day"), days: [{ ...dd, day: 1 }] }); setOpenDay(0); setEnPlan(null);
  }
  function addDay() {
    if (!plan || plan.days.length >= 10) return;
    const dd = structuredClone(plan.days[openDay]);
    const n = plan.days.length + 1;
    setPlan({ ...plan, title: plan.title.replace(/\b\d+-day/i, `${n}-day`), days: [...plan.days, { ...dd, day: n, label: `Day ${n}` }] }); setOpenDay(n - 1); setEnPlan(null);
  }
  function removeDay() {
    if (!plan || plan.days.length <= 1 || !confirm(`Remove ${plan.days[openDay].label}?`)) return;
    const days = plan.days.filter((_, i) => i !== openDay).map((x, i) => ({ ...x, day: i + 1 }));
    setPlan({ ...plan, title: plan.title.replace(/\b\d+-day/i, `${days.length}-day`), days }); setOpenDay(Math.max(0, openDay - 1)); setEnPlan(null);
  }
  const [startsOn, setStartsOn] = useState("");
  const [signedAs, setSignedAs] = useState("Dt. Astha Jadeja");

  useEffect(() => {
    if (fixedUser || portal) return;
    fetch("/api/admin/users").then((r) => r.json()).then((d) => setUsers(d.users || [])).catch(() => {});
  }, [fixedUser, portal]);

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return users.filter((u) => [u.name, u.email, u.phone].some((x) => (x || "").toLowerCase().includes(s))).slice(0, 6);
  }, [q, users]);
  const chosen = fixedUser || users.find((u) => u.id === userId);

  async function generate() {
    setBusy(true); setMsg(null);
    const res = await fetch(portal?.generateUrl || "/api/admin/plan-generator", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ goal, diet, region, conditions: conds, targetKcal: Number(kcal) || undefined, days }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: d.error || "Couldn't generate." });
    setPlan(d.plan); setOpenDay(0); setEnPlan(null); setTrMsg("");
    if (planLang !== "en") translateTo(planLang, d.plan);
  }

  function editItem(di: number, mi: number, ii: number, patch: Partial<Item>) {
    if (!plan) return;
    const p = structuredClone(plan);
    const meal = p.days[di].meals[mi];
    const next = { ...meal.items[ii], ...patch };
    if (patch.portion !== undefined && next._b) { const sc = scale(next._b, patch.portion); if (sc) Object.assign(next, sc); }
    meal.items[ii] = next;
    meal.kcal = meal.items.reduce((s, x) => s + (Number(x.kcal) || 0), 0);
    meal.title = meal.items.map((x) => x.name).join(" + ");
    p.days[di].kcal = p.days[di].meals.reduce((s, m) => s + m.kcal, 0);
    setPlan(p);
  }
  function removeItem(di: number, mi: number, ii: number) {
    if (!plan) return;
    const p = structuredClone(plan);
    p.days[di].meals[mi].items.splice(ii, 1);
    const meal = p.days[di].meals[mi];
    meal.kcal = meal.items.reduce((s, x) => s + (Number(x.kcal) || 0), 0);
    meal.title = meal.items.map((x) => x.name).join(" + ");
    p.days[di].kcal = p.days[di].meals.reduce((s, m) => s + m.kcal, 0);
    setPlan(p);
  }
  function pickFood(di: number, mi: number, ii: number, f: FoodRow) {
    const per = f[9] === "serving" ? "serving" : "100g";
    const b: Base = { kcal: f[4], protein: f[5], per, serving: f[10], servingG: f[11] || undefined };
    const useLoc = !!locNames && locNames.lang === (plan?.lang || planLang) && !!loc(f);
    const sv = per === "serving" ? f[10] || "1 serving" : "100 g";
    editItem(di, mi, ii, { name: useLoc ? loc(f) : f[1], portion: useLoc && per === "serving" ? locNames!.servings[f[10]] || sv : sv, kcal: Math.round(f[4]), protein: Math.round(f[5] * 10) / 10, _b: b });
    setSugAt("");
  }
  function setMealNote(di: number, mi: number, v: string) {
    if (!plan) return;
    const p = structuredClone(plan);
    p.days[di].meals[mi].alt = v;
    setPlan(p);
  }
  function setTipsText(v: string) {
    if (!plan) return;
    setPlan({ ...plan, tips: v.split("\n").map((t) => t.replace(/^\s*[-•*]\s*/, "")).slice(0, 12) });
  }
  function addItem(di: number, mi: number) {
    if (!plan) return;
    const p = structuredClone(plan);
    p.days[di].meals[mi].items.push({ name: "", portion: "", kcal: 0, protein: 0 });
    setSugAt(`${di}-${mi}-${p.days[di].meals[mi].items.length - 1}`);
    setPlan(p);
  }

  async function assign() {
    if (!plan || !chosen) return;
    setBusy(true); setMsg(null);
    const res = await fetch(portal?.assignUrl || "/api/admin/users", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "assign", userId: chosen.id, plan: clean({ ...plan, targetKcal: Number(kcal) || plan.targetKcal }), note, startsOn, signedAs, replaceId: editId || undefined }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: d.error || "Couldn't assign." });
    setMsg({ ok: true, text: editId ? `✓ Changes saved. ${chosen.name} sees the updated plan the next time the app opens.` : `✓ Sent to ${chosen.name}. It shows in their app the next time it opens.` });
    onAssigned?.();
  }

  const d = plan?.days[openDay];

  const cl = client || (initialInput ? { goal: initialInput.goal, diet: initialInput.diet, conditions: initialInput.conditions, kcal: initialInput.kcal, basis: initialInput.basis } : null);
  const kg = cl?.kg || Number(((cl?.basis || "").match(/(\d+(?:\.\d+)?)\s*kg/) || [])[1]) || 0;
  const condAll = [...(cl?.conditions || []), ...conds];
  const allergens = cl?.allergens || [];
  const warn = (name: string) => warningsFor(name, condAll, allergens);
  const allWarn = plan ? plan.days.flatMap((dd) => dd.meals.flatMap((m) => m.items.flatMap((it) => warn(it.name).map((w) => `${dd.label} · ${m.label}: ${it.name} — ${w.text}`)))) : [];
  const goalName = (k?: string) => GOALS.find(([x]) => x === k)?.[1] || k || "";
  const dietName = (k?: string) => DIETS.find(([x]) => x === k)?.[1] || k || "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {cl && (
        <div className="panel" style={{ background: "#F2F8F6", border: "1.5px solid #BFDCD5", display: "flex", flexDirection: "column", gap: 8 }}>
          <p style={{ fontWeight: 700, color: "#1E5A5F" }}>📋 About this client — make the plan for this</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, fontSize: ".85rem" }}>
            {cl.goal && <span style={{ background: "#fff", borderRadius: 999, padding: "5px 12px", border: "1px solid var(--line)" }}>Goal: <b>{goalName(cl.goal)}</b></span>}
            {cl.diet && <span style={{ background: "#fff", borderRadius: 999, padding: "5px 12px", border: "1px solid var(--line)" }}>Food: <b>{dietName(cl.diet)}</b></span>}
            <span style={{ background: "#fff", borderRadius: 999, padding: "5px 12px", border: "1px solid var(--line)" }}>Target: <b>{cl.kcal ? `${cl.kcal} kcal/day` : "not enough details"}</b></span>
          </div>
          <p style={{ fontSize: ".88rem" }}><b style={{ color: (cl.conditions || []).length ? "#A5371F" : "inherit" }}>Conditions:</b> {(cl.conditions || []).length ? (cl.conditions || []).join(", ") : "None mentioned"}</p>
          {(cl.allergens || []).length > 0 && <p style={{ fontSize: ".88rem" }}><b style={{ color: "#A5371F" }}>Avoid / allergies:</b> {(cl.allergens || []).join(", ")}</p>}
          {cl.basis && <p style={{ fontSize: ".78rem", color: "var(--ink-soft)" }}>Calories worked out from: {cl.basis}</p>}
          {cl.notes && <p style={{ fontSize: ".82rem", color: "var(--ink-soft)" }}>{cl.notes}</p>}
        </div>
      )}
      {editId && <p style={{ background: "#FFF6E5", border: "1px solid #F2D49B", borderRadius: 12, padding: "10px 14px", fontSize: ".86rem", fontWeight: 600 }}>✏️ You are editing a plan that was already sent. Saving replaces it in the client&apos;s app.</p>}
      <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {(tpls.mine.length > 0 || tpls.team.length > 0) && (
          <div>
            <p style={{ fontWeight: 700, fontSize: ".85rem", marginBottom: 8 }}>Start from a saved template <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>— or make a new one below</span></p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {tpls.mine.map((t) => (
                <span key={t.id} style={{ ...chip(false), display: "inline-flex", gap: 8, alignItems: "center", cursor: "default" }}>
                  <button type="button" onClick={() => applyTpl(t)} style={{ background: "none", border: "none", padding: 0, font: "inherit", color: "#1E5A5F", cursor: "pointer" }}>📄 {t.name}</button>
                  <button type="button" title="Delete template" aria-label={`Delete template ${t.name}`} onClick={() => delTpl(t.id)} style={{ background: "none", border: "none", padding: 0, color: "var(--terracotta)", cursor: "pointer" }}>✕</button>
                </span>
              ))}
              {tpls.team.map((t) => <button type="button" key={t.id} style={chip(false)} onClick={() => applyTpl(t)}>🏷️ {t.name} <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>· Health365</span></button>)}
            </div>
          </div>
        )}
        {tplMsg && <p style={{ fontSize: ".85rem", fontWeight: 600, color: "#287379" }}>{tplMsg}</p>}
        <div>
          <p style={{ fontWeight: 700, fontSize: ".85rem", marginBottom: 8 }}>Goal</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{GOALS.map(([k, l]) => <button type="button" key={k} style={chip(goal === k)} onClick={() => setGoal(k)}>{l}</button>)}</div>
        </div>
        <div>
          <p style={{ fontWeight: 700, fontSize: ".85rem", marginBottom: 8 }}>Food preference</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{DIETS.map(([k, l]) => <button type="button" key={k} style={chip(diet === k)} onClick={() => setDiet(k)}>{l}</button>)}</div>
        </div>
        <div>
          <p style={{ fontWeight: 700, fontSize: ".85rem", marginBottom: 8 }}>Kitchen style</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{REGIONS.map(([k, l]) => <button type="button" key={k} style={chip(region === k)} onClick={() => setRegion(k)}>{l}</button>)}</div>
        </div>
        <div>
          <p style={{ fontWeight: 700, fontSize: ".85rem", marginBottom: 8 }}>Health conditions <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>— optional, pick any</span></p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{CONDS.map(([k, l]) => <button type="button" key={k} style={chip(conds.includes(k))} onClick={() => setConds((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))}>{l}</button>)}</div>
        </div>
        <div className="admin-grid-2" style={{ gap: 16 }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Calories per day <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>— {initialInput?.kcal ? "worked out from the client's latest details" : "empty = based on goal"}</span></label>
            <input type="number" min={1100} max={3200} step={50} value={kcal} onChange={(e) => setKcal(e.target.value)} placeholder={goal === "lose" ? "1400" : goal === "gain" ? "2300" : "1800"} />
            {initialInput?.basis && <p style={{ fontSize: ".78rem", color: "var(--ink-soft)", marginTop: 4 }}>Worked out from: {initialInput.basis}. Change it if you like.</p>}
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Plan length</label>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" style={chip(days === 7)} onClick={() => setDays(7)}>7 days</button>
              <button type="button" style={chip(days === 10)} onClick={() => setDays(10)}>10 days</button>
              <button type="button" style={chip(days === 1)} onClick={() => setDays(1)}>1 day</button>
            </div>
          </div>
        </div>
        <div>
          <p style={{ fontWeight: 700, fontSize: ".85rem", marginBottom: 8 }}>🌐 Plan language <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>— the plan is made in this language (the app stays in English)</span></p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{LANGS.map(([k, l]) => <button type="button" key={k} style={chip(planLang === k)} onClick={() => setPlanLang(k)}>{l}</button>)}</div>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="pill pill-primary" disabled={busy || !!trBusy} onClick={generate}>{busy ? "Working…" : trBusy ? "Translating…" : plan ? "↻ Generate another" : "Generate plan"}</button>
        </div>
        <p style={{ fontSize: ".78rem", color: "var(--ink-soft)" }}>Calories are worked out from USDA FoodData Central values (public domain) using standard Indian home recipes. Every click makes a different week. While editing, type in a food box to pick from the food list — calories fill in, and change when you change the portion (e.g. &ldquo;150 g&rdquo; or &ldquo;2 medium&rdquo;).</p>
      </div>

      {plan && d && (
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Plan title</label>
            <input value={plan.title} onChange={(e) => setPlan({ ...plan, title: e.target.value })} />
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {!portal && <button type="button" className="pill pill-outline" style={{ padding: "6px 14px", fontSize: ".8rem" }} onClick={() => openPrint(clean(plan), { client: fixedUser?.name || chosen?.name, from: portal ? undefined : signedAs, note })}>🖨️ PDF / Print</button>}
            {!portal && <button type="button" className="pill pill-outline" style={{ padding: "6px 14px", fontSize: ".8rem" }} onClick={() => sharePlanText(clean(plan), { client: (fixedUser?.name || chosen?.name || "").split(" ")[0], from: portal ? undefined : signedAs, phone: portal ? undefined : chosen?.phone, note })}>📲 WhatsApp</button>}
            <button type="button" className="pill pill-outline" style={{ padding: "6px 14px", fontSize: ".8rem" }} onClick={saveTpl}>💾 Save as template</button>
          </div>
          <div style={{ border: "1px solid var(--line)", borderRadius: 14, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
            <p style={{ fontWeight: 700, fontSize: ".85rem" }}>🌐 Plan language <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>— the app stays in English, the plan shows in this language</span></p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {LANGS.map(([k, l]) => (
                <button type="button" key={k} disabled={!!trBusy} style={chip((plan.lang || "en") === k)} onClick={() => translateTo(k)}>{trBusy === k ? "Translating…" : l}</button>
              ))}
            </div>
            {trMsg && <p style={{ fontSize: ".8rem", fontWeight: 600, color: trMsg.startsWith("✓") ? "#287379" : "#B4442A" }}>{trMsg}</p>}
            {plan.lang && plan.lang !== "en" && <p style={{ fontSize: ".76rem", color: "var(--ink-soft)" }}>Type foods in English — suggestions come in this language{locBusy ? " (loading…)" : ""}. Tap English to go back.</p>}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: ".8rem" }}>
            <b>{plan.days.length === 1 ? "1-day plan" : `${plan.days.length}-day plan`}</b>
            {plan.days.length > 1 && <button type="button" style={chip(false)} onClick={keepOnlyThisDay}>Make it a 1-day plan (keep {plan.days[openDay].label})</button>}
            {plan.days.length < 10 && <button type="button" style={chip(false)} onClick={addDay}>+ Add a day (copy of {plan.days[openDay].label})</button>}
            {plan.days.length > 1 && <button type="button" style={{ ...chip(false), color: "#B4442A" }} onClick={removeDay}>Remove {plan.days[openDay].label}</button>}
          </div>
          <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
            {plan.days.map((x, i) => (
              <button type="button" key={i} onClick={() => setOpenDay(i)} style={{ ...chip(openDay === i), flex: "none", ...(target && Math.abs(x.kcal - target) > target * 0.1 ? { color: "#A5371F" } : {}) }}>
                {x.label} · {x.kcal} kcal
              </button>
            ))}
          </div>
          {target > 0 && (() => {
            const diff = d.kcal - target; const off = Math.abs(diff) > target * 0.1;
            return <p style={{ fontSize: ".86rem", fontWeight: 600, padding: "8px 12px", borderRadius: 10, background: off ? "#FBE9E5" : "#E7F0DC", color: off ? "#A5371F" : "#2E6B3C" }}>{d.label}: {d.kcal} kcal · target {target} kcal · {diff === 0 ? "on target ✓" : `${Math.abs(diff)} kcal ${diff > 0 ? "over" : "under"}${off ? " — adjust portions" : " ✓"}`}</p>;
          })()}
          {(() => {
            const prot = Math.round(d.meals.reduce((a, m) => a + m.items.reduce((b, i) => b + (Number(i.protein) || 0), 0), 0));
            const carbs = Math.round(d.meals.reduce((a, m) => a + (Number(m.carbs) || 0), 0));
            const fat = Math.round(d.meals.reduce((a, m) => a + (Number(m.fat) || 0), 0));
            const lo = kg ? Math.round(kg * 0.8) : 0, hi = kg ? Math.round(kg * 1.0) : 0;
            const lowP = kg > 0 && prot < lo;
            return (
              <p style={{ fontSize: ".82rem", display: "flex", gap: 14, flexWrap: "wrap", color: "var(--ink-soft)" }}>
                <span style={{ fontWeight: 700, color: lowP ? "#A5371F" : "#2E6B3C" }}>Protein {prot} g{kg ? ` (aim ${lo}–${hi} g for ${kg} kg)` : ""}</span>
                {carbs > 0 && <span>Carbs ~{carbs} g</span>}
                {fat > 0 && <span>Fat ~{fat} g</span>}
              </p>
            );
          })()}
          {d.meals.map((m, mi) => (
            <div key={mi} style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 8 }}>
                <p style={{ fontWeight: 700 }}>{m.label} <span style={{ fontWeight: 500, color: "var(--ink-soft)", fontSize: ".8rem" }}>· {m.time}</span></p>
                <p style={{ fontWeight: 700, color: "#287379" }}>{m.kcal} kcal</p>
              </div>
              {m.items.map((it, ii) => (<div key={ii}>
                <div className="adm-item" style={{ display: "grid", gridTemplateColumns: "1fr 120px 74px 24px", gap: 6, marginBottom: 6 }}>
                  <div style={{ position: "relative" }}>
                    <input value={it.name} placeholder="Type a food, e.g. barley" onFocus={() => setSugAt(`${openDay}-${mi}-${ii}`)} onBlur={() => setTimeout(() => setSugAt((v) => (v === `${openDay}-${mi}-${ii}` ? "" : v)), 180)} onChange={(e) => { editItem(openDay, mi, ii, { name: e.target.value, _b: undefined }); setSugAt(`${openDay}-${mi}-${ii}`); }} style={{ width: "100%", boxSizing: "border-box", padding: "7px 10px", border: "1px solid var(--line)", borderRadius: 8, fontSize: ".85rem" }} />
                    {sugAt === `${openDay}-${mi}-${ii}` && suggestFor(it.name).length > 0 && (
                      <div style={{ position: "absolute", zIndex: 30, top: "100%", left: 0, right: -200, marginTop: 4, background: "#fff", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 10px 28px rgba(0,0,0,.14)", overflow: "hidden" }}>
                        {suggestFor(it.name).map((f) => (
                          <button type="button" key={f[0]} onMouseDown={(e) => { e.preventDefault(); pickFood(openDay, mi, ii, f); }} style={{ display: "flex", justifyContent: "space-between", gap: 10, width: "100%", textAlign: "left", padding: "8px 12px", background: "#fff", border: "none", borderBottom: "1px solid var(--line)", cursor: "pointer", fontSize: ".84rem" }}>
                            <span>{loc(f) && locNames?.lang === (plan?.lang || planLang) ? <><b>{loc(f)}</b> <span style={{ color: "var(--ink-soft)", fontSize: ".78rem" }}>({f[1]})</span></> : <b>{f[1]}</b>} <span style={{ color: "var(--ink-soft)" }}>· {f[9] === "serving" ? (locNames?.lang === (plan?.lang || planLang) && locNames?.servings[f[10]]) || f[10] : "per 100 g"}</span></span>
                            <span style={{ fontWeight: 700, color: "#287379", flex: "none" }}>{Math.round(f[4])} kcal</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <input value={it.portion} onChange={(e) => editItem(openDay, mi, ii, { portion: e.target.value })} style={{ padding: "7px 10px", border: "1px solid var(--line)", borderRadius: 8, fontSize: ".85rem" }} />
                  <input type="number" value={it.kcal} onChange={(e) => editItem(openDay, mi, ii, { kcal: Number(e.target.value) || 0 })} style={{ padding: "7px 8px", border: "1px solid var(--line)", borderRadius: 8, fontSize: ".85rem" }} />
                  <button type="button" title="Remove" onClick={() => removeItem(openDay, mi, ii)} style={{ background: "none", border: "none", color: "var(--terracotta)", cursor: "pointer" }}>✕</button>
                </div>
                {warn(it.name).length > 0 && <p style={{ fontSize: ".76rem", fontWeight: 600, color: "#B4442A", margin: "-2px 0 8px" }}>⚠️ {warn(it.name).map((w) => w.text).join(" · ")}</p>}
                {Number(it.kcal) > 1200 && <p style={{ fontSize: ".76rem", fontWeight: 700, color: "#B4442A", margin: "-2px 0 8px" }}>⚠️ {it.kcal} kcal is too high for one item. Check the portion (e.g. &quot;50 g&quot;, &quot;1 katori&quot;) or type the calories.</p>}
                </div>
              ))}
              <button type="button" onClick={() => addItem(openDay, mi)} style={{ background: "none", border: "none", color: "#287379", fontWeight: 700, fontSize: ".8rem", cursor: "pointer", padding: 0 }}>+ Add item</button>
              <textarea rows={1} maxLength={300} value={m.alt || ""} onChange={(e) => setMealNote(openDay, mi, e.target.value)}
                placeholder="📝 Note for this meal (optional) — e.g. soak overnight, or swap with poha"
                style={{ display: "block", width: "100%", marginTop: 8, padding: "8px 10px", border: "1px dashed var(--line)", borderRadius: 10, font: "inherit", fontSize: ".82rem", background: "#FFFDF8", resize: "vertical", boxSizing: "border-box" }} />
            </div>
          ))}
          <div style={{ background: "var(--paper)", borderRadius: 14, padding: 14, fontSize: ".85rem" }}>
            <p style={{ fontWeight: 700, marginBottom: 6 }}>Tips shown with the plan <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>— one per line, change or add your own</span></p>
            <textarea rows={Math.min(10, Math.max(3, plan.tips.length + 1))} value={plan.tips.join("\n")} onChange={(e) => setTipsText(e.target.value)}
              style={{ width: "100%", padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 10, font: "inherit", fontSize: ".85rem", lineHeight: 1.5, background: "#fff", resize: "vertical", boxSizing: "border-box" }} />
          </div>
        </div>
      )}

      {plan && (
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <h2 style={{ fontSize: "1.05rem" }}>Send this plan to a user</h2>
          {!fixedUser && (
            <div className="field" style={{ marginBottom: 0, position: "relative" }}>
              <label>Find user <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>— name, email or phone</span></label>
              <input value={chosen && !q ? `${chosen.name} · ${chosen.email}` : q} onChange={(e) => { setQ(e.target.value); setUserId(""); }} placeholder="Start typing…" />
              {matches.length > 0 && !userId && (
                <div style={{ border: "1px solid var(--line)", borderRadius: 12, marginTop: 6, overflow: "hidden" }}>
                  {matches.map((u) => (
                    <button type="button" key={u.id} onClick={() => { setUserId(u.id); setQ(""); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 14px", background: "#fff", border: "none", borderBottom: "1px solid var(--line)", cursor: "pointer", fontSize: ".86rem" }}>
                      <b>{u.name}</b> · {u.email}{u.phone ? ` · ${u.phone}` : ""}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {fixedUser && <p style={{ fontSize: ".9rem" }}>For <b>{fixedUser.name}</b>{fixedUser.email ? ` · ${fixedUser.email}` : ""}</p>}
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Personal note <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>— shown at the top of their plan. New lines are kept.</span></label>
            <textarea rows={5} maxLength={1500} value={note} style={{ lineHeight: 1.5, resize: "vertical" }} onChange={(e) => setNote(e.target.value)} placeholder={portal ? "e.g. Start with this for 2 weeks. Message me in the chat if you feel low on energy." : "e.g. Start with this for 2 weeks. Message me on WhatsApp if you feel low on energy."} />
          </div>
          {!portal && (
          <div className="field" style={{ marginBottom: 0 }}>
            <label>From <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>— the name the user sees on the plan</span></label>
            <input value={signedAs} maxLength={60} onChange={(e) => setSignedAs(e.target.value)} />
          </div>
          )}
          <div className="field" style={{ marginBottom: 0, maxWidth: 240 }}>
            <label>Start date <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>— optional</span></label>
            <input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
          </div>
          {allWarn.length > 0 && (
            <div style={{ background: "#FFF3EE", border: "1px solid #F3C6B5", borderRadius: 12, padding: "10px 14px", fontSize: ".84rem" }}>
              <p style={{ fontWeight: 700, color: "#A5371F" }}>⚠️ {allWarn.length} item{allWarn.length > 1 ? "s" : ""} may not suit this client. Check before sending:</p>
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{allWarn.slice(0, 8).map((w, i) => <li key={i}>{w}</li>)}</ul>
              {allWarn.length > 8 && <p style={{ marginTop: 4, color: "var(--ink-soft)" }}>…and {allWarn.length - 8} more.</p>}
            </div>
          )}
          {msg && <p style={{ fontSize: ".88rem", color: msg.ok ? "#256B3C" : "var(--terracotta)", fontWeight: 600 }}>{msg.text}</p>}
          <div><button type="button" className="pill pill-primary" disabled={busy || !chosen} onClick={assign}>{busy ? "Saving…" : editId ? "Save changes" : "Assign plan"}</button></div>
        </div>
      )}
    </div>
  );
}
