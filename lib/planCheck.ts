// Last check before a plan reaches a client: catch calorie numbers that can't be right
// (e.g. a portion typed as "50" read as 50 servings). Returns a message to show, or null.
type Item = { name?: unknown; portion?: unknown; kcal?: unknown };
type Meal = { label?: unknown; items?: unknown; kcal?: unknown };
type Day = { label?: unknown; meals?: unknown; kcal?: unknown };

export function implausiblePlan(days: unknown): string | null {
  for (const d of (Array.isArray(days) ? days : []) as Day[]) {
    const meals = (Array.isArray(d?.meals) ? d.meals : []) as Meal[];
    for (const m of meals) {
      for (const it of (Array.isArray(m?.items) ? m.items : []) as Item[]) {
        const k = Number(it?.kcal) || 0;
        if (k > 1200 || k < 0) return `Please check ${String(d?.label || "a day")} · ${String(m?.label || "a meal")}: "${String(it?.name || "item")}" (${String(it?.portion || "")}) shows ${k} kcal, which can't be right for one item.`;
      }
      const mk = Number(m?.kcal) || 0;
      if (mk > 2500) return `Please check ${String(d?.label || "a day")} · ${String(m?.label || "a meal")}: ${mk} kcal for one meal looks wrong.`;
    }
    const dk = Number(d?.kcal) || meals.reduce((s, m) => s + (Number(m?.kcal) || 0), 0);
    if (dk > 5000) return `Please check ${String(d?.label || "a day")}: ${dk} kcal for one day looks wrong.`;
  }
  return null;
}
