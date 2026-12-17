// Daily calorie target — the single rule used everywhere (client app, dietitian portal, admin).
// The client app (public/m/index.html, makePlan) uses the same steps; keep the two in step.
//   BMR (Mifflin-St Jeor) = 10·kg + 6.25·cm − 5·age + (male ? 5 : −161)
//   TDEE = BMR × activity (1.2 sedentary · 1.375 light · 1.55 active · 1.725 very active)
//   Lose: TDEE − 500 (never below 1500 men / 1200 women), but not if BMI is already under 18.5
//   Gain: TDEE + 350, but not if BMI is 25 or more
//   Otherwise: BMI ≥ 25 (or "weight" condition) → gentle loss (−300, or −400 for a condition plan);
//              BMI < 18.5 → +250; else maintenance. Cancer care always stays at maintenance.
//   Under 18: maintenance (no cutting or bulking for a growing body).
//   Rounded to the nearest 50.
export type Goal = "lose" | "gain" | "better" | "maintain" | "condition";
export interface TargetIn { kg: number; cm: number; age: number; male: boolean; activity: number; goal: Goal; conditions: string[] }
export interface TargetOut { kcal: number; bmi: number; bmr: number; tdee: number; mode: "lose" | "gain" | "maintain"; note?: string }

export function dailyTarget(x: TargetIn): TargetOut {
  const bmi = x.kg / Math.pow(x.cm / 100, 2);
  const bmr = 10 * x.kg + 6.25 * x.cm - 5 * x.age + (x.male ? 5 : -161);
  const tdee = bmr * x.activity;
  const floor = x.male ? 1500 : 1200;
  const cs = x.conditions || [];
  let kcal = tdee, mode: TargetOut["mode"] = "maintain", note: string | undefined;
  if (cs.includes("oncology")) note = "Cancer care: calories kept at maintenance (follow with the oncologist's approval).";
  else if (x.age < 18) note = "Under 18: calories kept at maintenance for healthy growth; plan any weight change with a dietitian or doctor.";
  else if (x.goal === "lose") { if (bmi < 18.5) note = "BMI is already below the healthy range, so calories stay at maintenance."; else { mode = "lose"; kcal = Math.max(floor, tdee - 500); } }
  else if (x.goal === "gain") { if (bmi >= 25) note = "BMI is above the healthy range, so calories stay at maintenance."; else { mode = "gain"; kcal = tdee + 350; } }
  else if (bmi >= 25 || cs.includes("weight")) { mode = "lose"; kcal = Math.max(floor, tdee - (x.goal === "better" || x.goal === "maintain" ? 300 : 400)); }
  else if (bmi < 18.5) { mode = "gain"; kcal = tdee + 250; }
  return { kcal: Math.round(kcal / 50) * 50, bmi: Math.round(bmi * 10) / 10, bmr: Math.round(bmr), tdee: Math.round(tdee), mode, note };
}
