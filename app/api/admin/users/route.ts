import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { adminFromRequest, denied } from "@/lib/adminGuard";
import { listAllUsers, getUserById, getConsultationsForUser, getAppointmentsForUser, getJSON, deleteUserAccount, setUserPhone, createAppointment, saveAppointment, listApprovedDietitians, getSiteContent } from "@/lib/kv";
import { getAdminEmails } from "@/lib/email";
import { sendWhatsAppTemplate } from "@/lib/whatsapp";
import { getEntitlement, saveEntitlement, listUserPlans, saveUserPlans, AssignedPlan, sevenDayAccess } from "@/lib/plans";
import { listBackups, restoreBackup, weightLog, appBody } from "@/lib/appBackup";
import type { PlanDay, PlanMeal } from "@/lib/planGenerator";
import { suggestCurrent } from "@/lib/planSuggest";
import { getMeta, listMessages, chatOpen, isPaid, planAllowed, addMessage } from "@/lib/consultChat";
import { getRating, wasAsked } from "@/lib/ratings";
import { sentTo, logSent } from "@/lib/sentLog";
import { purgeBooking } from "@/lib/purgeBooking";
import { stateKey } from "@/lib/appBackup";
import type { Appointment, User } from "@/lib/kv";
import { implausiblePlan } from "@/lib/planCheck";

// Everything that has happened with one client, in order — for the
// "Client journey" card in Admin › Users.
async function journey(user: User, appointments: Appointment[]) {
  const st = (await getJSON<{ state?: Record<string, unknown>; updatedAt?: number }>(stateKey(user.id)).catch(() => null)) || {};
  const S = (st.state || {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
  const plan = (S.plan || null) as { title?: string; dt?: { title?: string } } | null;
  const days = [...Object.keys((S.food as object) || {}), ...Object.keys((S.track as object) || {})].sort();
  const app = st.state ? {
    onboarded: !!S.onboarded, goal: String(S.goal || ""), conds: arr(S.conds), otherCond: String(S.otherCond || ""),
    pref: String(S.pref || ""), kg: Number(S.kg) || 0, allergies: arr(S.allergies).length ? arr(S.allergies) : (S.allergies ? [String(S.allergies)] : []),
    activity: String(S.activity || ""),
    // With a health condition the app keeps the free plan locked (only a dietitian's plan shows), so don't report it as "has a plan".
    planTitle: plan ? (plan.dt ? String(plan.dt.title || "Plan from your dietitian") : arr(S.conds).length ? "" : String(plan.title || "Plan")) : "",
    planLocked: !!plan && !plan.dt && arr(S.conds).length > 0,
    lastActive: days[days.length - 1] || "", savedAt: st.updatedAt || 0,
  } : null;
  const bookings = await Promise.all([...appointments].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).map(async (a) => {
    const [meta, msgs, rating, asked] = await Promise.all([getMeta(a.id), listMessages(a.id).catch(() => []), getRating(a.id).catch(() => null), wasAsked(a.id).catch(() => false)]);
    const firstDt = msgs.find((m) => m.from === "dietitian");
    return {
      id: a.id, dietitianName: a.dietitianName, date: a.date, time: a.time, status: a.status, createdAt: a.createdAt,
      payment: a.payment ? { amount: a.payment.amount, status: a.payment.status, checkedBy: a.payment.checkedBy || "", checkedAt: a.payment.checkedAt || "" } : null,
      open: chatOpen(a), paid: isPaid(a), planOk: planAllowed(a), free: a.free ? { by: a.free.by, reason: a.free.reason } : null,
      chat: {
        client: msgs.filter((m) => m.from === "client").length, dietitian: msgs.filter((m) => m.from === "dietitian").length, team: msgs.filter((m) => m.from === "team").length,
        firstDtAt: firstDt?.at || 0, lastAt: meta.lastAt || 0, lastFrom: meta.lastFrom || "", clientRead: meta.clientRead || 0,
        recent: msgs.slice(-6).map((m) => ({ from: m.from, text: m.img && !m.text ? "📷 Photo" : m.text.slice(0, 220), at: m.at })),
      },
      rating: rating ? { stars: rating.stars, comment: rating.comment } : null, ratingAsked: asked,
    };
  }));
  const ph = user.phone || (await bestPhone(user)).phone;
  const sent = (await sentTo(user.email, ph).catch(() => [])).slice(0, 25);
  // Dietitians the owner can pick when recording a payment made outside the app.
  const [site, approved] = await Promise.all([getSiteContent().catch(() => null), listApprovedDietitians().catch(() => [])]);
  const dietitians = [{ id: "dr-astha", name: site?.asthaName || "Dt. Astha Jadeja" }, ...approved.map((d) => ({ id: d.id, name: d.name }))];
  return { joinedVia: user.google ? "Google" : "email & password", app, bookings, sent, dietitians };
}

export const dynamic = "force-dynamic";

const txt = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const num = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));

// Mobile number: from the account, else the latest consultation form, else the
// app's saved profile — older accounts were made before the number was required.
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "").slice(-10);
async function bestPhone(u: { id: string; phone?: string }, consults?: { raw?: Record<string, unknown>; createdAt: string }[]) {
  if (u.phone) return { phone: digits(u.phone) || u.phone, phoneFrom: "account" };
  const cs = consults || (await getConsultationsForUser(u.id).catch(() => []));
  const c = [...cs].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).find((x) => digits(x.raw?.phone).length === 10);
  if (c) return { phone: digits(c.raw?.phone), phoneFrom: "consultation" };
  const st = await getJSON<{ state?: { phone?: string } }>(`app_state:${u.id}`).catch(() => null);
  if (st?.state?.phone && digits(st.state.phone).length === 10) return { phone: digits(st.state.phone), phoneFrom: "app" };
  return { phone: "", phoneFrom: "" };
}

// GET            → all users with plan/access summary
// GET ?id=<uid>  → one user with plans, consultations and appointments
export async function GET(req: NextRequest) {
  if (!(await adminFromRequest(req, "users"))) return denied();
  const id = req.nextUrl.searchParams.get("id");
  if (id) {
    const user = await getUserById(id);
    if (!user) return NextResponse.json({ error: "User not found." }, { status: 404 });
    const [ent, plans, consultations, appointments, backup] = await Promise.all([
      getEntitlement(id), listUserPlans(id), getConsultationsForUser(id).catch(() => []), getAppointmentsForUser(id).catch(() => []),
      listBackups(id).catch(() => ({ current: null, older: [] })),
    ]);
    const latest = [...consultations].sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt))[0];
    const [wts, body] = await Promise.all([weightLog(id).catch(() => []), appBody(id).catch(() => null)]);
    // Calories follow the client's latest logged weight, not just the weight on the form.
    const { suggest: sug, progress } = suggestCurrent(latest, body, wts);
    // What the plan maker should keep in mind: from the user's latest consultation form.
    const client = latest ? {
      goal: sug?.goal, diet: sug?.diet, kcal: sug?.kcal || 0, basis: sug?.basis || "",
      conditions: (latest.conditions || []).map(String).filter(Boolean),
      allergens: ((latest as unknown as { allergens?: unknown[] }).allergens || []).map(String).filter(Boolean),
    } : null;
    return NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt, ...(await bestPhone(user, consultations)) },
      ent, access: sevenDayAccess(ent), plans, consultations, appointments, backup, suggest: sug, client, weights: wts, progress,
      journey: await journey(user, appointments).catch((e) => { console.error("journey failed", e); return null; }),
    });
  }
  const users = await listAllUsers();
  const rows = await Promise.all(users.map(async (u) => {
    const [ent, plans, ph] = await Promise.all([getEntitlement(u.id), listUserPlans(u.id), bestPhone(u)]);
    return {
      id: u.id, name: u.name, email: u.email, createdAt: u.createdAt, ...ph,
      freeUsed: ent.freeUsed, grants: ent.grants, plans: plans.length, access: sevenDayAccess(ent).reason,
    };
  }));
  rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return NextResponse.json({ users: rows });
}

function cleanMeal(m: Record<string, unknown>): PlanMeal {
  const items = (Array.isArray(m.items) ? m.items : []).slice(0, 10).map((i: Record<string, unknown>) => ({
    name: txt(i.name, 80), portion: txt(i.portion, 40), kcal: num(i.kcal), protein: Math.max(0, Number(i.protein) || 0),
  })).filter((i: { name: string }) => i.name);
  const kcal = items.reduce((s: number, i: { kcal: number }) => s + i.kcal, 0);
  return {
    slot: txt(m.slot, 20) || "meal",
    label: txt(m.label, 30) || "Meal",
    time: txt(m.time, 12),
    title: txt(m.title, 200) || items.map((i: { name: string }) => i.name).join(" + "),
    items,
    kcal: kcal || num(m.kcal),
    protein: Math.round(items.reduce((s: number, i: { protein: number }) => s + i.protein, 0)) || num(m.protein),
    carbs: num(m.carbs), fat: num(m.fat), fibre: num(m.fibre),
    alt: txt(m.alt, 300),
  };
}

export async function POST(req: NextRequest) {
  const session = await adminFromRequest(req, "users");
  if (!session) return denied();
  const b = await req.json().catch(() => null);
  const userId = txt(b?.userId, 60);
  const user = userId ? await getUserById(userId) : null;
  if (!user) return NextResponse.json({ error: "User not found." }, { status: 404 });
  const by = session.name || session.email;
  const now = new Date().toISOString();

  if (b.action === "logWhatsApp") {
    const ph = user.phone || (await bestPhone(user)).phone;
    if (ph) await logSent(ph, { via: "whatsapp", what: `${txt(b.what, 60) || "Message"} (opened by ${by})`, ok: true });
    return NextResponse.json({ ok: true });
  }

  // Paid outside the app (cash, another UPI, bank): the owner records it.
  // With a booking → that booking is marked paid. Without one → a paid booking
  // is made with the chosen dietitian, so the chat opens and a custom plan can be sent.
  if (b.action === "recordPayment") {
    if (!(await adminFromRequest(req, "dashboard"))) return denied();
    const amount = Math.max(0, Math.round(Number(b.amount) || 0));
    const how = txt(b.how, 40) || "Cash";
    const note = txt(b.note, 120);
    const mine = await getAppointmentsForUser(user.id).catch(() => []);
    const now = new Date().toISOString();
    const payment = { amount, utr: `${how.toUpperCase()}${note ? ` · ${note}` : ""}`.slice(0, 60), status: "verified" as const, checkedAt: now, checkedBy: by };
    let appt = b.apptId ? mine.find((a) => a.id === txt(b.apptId, 80)) : undefined;
    if (b.apptId && !appt) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    if (appt) {
      appt.payment = payment;
      appt.status = "booked";
      await saveAppointment(appt);
    } else {
      const dtId = txt(b.dietitianId, 80);
      const site = await getSiteContent().catch(() => null);
      const dts = [{ id: "dr-astha", name: site?.asthaName || "Dt. Astha Jadeja" }, ...(await listApprovedDietitians().catch(() => [])).map((d) => ({ id: d.id, name: d.name }))];
      const dt = dts.find((d) => d.id === dtId);
      if (!dt) return NextResponse.json({ error: "Pick a dietitian." }, { status: 400 });
      const ist = new Date(Date.now() + 5.5 * 36e5);
      const h = ist.getUTCHours(), m = ist.getUTCMinutes();
      appt = {
        id: crypto.randomUUID(), userId: user.id, userName: user.name, dietitianId: dt.id, dietitianName: dt.name,
        date: ist.toISOString().slice(0, 10), time: `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`,
        status: "booked", createdAt: now, payment,
      };
      await createAppointment(appt);
    }
    await addMessage(appt.id, "team", `✅ Payment${amount ? ` of ₹${amount}` : ""} received. Your consultation with ${appt.dietitianName} is confirmed and the chat is now open.`).catch(() => {});
    return NextResponse.json({ ok: true, apptId: appt.id });
  }

  if (b.action === "deleteBooking") {
    const id = txt(b.apptId, 80);
    const own = (await getAppointmentsForUser(user.id).catch(() => [])).some((a) => a.id === id);
    if (!id || !own) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    await purgeBooking(id);
    return NextResponse.json({ ok: true });
  }

  if (b.action === "setPhone") {
    const r = await setUserPhone(user.id, String(b.phone || ""));
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true, phone: r.phone });
  }

  if (b.action === "restoreBackup") {
    const ok = await restoreBackup(user.id, Math.max(0, Math.floor(Number(b.index) || 0)));
    if (!ok) return NextResponse.json({ error: "That backup copy wasn't found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  }

  if (b.action === "grant" || b.action === "revoke" || b.action === "resetFree") {
    const ent = await getEntitlement(userId);
    if (b.action === "grant") {
      const n = Math.min(10, Math.max(1, num(b.count) || 1));
      ent.grants += n;
      ent.grantLog.push({ at: now, by, note: txt(b.note, 120) || `Granted ${n} free 7-day plan${n > 1 ? "s" : ""}`, kind: "grant" });
    } else if (b.action === "revoke") {
      ent.grants = 0;
      ent.grantLog.push({ at: now, by, note: "Removed unused grants", kind: "revoke" });
    } else {
      ent.freeUsed = false;
      ent.freeUsedAt = "";
      ent.grantLog.push({ at: now, by, note: "First free plan made available again", kind: "grant" });
    }
    await saveEntitlement(userId, ent);
    return NextResponse.json({ ok: true, ent, access: sevenDayAccess(ent) });
  }

  if (b.action === "assign") {
    const p = b.plan || {};
    const days: PlanDay[] = (Array.isArray(p.days) ? p.days : []).slice(0, 10).map((d: Record<string, unknown>, i: number) => {
      const meals = (Array.isArray(d.meals) ? d.meals : []).slice(0, 8).map(cleanMeal);
      const t = meals.reduce((a: { kcal: number; protein: number; carbs: number; fat: number; fibre: number }, m: PlanMeal) => ({ kcal: a.kcal + m.kcal, protein: a.protein + m.protein, carbs: a.carbs + m.carbs, fat: a.fat + m.fat, fibre: a.fibre + m.fibre }), { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 });
      return { day: i + 1, label: txt(d.label, 20) || `Day ${i + 1}`, meals, ...t };
    });
    if (!days.length || !days.some((d) => d.meals.length)) return NextResponse.json({ error: "The plan has no meals." }, { status: 400 });
    { const bad = implausiblePlan(days); if (bad) return NextResponse.json({ error: bad }, { status: 400 }); }
    const plan: AssignedPlan = {
      id: crypto.randomUUID().slice(0, 10),
      userId,
      title: txt(p.title, 100) || `Plan for ${user.name}`,
      goal: p.goal || "better",
      diet: p.diet || "veg",
      region: p.region || "mixed",
      conditions: Array.isArray(p.conditions) ? p.conditions.slice(0, 4) : [],
      targetKcal: num(p.targetKcal) || Math.round(days.reduce((s, d) => s + d.kcal, 0) / days.length),
      days,
      tips: (Array.isArray(p.tips) ? p.tips : []).map((t: unknown) => txt(t, 300)).filter(Boolean).slice(0, 12),
      source: txt(p.source, 120) || "Prepared by your Health365 dietitian",
      createdAt: now,
      note: String(b.note ?? "").replace(/\r/g, "").trim().slice(0, 1500),
      assignedBy: txt(b.signedAs, 60) || by,
      assignedAt: now,
      startsOn: /^\d{4}-\d{2}-\d{2}$/.test(String(b.startsOn || "")) ? String(b.startsOn) : "",
      active: true,
    };
    const plans = await listUserPlans(userId);
    // Editing a plan that was already sent: replace it in place (same id,
    // same "from" name, same active state) instead of adding a new one.
    const old = b.replaceId ? plans.find((x) => x.id === String(b.replaceId)) : undefined;
    if (b.replaceId && !old) return NextResponse.json({ error: "That plan wasn't found — it may have been deleted." }, { status: 404 });
    if (old) {
      const upd: AssignedPlan = { ...old, ...plan, id: old.id, createdAt: old.createdAt, assignedAt: old.assignedAt, assignedBy: old.assignedBy, byDietitian: old.byDietitian, active: old.active, note: plan.note, startsOn: plan.startsOn || old.startsOn, updatedAt: now, editedBy: by } as AssignedPlan;
      await saveUserPlans(userId, plans.map((x) => (x.id === old.id ? upd : x)));
      return NextResponse.json({ ok: true, plan: upd, updated: true });
    }
    // Only one active plan at a time — the newest one is what the app shows.
    await saveUserPlans(userId, [plan, ...plans.map((x) => ({ ...x, active: false }))]);
    const ph = user.phone || (await bestPhone(user)).phone;
    if (ph) {
      sendWhatsAppTemplate({
        to: ph,
        templateName: process.env.WHATSAPP_TEMPLATE_DIETITIAN_PLAN || "health365_dietitian_plan",
        bodyParams: [user.name.split(" ")[0], by],
      }).catch(() => {});
    }
    return NextResponse.json({ ok: true, plan });
  }

  if (b.action === "deletePlan" || b.action === "activatePlan") {
    const planId = txt(b.planId, 20);
    let plans = await listUserPlans(userId);
    if (b.action === "deletePlan") plans = plans.filter((x) => x.id !== planId);
    else plans = plans.map((x) => ({ ...x, active: x.id === planId }));
    await saveUserPlans(userId, plans);
    return NextResponse.json({ ok: true, plans });
  }

  // Permanently delete the account and everything linked to it (same as the
  // user's own "Delete my account"). The admin must type the user's email.
  if (b.action === "deleteUser") {
    if (txt(b.confirm, 200).toLowerCase() !== user.email.toLowerCase()) {
      return NextResponse.json({ error: "Type the user's email exactly to confirm." }, { status: 400 });
    }
    const protectedEmails = [...getAdminEmails(), session.email].map((e) => (e || "").toLowerCase());
    if (protectedEmails.includes(user.email.toLowerCase())) {
      return NextResponse.json({ error: "This is an admin account — it can't be deleted from here." }, { status: 400 });
    }
    const removed = await deleteUserAccount(userId);
    console.log(`[admin] ${by} deleted user ${user.email}`);
    return NextResponse.json({ ok: true, removed });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
