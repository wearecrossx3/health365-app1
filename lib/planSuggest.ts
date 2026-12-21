import type { Consultation } from "./kv";
import type { AppBody } from "./appBackup";
import { dailyTarget, type Goal } from "./kcalTarget";

// Starting values for a dietitian's plan, from the client's consultation form:
// goal, food type, conditions and a calorie target (Mifflin-St Jeor BMR ×
// activity, with the same BMI-aware rule as the client app — see kcalTarget.ts). The dietitian can change any of it.
export interface PlanSuggest { goal: string; diet: string; conditions: string[]; kcal: number; basis: string }

const num = (v: unknown) => parseFloat(String(v ?? "").replace(/[^\d.]/g, "")) || 0;
const ACT: [RegExp, number, string][] = [[/very/i, 1.725, "Very active"], [/light/i, 1.375, "Lightly active"], [/active/i, 1.55, "Active"], [/sedent/i, 1.2, "Sedentary"]];
const COND: [RegExp, string][] = [[/diab|sugar/i, "diabetes"], [/pcos|pcod/i, "pcos"], [/thyro/i, "thyroid"], [/chol|lipid|heart/i, "cholesterol"], [/digest|gut|ibs|acid/i, "digestive"], [/weight/i, "weight"], [/cancer|onco/i, "oncology"]];

export function suggestFromConsultation(c: Consultation | undefined | null): PlanSuggest | null {
  if (!c) return null;
  const r = (c.raw || {}) as Record<string, unknown>;
  const g = String(c.goal || r.goal || "");
  const goal = /lose/i.test(g) ? "lose" : /gain/i.test(g) ? "gain" : /maintain/i.test(g) ? "maintain" : "better";
  const d = String(c.dietType || r.dietType || "");
  const diet = /vegan/i.test(d) ? "vegan" : /jain/i.test(d) ? "jain" : /egg/i.test(d) ? "eggetarian" : /non/i.test(d) ? "nonveg" : "veg";
  const conditions = [...new Set((c.conditions || []).map((x) => COND.find(([re]) => re.test(String(x)))?.[1]).filter(Boolean) as string[])].slice(0, 4);

  const kg = num(r.weight ?? r.weightKg), cm = num(r.height ?? r.heightCm), age = num(r.age);
  const male = /^m/i.test(String(r.gender || r.sex || ""));
  const act = ACT.find(([re]) => re.test(String(r.activity || ""))) || [null, 1.2, "Sedentary"];
  let kcal = 0; let basis = "";
  if (kg >= 25 && kg <= 250 && cm >= 100 && cm <= 230 && age >= 10 && age <= 100) {
    // same rule as the client's app, so the dietitian sees the same target the client sees
    const t = dailyTarget({ kg, cm, age, male, activity: act[1], goal: goal as Goal, conditions });
    kcal = t.kcal;
    basis = `${kg} kg · ${cm} cm · ${age} yrs · ${male ? "Male" : "Female"} · ${act[2]} · BMI ${t.bmi}${t.note ? " · " + t.note : ""}`;
  }
  return { goal, diet, conditions, kcal, basis };
}

// Weight change since the plan was first worked out, and the target at each weight.
export interface WeightProgress { startKg: number; startAt: string; nowKg: number; nowAt: string; startKcal: number; nowKcal: number }

const APP_ACT: Record<string, [number, string]> = { sedentary: [1.2, "Sedentary"], light: [1.375, "Lightly active"], active: [1.55, "Active"], high: [1.725, "Very active"] };

// Same as suggestFromConsultation, but the calorie target uses the client's
// LATEST weight (from their weight log in the app), and their current app
// details where the form is missing something. Also says how the weight moved.
export function suggestCurrent(
  c: Consultation | undefined | null,
  body: AppBody | null,
  weights: { d: string; kg: number }[],
): { suggest: PlanSuggest | null; progress: WeightProgress | null } {
  const base = suggestFromConsultation(c);
  const r = ((c && c.raw) || {}) as Record<string, unknown>;
  const formKg = num(r.weight ?? r.weightKg);
  const last = weights.length ? weights[weights.length - 1] : null;
  const nowKg = last?.kg || body?.kg || formKg;
  const cm = num(r.height ?? r.heightCm) || body?.cm || 0;
  const age = num(r.age) || body?.age || 0;
  const sexRaw = String(r.gender || r.sex || "");
  const male = sexRaw ? /^m/i.test(sexRaw) : !!body?.male;
  const formAct = ACT.find(([re]) => re.test(String(r.activity || "")));
  const appAct = body?.activity ? APP_ACT[body.activity] : undefined;
  const act: [number, string] = formAct ? [formAct[1], formAct[2]] : appAct || [1.2, "Sedentary"];
  const goal = (base?.goal || (/lose|gain|maintain|better|condition/.test(body?.goal || "") ? body!.goal : "better")) as Goal;
  const conditions = base?.conditions?.length ? base.conditions : (body?.conditions || []).slice(0, 4);
  const ok = (kg: number) => kg >= 25 && kg <= 250 && cm >= 100 && cm <= 230 && age >= 10 && age <= 100;
  if (!ok(nowKg)) return { suggest: base, progress: null };

  const t = dailyTarget({ kg: nowKg, cm, age, male, activity: act[0], goal, conditions });
  const suggest: PlanSuggest = {
    goal: base?.goal || goal,
    diet: base?.diet || "veg",
    conditions,
    kcal: t.kcal,
    basis: `${nowKg} kg${last ? ` (latest, ${last.d.slice(0, 10)})` : ""} · ${cm} cm · ${age} yrs · ${male ? "Male" : "Female"} · ${act[1]} · BMI ${t.bmi}${t.note ? " · " + t.note : ""}`,
  };
  // Starting point: the weight on the consultation form, else the first weight logged.
  const startKg = formKg || weights[0]?.kg || 0;
  const startAt = formKg ? String(c?.createdAt || "").slice(0, 10) : weights[0]?.d.slice(0, 10) || "";
  let progress: WeightProgress | null = null;
  if (ok(startKg) && last && Math.abs(startKg - nowKg) >= 0.1) {
    const s0 = dailyTarget({ kg: startKg, cm, age, male, activity: act[0], goal, conditions });
    progress = { startKg, startAt, nowKg, nowAt: last.d.slice(0, 10), startKcal: s0.kcal, nowKcal: t.kcal };
  }
  return { suggest, progress };
}
