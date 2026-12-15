import { getJSON, setJSON } from "./kv";

// Short tags the team shows on dietitians in the app and website (e.g. "Lead Dietitian", "Top Rated").
// Set in Admin › Dietitians. Dt. Astha is "Lead Dietitian" unless changed.
const KEY = "dt_tags";
export const TAG_SUGGESTIONS = ["Lead Dietitian", "Top Rated", "Senior Dietitian", "New", "Diabetes Expert", "PCOS Expert", "Weight Loss Expert", "Thyroid Expert"];
const DEFAULTS: Record<string, string[]> = { "dr-astha": ["Lead Dietitian"] };

export async function allTags(): Promise<Record<string, string[]>> {
  const saved = (await getJSON<Record<string, string[]>>(KEY).catch(() => null)) || {};
  return { ...DEFAULTS, ...saved };
}
export async function tagsFor(id: string): Promise<string[]> { return (await allTags())[id] || []; }
export async function setTags(id: string, tags: unknown) {
  const clean = (Array.isArray(tags) ? tags : []).map((t) => String(t).replace(/\s+/g, " ").trim().slice(0, 24)).filter(Boolean).slice(0, 3);
  const saved = (await getJSON<Record<string, string[]>>(KEY).catch(() => null)) || {};
  saved[id] = clean;
  await setJSON(KEY, saved);
  return clean;
}
