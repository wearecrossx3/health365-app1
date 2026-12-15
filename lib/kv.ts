import Redis from "ioredis";
import type { Coupon } from "./couponMath";

// Vercel's Redis product (the current one, replacing the older "KV"
// product) gives you a single REDIS_URL connection string — not the
// KV_REST_API_URL / KV_REST_API_TOKEN pair the old @vercel/kv package
// expected. This talks to it directly with ioredis instead.

const globalForRedis = globalThis as unknown as { __redis?: Redis };

function client(): Redis {
  if (!process.env.REDIS_URL) {
    throw new Error(
      "Missing REDIS_URL environment variable — attach a Redis store to this project in Vercel's Storage tab."
    );
  }
  if (!globalForRedis.__redis) {
    globalForRedis.__redis = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 3,
    });
  }
  return globalForRedis.__redis;
}

async function getJSON<T>(key: string): Promise<T | null> {
  const raw = await client().get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
async function setJSON(key: string, value: unknown): Promise<void> {
  await client().set(key, JSON.stringify(value));
}

// Shared with the newer feature modules (offers, blog, plans, nudges, foods)
// so they use the same single Redis connection.
export { client as redis, getJSON, setJSON };

export interface User {
  id: string;
  email: string;
  name: string;
  phone?: string;
  passwordHash: string;
  createdAt: string;
  google?: boolean; // has signed in with Google (may not know a password)
}

export interface Consultation {
  id: string;
  userId: string;
  goal: string;
  dietType: string;
  allergens: string[];
  conditions: string[];
  raw: Record<string, unknown>;
  createdAt: string;
  status: "submitted" | "reviewed";
}

const userKey = (email: string) => `user:${email.toLowerCase()}`;
const userByIdKey = (id: string) => `user_id:${id}`;
const userPhoneKey = (phone: string) => `user_phone:${phone}`;
const consultationKey = (id: string) => `consultation:${id}`;
const userConsultationsKey = (userId: string) => `user_consultations:${userId}`;

export async function getUserByEmail(email: string): Promise<User | null> {
  return getJSON<User>(userKey(email));
}

export async function getUserById(id: string): Promise<User | null> {
  return getJSON<User>(userByIdKey(id));
}

export async function createUser(user: User): Promise<void> {
  await setJSON(userKey(user.email), user);
  await setJSON(userByIdKey(user.id), user);
  if (user.phone) await client().set(userPhoneKey(user.phone), user.id);
}

// One account per mobile number. Uses the phone index first; accounts made
// before the index existed are found with a one-off scan (and indexed then).
export async function getUserIdByPhone(phone: string): Promise<string | null> {
  const id = await client().get(userPhoneKey(phone));
  if (id) return id;
  const all = await listAllUsers();
  const digits = (v: string) => {
    let d = String(v || "").replace(/\D/g, "");
    if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
    if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
    return d;
  };
  const hit = all.find((u) => u.phone && digits(u.phone) === phone);
  if (hit) {
    await client().set(userPhoneKey(phone), hit.id);
    return hit.id;
  }
  return null;
}

// Add or change the mobile number on an account (used by dietitians who
// signed up with Google or skipped the number). One account per number.
export async function setUserPhone(userId: string, raw: string): Promise<{ ok: true; phone: string } | { ok: false; error: string }> {
  const { normalizePhone, PHONE_ERROR } = await import("./phone");
  const phone = normalizePhone(raw);
  if (!phone) return { ok: false, error: PHONE_ERROR };
  const user = await getUserById(userId);
  if (!user) return { ok: false, error: "Account not found." };
  if (user.phone === phone) return { ok: true, phone };
  const owner = await getUserIdByPhone(phone);
  if (owner && owner !== userId) return { ok: false, error: "This mobile number is already used by another Health365 account." };
  if (user.phone) {
    const old = await client().get(userPhoneKey(user.phone));
    if (old === userId) await client().del(userPhoneKey(user.phone));
  }
  user.phone = phone;
  await createUser(user);
  return { ok: true, phone };
}

export async function saveConsultation(c: Consultation): Promise<void> {
  await setJSON(consultationKey(c.id), c);
  await client().lpush(userConsultationsKey(c.userId), c.id);
}

export async function getConsultationsForUser(userId: string): Promise<Consultation[]> {
  const ids = await client().lrange(userConsultationsKey(userId), 0, -1);
  if (ids.length === 0) return [];
  const results = await Promise.all(ids.map((id) => getJSON<Consultation>(consultationKey(id))));
  return results.filter((c): c is Consultation => c !== null);
}

export interface DietitianApplication {
  id: string;
  userId: string;
  name: string;
  email: string;
  qualification: string;
  experienceYears: number;
  specializations: string[];
  languages: string[];
  location: string;
  fee: string;
  about: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  portal?: boolean; // Dietitian portal login (own clients only). Off only when the owner turns it off.
  termsAcceptedAt?: string; // when they accepted the dietitian terms
  termsVersion?: string; // which version (lib/dietitianTerms.ts TERMS_VERSION)
  photoUrl?: string; // profile photo the dietitian uploads in the Dietitian app
  phone?: string; // mobile number given when joining (also saved on their account)
  // Fee / qualification / experience edits wait here until the owner approves them.
  pendingChanges?: { qualification?: string; experienceYears?: number; fee?: string; at: string };
}

const dietitianKey = (id: string) => `dietitian:${id}`;
const dietitianByUserKey = (userId: string) => `dietitian_user:${userId}`;

export async function createOrUpdateDietitianApplication(
  app: DietitianApplication
): Promise<void> {
  await setJSON(dietitianKey(app.id), app);
  await setJSON(dietitianByUserKey(app.userId), app.id);
}

export async function getDietitianApplicationByUserId(
  userId: string
): Promise<DietitianApplication | null> {
  const id = await getJSON<string>(dietitianByUserKey(userId));
  if (!id) return null;
  return getJSON<DietitianApplication>(dietitianKey(id));
}

export async function getDietitianApplicationById(
  id: string
): Promise<DietitianApplication | null> {
  return getJSON<DietitianApplication>(dietitianKey(id));
}

export async function listAllDietitianApplications(): Promise<DietitianApplication[]> {
  const keys = await client().keys("dietitian:*");
  if (keys.length === 0) return [];
  const results = await Promise.all(keys.map((k) => getJSON<DietitianApplication>(k)));
  return results
    .filter((d): d is DietitianApplication => d !== null)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function listApprovedDietitians(): Promise<DietitianApplication[]> {
  const all = await listAllDietitianApplications();
  return all.filter((d) => d.status === "approved");
}

export async function setDietitianStatus(
  id: string,
  status: DietitianApplication["status"]
): Promise<void> {
  const app = await getJSON<DietitianApplication>(dietitianKey(id));
  if (!app) return;
  app.status = status;
  await setJSON(dietitianKey(id), app);
}

export async function deleteDietitianApplication(id: string): Promise<void> {
  const app = await getJSON<DietitianApplication>(dietitianKey(id));
  await client().del(dietitianKey(id));
  if (app) await client().del(dietitianByUserKey(app.userId));
}

// --- Appointments ---

export interface Appointment {
  id: string;
  userId: string;
  userName: string;
  dietitianId: string;
  dietitianName: string;
  date: string; // YYYY-MM-DD
  time: string; // e.g. "10:00 AM"
  status: "booked" | "cancelled";
  createdAt: string;
  // Paid by UPI: the UTR the client typed, checked by the owner in Admin › Payments.
  payment?: { amount: number; utr: string; status: "unverified" | "verified" | "rejected"; checkedAt?: string; checkedBy?: string };
  // Approved without a UPI payment: a 100% coupon, or the owner marked it paid / free.
  free?: { by: string; at: string; reason: string };
}

const UTR_SET = "utr_used";
/** Reserve a UTR. False if it was already used for another booking. */
export async function claimUtr(utr: string): Promise<boolean> {
  return (await client().sadd(UTR_SET, utr)) === 1;
}
export async function releaseUtr(utr: string): Promise<void> {
  await client().srem(UTR_SET, utr);
}
export async function saveAppointment(a: Appointment): Promise<void> {
  await setJSON(`appointment:${a.id}`, a);
}

const appointmentKey = (id: string) => `appointment:${id}`;
const userAppointmentsKey = (userId: string) => `user_appointments:${userId}`;
const dietitianAppointmentsKey = (dietitianId: string) => `dietitian_appointments:${dietitianId}`;

export async function isSlotTaken(dietitianId: string, date: string, time: string): Promise<boolean> {
  const ids = await client().lrange(dietitianAppointmentsKey(dietitianId), 0, -1);
  if (ids.length === 0) return false;
  const appts = await Promise.all(ids.map((id) => getJSON<Appointment>(appointmentKey(id))));
  return appts.some((a) => a && a.status === "booked" && a.date === date && a.time === time);
}

export async function createAppointment(a: Appointment): Promise<void> {
  await setJSON(appointmentKey(a.id), a);
  await client().lpush(userAppointmentsKey(a.userId), a.id);
  await client().lpush(dietitianAppointmentsKey(a.dietitianId), a.id);
}

/** Move a booking (with its whole chat) to another dietitian. */
export async function transferAppointment(id: string, toId: string, toName: string): Promise<Appointment | null> {
  const a = await getJSON<Appointment>(appointmentKey(id));
  if (!a) return null;
  await client().lrem(dietitianAppointmentsKey(a.dietitianId), 0, id);
  await client().lpush(dietitianAppointmentsKey(toId), id);
  const moved: Appointment = { ...a, dietitianId: toId, dietitianName: toName };
  await setJSON(appointmentKey(id), moved);
  return moved;
}

export async function getAppointmentsForUser(userId: string): Promise<Appointment[]> {
  const ids = await client().lrange(userAppointmentsKey(userId), 0, -1);
  if (ids.length === 0) return [];
  const results = await Promise.all(ids.map((id) => getJSON<Appointment>(appointmentKey(id))));
  return results.filter((a): a is Appointment => a !== null);
}

export async function getAppointmentsForDietitian(dietitianId: string): Promise<Appointment[]> {
  const ids = await client().lrange(dietitianAppointmentsKey(dietitianId), 0, -1);
  if (ids.length === 0) return [];
  const results = await Promise.all(ids.map((id) => getJSON<Appointment>(appointmentKey(id))));
  return results.filter((a): a is Appointment => a !== null);
}

export async function listAllAppointments(): Promise<Appointment[]> {
  const keys = await client().keys("appointment:*");
  if (keys.length === 0) return [];
  const results = await Promise.all(keys.map((k) => getJSON<Appointment>(k)));
  return results
    .filter((a): a is Appointment => a !== null)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

// --- Editable site content (Dr. Astha's profile, hero stat, etc.) ---
// Lets the site owner update real text/photos from /admin/content
// instead of asking for a code change every time.

export interface SectionVisibility {
  stats: boolean;
  goals: boolean;
  about: boolean;
  conditions: boolean;
  how: boolean;
  dietitian: boolean;
  testimonials: boolean;
  join: boolean;
  oncology: boolean;
}

export interface SiteContent {
  asthaName: string;
  asthaRole: string;
  asthaQuote: string;
  asthaBio: string;
  asthaQualifications: string;
  asthaPhotoUrl: string;
  // Shown on the Dietitians directory profile card specifically (separate
  // from the homepage bio above) — specializations/languages are typed as
  // comma-separated text so a non-technical admin can edit them as one
  // plain field rather than a tag picker.
  asthaSpecializations: string;
  asthaLanguages: string;
  asthaExperienceYears: string;
  asthaLocation: string;
  asthaFee: string;
  heroStatNumber: string;
  heroStatLabel: string;
  heroImageUrl: string;
  heroImageUrl2: string;
  heroImageUrl3: string;
  goalLabels: string[];
  logoUrlLight: string;
  logoUrlDark: string;
  themeAccentColor: string;
  themeButtonColor: string;
  heroTextOffsetY: number;
  finalCtaImageUrl: string;
  approachImageUrl: string;
  processImages: string[];
  conditionImages: string[];
  goalImages: string[];
  popupEnabled: boolean;
  popupMessage: string;
  popupCtaText: string;
  popupCtaLink: string;
  popupTrigger: "scroll" | "time";
  popupTriggerValue: number;
  popupImageUrl: string;
  popupHeadline: string;
  siteTitle: string;
  contactEmail: string;
  contactPhone: string;
  whatsappNumber: string;
  instagramUrl: string;
  youtubeUrl: string;
  pinterestUrl: string;
  linkedinUrl: string;
  // Oncology / Cancer Care banner — shown on its own page, as a homepage
  // section, in the nav menu, and in the footer, all gated by the one
  // sectionsEnabled.oncology toggle.
  oncologyImageUrl: string;
  oncologyTitle: string;
  oncologySubtitle: string;
  oncologyButtonText: string;
  // Paid 1:1 dietitian consultation upsell shown after a free plan is
  // generated. No card gateway is wired up — this is the same manual
  // UPI flow used elsewhere on the site: the visitor sees the price,
  // pays via UPI on their own, then confirms, and it lands as a message
  // for the team to follow up on.
  premiumOriginalPrice: string;
  premiumDiscountedPrice: string;
  premiumUpiId: string;
  // Shown under the consultation price (app + site): how long the fee
  // covers follow-ups, what's included, and the repeat-consult policy.
  premiumValidityDays: string;
  premiumIncludes: string; // comma-separated
  premiumPolicy: string;
  // 7-day plan access: the first 7-day plan is free; after that it's locked
  // and unlocked by a consultation (or a free grant from admin). The 1-day
  // plan always stays free.
  planLockTitle: string;
  planLockText: string;
  planPriceLabel: string; // e.g. "Included with consultation" or "₹499"
  sectionsEnabled: SectionVisibility;
}

const SITE_CONTENT_KEY = "site_content";

const DEFAULT_CONTENT: SiteContent = {
  asthaName: "Dt. Astha Jadeja",
  asthaRole: "Founder & Lead Dietitian",
  asthaQuote:
    "Nutrition guidance should feel like it was written for your kitchen — not translated from someone else's.",
  asthaBio:
    "Dt. Astha Jadeja leads the nutrition philosophy behind Health365 — practical, judgement-free guidance built for real Indian kitchens and real routines.",
  asthaQualifications:
    "Qualifications & credentials placeholder — connect Dr. Astha's verified details here before launch.",
  asthaPhotoUrl: "",
  asthaSpecializations: "Diabetes, PCOS, Weight Management, Thyroid",
  asthaLanguages: "English, Hindi, Gujarati",
  asthaExperienceYears: "8",
  asthaLocation: "Gujarat, India",
  asthaFee: "",
  heroStatNumber: "10K+",
  heroStatLabel: "People supported with real nutrition guidance",
  heroImageUrl: "",
  heroImageUrl2: "",
  heroImageUrl3: "",
  goalLabels: ["Lose Weight", "Gain Weight", "Eat Better", "Manage a Condition"],
  logoUrlLight: "",
  logoUrlDark: "",
  themeAccentColor: "#E7F0DC",
  themeButtonColor: "#20241F",
  heroTextOffsetY: 0,
  finalCtaImageUrl: "",
  approachImageUrl: "",
  processImages: ["", "", "", ""],
  conditionImages: ["", "", "", "", "", "", ""],
  goalImages: ["", "", "", ""],
  popupEnabled: false,
  popupMessage: "",
  popupCtaText: "Start Free Consultation",
  popupCtaLink: "/consultation",
  popupTrigger: "time",
  popupTriggerValue: 3,
  siteTitle: "Health365",
  contactEmail: "",
  contactPhone: "",
  whatsappNumber: "",
  instagramUrl: "",
  youtubeUrl: "",
  pinterestUrl: "",
  linkedinUrl: "",
  popupImageUrl: "",
  popupHeadline: "",
  oncologyImageUrl: "",
  oncologyTitle: "Cancer care nutrition, personalized for you",
  oncologySubtitle: "Gentle, practical, judgement-free nutrition guidance for people navigating cancer treatment and recovery — shaped around your appetite, energy, and treatment schedule.",
  oncologyButtonText: "Talk to an Oncology Dietitian",
  premiumOriginalPrice: "2500",
  premiumDiscountedPrice: "1500",
  premiumUpiId: "",
  premiumValidityDays: "30",
  premiumIncludes: "1:1 video/phone call with a dietitian, Personal 7-day plan in the app, Follow-ups on WhatsApp",
  premiumPolicy: "Follow-ups within the validity period are included. After it ends, a new consultation is charged again.",
  planLockTitle: "Your free 7-day plan is used",
  planLockText: "Book a consultation and your dietitian will build your next 7-day plan — it appears right here in the app.",
  planPriceLabel: "",
  sectionsEnabled: {
    stats: true,
    goals: true,
    about: true,
    conditions: true,
    how: true,
    dietitian: true,
    testimonials: true,
    join: true,
    oncology: true,
  },
};

export async function getSiteContent(): Promise<SiteContent> {
  const stored = await getJSON<Partial<SiteContent>>(SITE_CONTENT_KEY);
  return {
    ...DEFAULT_CONTENT,
    ...(stored || {}),
    // Shallow-merged above would drop any section key missing from an older
    // saved record (e.g. right after this field is introduced) — merge it
    // one level deeper so a partial/missing sectionsEnabled still defaults
    // every individual section to visible.
    sectionsEnabled: { ...DEFAULT_CONTENT.sectionsEnabled, ...(stored?.sectionsEnabled || {}) },
  };
}

export async function setSiteContent(content: SiteContent): Promise<void> {
  await setJSON(SITE_CONTENT_KEY, content);
}

// --- Admin-only reads (used only by /admin, gated by ADMIN_EMAILS) ---

export async function listAllUsers(): Promise<User[]> {
  const keys = await client().keys("user_id:*");
  if (keys.length === 0) return [];
  const results = await Promise.all(keys.map((k) => getJSON<User>(k)));
  return results.filter((u): u is User => u !== null);
}

export async function listAllConsultations(): Promise<Consultation[]> {
  const keys = await client().keys("consultation:*");
  if (keys.length === 0) return [];
  const results = await Promise.all(keys.map((k) => getJSON<Consultation>(k)));
  return results
    .filter((c): c is Consultation => c !== null)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function markConsultationReviewed(id: string): Promise<void> {
  const c = await getJSON<Consultation>(consultationKey(id));
  if (!c) return;
  c.status = "reviewed";
  await setJSON(consultationKey(id), c);
}

export async function deleteConsultation(id: string): Promise<void> {
  const c = await getJSON<Consultation>(consultationKey(id));
  await client().del(consultationKey(id));
  if (c) await client().lrem(userConsultationsKey(c.userId), 0, id);
}

export async function deleteAppointment(id: string): Promise<void> {
  const a = await getJSON<Appointment>(appointmentKey(id));
  await client().del(appointmentKey(id));
  if (a) {
    await client().lrem(userAppointmentsKey(a.userId), 0, id);
    await client().lrem(dietitianAppointmentsKey(a.dietitianId), 0, id);
  }
}

export async function updateAppointmentStatus(id: string, status: "booked" | "cancelled"): Promise<void> {
  const a = await getJSON<Appointment>(appointmentKey(id));
  if (!a) return;
  a.status = status;
  await setJSON(appointmentKey(id), a);
}

// --- Newsletter signups ---

export async function addNewsletterSubscriber(email: string): Promise<void> {
  await client().sadd("newsletter_subscribers", email.toLowerCase());
}

export async function listNewsletterSubscribers(): Promise<string[]> {
  return client().smembers("newsletter_subscribers");
}

// --- Testimonials (admin-entered, real, published-controlled) ---

export interface Testimonial {
  id: string;
  name: string;
  role: string; // e.g. "Lost 8kg in 6 months" or "Managing PCOS"
  quote: string;
  rating: number; // 1-5
  photoUrl: string;
  published: boolean;
  createdAt: string;
}

const testimonialKey = (id: string) => `testimonial:${id}`;

export async function saveTestimonial(t: Testimonial): Promise<void> {
  await setJSON(testimonialKey(t.id), t);
}

export async function listAllTestimonials(): Promise<Testimonial[]> {
  const keys = await client().keys("testimonial:*");
  if (keys.length === 0) return [];
  const results = await Promise.all(keys.map((k) => getJSON<Testimonial>(k)));
  return results
    .filter((t): t is Testimonial => t !== null)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function listPublishedTestimonials(): Promise<Testimonial[]> {
  const all = await listAllTestimonials();
  return all.filter((t) => t.published);
}

export async function setTestimonialPublished(id: string, published: boolean): Promise<void> {
  const t = await getJSON<Testimonial>(testimonialKey(id));
  if (!t) return;
  t.published = published;
  await setJSON(testimonialKey(id), t);
}

export async function deleteTestimonial(id: string): Promise<void> {
  await client().del(testimonialKey(id));
}

// --- Contact messages (contact-page form + the floating chat widget) ---
// Both feed the same store so the admin can see every incoming message
// in one place, regardless of which one someone used.

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  message: string;
  source: "contact_form" | "chat_widget" | "premium_consult" | "mobile_app" | "password_reset";
  read: boolean;
  createdAt: string;
}

const contactMessageKey = (id: string) => `contact_message:${id}`;

export async function saveContactMessage(m: ContactMessage): Promise<void> {
  await setJSON(contactMessageKey(m.id), m);
}

export async function listAllContactMessages(): Promise<ContactMessage[]> {
  const keys = await client().keys("contact_message:*");
  if (keys.length === 0) return [];
  const results = await Promise.all(keys.map((k) => getJSON<ContactMessage>(k)));
  return results
    .filter((m): m is ContactMessage => m !== null)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function markContactMessageRead(id: string, read: boolean): Promise<void> {
  const m = await getJSON<ContactMessage>(contactMessageKey(id));
  if (!m) return;
  m.read = read;
  await setJSON(contactMessageKey(id), m);
}

export async function deleteContactMessage(id: string): Promise<void> {
  await client().del(contactMessageKey(id));
}

// --- Admin-authored diet plan templates ---
// A short, hand-written day of meals the owner enters once per goal/
// condition (e.g. "Lose Weight", "Diabetes"). When a visitor picks that
// goal/condition on the diet-plan page, this is used instead of the
// randomly-assembled plan from mealPool.ts — both on screen and in the
// downloaded PDF.

export interface DietTemplateMeal {
  name: string;
  portion: string;
  cal: string;
  note: string; // shown as "Alternative / tip"
}

export interface DietTemplate {
  key: string; // slug — see lib/dietConditions.ts for the fixed list
  tips: string; // short general note shown under the meals
  meals: Record<string, DietTemplateMeal>; // slot -> meal (slots: breakfast, midmorning, lunch, eveningsnack, dinner)
  updatedAt: string;
}

const dietTemplateKey = (key: string) => `diet_template:${key}`;

export async function getDietTemplate(key: string): Promise<DietTemplate | null> {
  return getJSON<DietTemplate>(dietTemplateKey(key));
}

export async function setDietTemplate(t: DietTemplate): Promise<void> {
  await setJSON(dietTemplateKey(t.key), t);
}

export async function listAllDietTemplates(): Promise<DietTemplate[]> {
  const keys = await client().keys("diet_template:*");
  if (keys.length === 0) return [];
  const results = await Promise.all(keys.map((k) => getJSON<DietTemplate>(k)));
  return results.filter((t): t is DietTemplate => t !== null);
}

// --- Admin accounts with per-section permissions ---
// The site owner (whoever's email is in the ADMIN_EMAILS env var) is
// always a full super-admin and never needs a record here. Everyone
// else who should get into /admin — a dietitian handling testimonials,
// someone managing diet templates, etc. — gets one of these records,
// naming exactly which admin sections they can open. They still log in
// with their normal email/password (the same account used on the rest
// of the site); this record only grants the extra admin-panel access.

export interface AdminAccount {
  email: string; // lowercase — also the record's key
  name: string;
  permissions: string[]; // subset of the keys in lib/admin.ts's ADMIN_PERMISSIONS
  addedAt: string;
}

const adminAccountKey = (email: string) => `admin_account:${email.toLowerCase()}`;

export async function getAdminAccount(email: string): Promise<AdminAccount | null> {
  return getJSON<AdminAccount>(adminAccountKey(email));
}

export async function saveAdminAccount(a: AdminAccount): Promise<void> {
  await setJSON(adminAccountKey(a.email), { ...a, email: a.email.toLowerCase() });
}

export async function listAdminAccounts(): Promise<AdminAccount[]> {
  const keys = await client().keys("admin_account:*");
  if (keys.length === 0) return [];
  const results = await Promise.all(keys.map((k) => getJSON<AdminAccount>(k)));
  return results
    .filter((a): a is AdminAccount => a !== null)
    .sort((a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime());
}

export async function deleteAdminAccount(email: string): Promise<void> {
  await client().del(adminAccountKey(email));
}

// --- Push notification subscriptions ---
// One record per browser/device an admin has clicked "Enable
// notifications" on. Keyed by a hash of the subscription endpoint so the
// same device re-subscribing (e.g. after clearing site data) just
// overwrites its old record instead of piling up duplicates.

export interface PushSubscriptionRecord {
  id: string; // sha256 of endpoint — stable key for this device
  email: string; // which admin this belongs to
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: string;
}

const pushSubKey = (id: string) => `push_sub:${id}`;

export async function savePushSubscription(s: PushSubscriptionRecord): Promise<void> {
  await setJSON(pushSubKey(s.id), s);
}

export async function listAllPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
  const keys = await client().keys("push_sub:*");
  if (keys.length === 0) return [];
  const results = await Promise.all(keys.map((k) => getJSON<PushSubscriptionRecord>(k)));
  return results.filter((s): s is PushSubscriptionRecord => s !== null);
}

export async function deletePushSubscription(id: string): Promise<void> {
  await client().del(pushSubKey(id));
}

// --- Simple fixed-window rate limiter (used by the mobile-app API) ---
// Returns true when the caller has gone OVER the limit for this window.
// Fails open (returns false) if Redis hiccups, so a limiter problem can
// never block real users.
export async function isRateLimited(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  try {
    const k = `ratelimit:${key}`;
    const n = await client().incr(k);
    if (n === 1) await client().expire(k, windowSeconds);
    return n > limit;
  } catch {
    return false;
  }
}

// --- Mobile app content (icons, banners, carousels, effects) ---
// Edited from /admin/app-content. The Android app downloads this through
// /api/app/bootstrap each time it opens, so every change here shows up in
// the app with no new APK. Any image left blank falls back to the icon or
// photo that ships inside the app.

export type AppBannerAction = "consult" | "plan" | "oncology" | "care" | "none";

export interface AppBanner {
  id: string;
  title: string;
  text: string;
  buttonText: string;
  imageUrl: string;
  color: string; // one of the brand palette hex values
  action: AppBannerAction;
  enabled: boolean;
}

export interface AppHabitCard {
  id: string;
  tag: string;
  text: string;
  imageUrl: string;
  enabled: boolean;
  blogSlug?: string; // tapping the card opens this blog post in the app
}

export interface AppIntroSlide {
  title: string;
  text: string;
  imageUrl: string;
}

export interface AppTodayCard {
  label: string; // e.g. "Today's target"
  color: string; // brand palette hex
  imageUrl: string; // optional background photo
  ringColor: string; // meals-done ring
}

export interface AppTexts {
  upNext: string;
  water: string;
  progress: string;
  reviews: string;
  premiumTitle: string;
  premiumText: string;
}

export const APP_MENU_KEYS = ["details", "weight", "goal", "food", "appointments", "sound", "care", "join", "privacy", "terms", "login", "logout", "delete"] as const;

export interface AppContent {
  todayCard: AppTodayCard;
  texts: AppTexts;
  menuIcons: Record<string, string>; // profile menu item -> image URL
  apiBase: string; // website address the app talks to (for a future custom domain)
  introSlides: AppIntroSlide[]; // exactly 3
  goalIcons: Record<string, string>; // lose | gain | better | condition -> image URL
  conditionIcons: Record<string, string>; // diabetes | pcos | thyroid | weight | cholesterol | digestive | oncology -> image URL
  banners: AppBanner[];
  habitCards: AppHabitCard[];
  habitsTitle: string;
  autoScroll: boolean;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  confettiEnabled: boolean;
  latestVersion: string; // newest version on Play, e.g. "2.0.1" — older apps show an update popup
  forceUpdate: boolean; // older apps can't be used until they update
  updateNote: string; // "What's new" line shown in the popup
  ratePrompt: boolean; // ask happy users for a Play Store rating
  referralEnabled: boolean; // Invite friends — both get a free 7-day plan
  updatedAt: string;
}

export const APP_GOAL_KEYS = ["lose", "gain", "better", "condition"] as const;
export const APP_CONDITION_KEYS = ["diabetes", "pcos", "thyroid", "weight", "cholesterol", "digestive", "oncology"] as const;

const APP_CONTENT_KEY = "app_content";

export const DEFAULT_APP_CONTENT: AppContent = {
  todayCard: { label: "Today's target", color: "#287379", imageUrl: "", ringColor: "#CBDB3D" },
  texts: {
    upNext: "Up next",
    water: "Water",
    progress: "Your progress",
    reviews: "Real stories, real routines",
    premiumTitle: "1:1 dietitian consultation",
    premiumText: "A plan built around your reports, routine and kitchen — with follow-ups.",
  },
  menuIcons: {},
  apiBase: "",
  introSlides: [
    { title: "Your health, your 365.", text: "Small choices. Better habits. A healthier relationship with food — built around you.", imageUrl: "" },
    { title: "Not another diet chart.", text: "A chart tells you what to eat today. We're built for the other 364 days.", imageUrl: "" },
    { title: "Built for Indian kitchens.", text: "Real ingredients, real routines — reviewed by our dietitians.", imageUrl: "" },
  ],
  goalIcons: { lose: "", gain: "", better: "", condition: "" },
  conditionIcons: { diabetes: "", pcos: "", thyroid: "", weight: "", cholesterol: "", digestive: "", oncology: "" },
  banners: [
    {
      id: "consult",
      title: "Talk to a real dietitian",
      text: "1:1 consultation shaped around your kitchen.",
      buttonText: "Book a consultation",
      imageUrl: "",
      color: "#9997C9",
      action: "consult",
      enabled: true,
    },
  ],
  habitCards: [
    { id: "h1", tag: "Seeds", text: "Add 1 tbsp flax or pumpkin seeds to your day", imageUrl: "", enabled: true, blogSlug: "add-seeds-to-your-day" },
    { id: "h2", tag: "Habit", text: "Start lunch with a bowl of salad", imageUrl: "", enabled: true, blogSlug: "start-lunch-with-salad" },
    { id: "h3", tag: "Move", text: "A 10-minute walk after dinner steadies blood sugar", imageUrl: "", enabled: true, blogSlug: "10-minute-walk-after-dinner" },
    { id: "h4", tag: "Kitchen", text: "Swap one fried snack for roasted chana this week", imageUrl: "", enabled: true, blogSlug: "swap-fried-snack-for-roasted-chana" },
  ],
  habitsTitle: "Small choices, better habits",
  autoScroll: true,
  soundEnabled: true,
  hapticsEnabled: true,
  confettiEnabled: true,
  latestVersion: "",
  forceUpdate: false,
  updateNote: "",
  ratePrompt: true,
  referralEnabled: true,
  updatedAt: "",
};

export async function getAppContent(): Promise<AppContent> {
  const stored = await getJSON<Partial<AppContent>>(APP_CONTENT_KEY);
  const d = DEFAULT_APP_CONTENT;
  if (!stored) return d;
  return {
    ...d,
    ...stored,
    todayCard: { ...d.todayCard, ...(stored.todayCard || {}) },
    texts: { ...d.texts, ...(stored.texts || {}) },
    menuIcons: { ...(stored.menuIcons || {}) },
    introSlides: [0, 1, 2].map((i) => ({ ...d.introSlides[i], ...(stored.introSlides?.[i] || {}) })),
    goalIcons: { ...d.goalIcons, ...(stored.goalIcons || {}) },
    conditionIcons: { ...d.conditionIcons, ...(stored.conditionIcons || {}) },
    banners: Array.isArray(stored.banners) ? stored.banners : d.banners,
    // Older saved cards have no blog link yet — give the four starter cards
    // their starter article so tapping them opens something on day one.
    habitCards: (Array.isArray(stored.habitCards) ? stored.habitCards : d.habitCards).map((h) =>
      h.blogSlug !== undefined ? h : { ...h, blogSlug: d.habitCards.find((x) => x.id === h.id)?.blogSlug || "" }
    ),
  };
}

export async function setAppContent(content: AppContent): Promise<void> {
  await setJSON(APP_CONTENT_KEY, content);
}

// --- Account deletion (required by Google Play for apps with sign-up) ---
// Removes the user and everything tied to them: consultations, appointments
// (also from the dietitian's list), a dietitian application if they made
// one, and contact/app messages sent from their email. Returns counts so the
// caller can confirm what was removed.
export async function deleteUserAccount(userId: string): Promise<{ consultations: number; appointments: number; messages: number } | null> {
  const user = await getUserById(userId);
  if (!user) return null;
  const r = client();

  const consultIds = await r.lrange(userConsultationsKey(userId), 0, -1);
  for (const id of consultIds) await r.del(consultationKey(id));
  await r.del(userConsultationsKey(userId));

  const apptIds = await r.lrange(userAppointmentsKey(userId), 0, -1);
  for (const id of apptIds) {
    const a = await getJSON<Appointment>(appointmentKey(id));
    if (a) await r.lrem(dietitianAppointmentsKey(a.dietitianId), 0, id);
    await r.del(appointmentKey(id));
  }
  await r.del(userAppointmentsKey(userId));

  const application = await getDietitianApplicationByUserId(userId);
  if (application) await deleteDietitianApplication(application.id);

  let messages = 0;
  const email = user.email.toLowerCase();
  const msgKeys = await r.keys("contact_message:*");
  for (const k of msgKeys) {
    const m = await getJSON<ContactMessage>(k);
    if (m && (m.email || "").toLowerCase() === email) {
      await r.del(k);
      messages++;
    }
  }
  await r.srem("newsletter_subscribers", email);

  await r.del(userKey(user.email));
  await r.del(userByIdKey(user.id));
  if (user.phone) {
    const owner = await r.get(userPhoneKey(user.phone));
    if (owner === user.id) await r.del(userPhoneKey(user.phone));
  }
  const refCode = await r.get(`user_ref:${userId}`);
  await r.del(`user_plans:${userId}`, `user_ent:${userId}`, `app_state:${userId}`, `app_state_hist:${userId}`, `user_ref:${userId}`, `ref_by:${userId}`, `ref_list:${userId}`);
  if (refCode) await r.del(`ref_code:${refCode}`);
  await r.hdel("user_lastseen", userId);
  return { consultations: consultIds.length, appointments: apptIds.length, messages };
}

// --- App notifications (sent from Admin -> App Notifications) ---
// The Android app checks this list in the background every ~30 minutes
// and shows anything new as a phone notification. No Firebase needed.
// Audience filtering happens ON THE PHONE (the app knows the user's plan
// conditions and whether they have an account), so the phone never has
// to send health details to the server just to receive a notification.

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  audience: string; // "all" | "account" | "guest" | a condition key like "diabetes"
  kind?: "update" | "offer"; // picks the notification sound on the phone
  createdAt: string; // ISO
  sentBy: string; // admin email
}

const APP_NOTIFS_KEY = "app_notifications";
const APP_NOTIFS_MAX = 50;

export async function listAppNotifications(): Promise<AppNotification[]> {
  return (await getJSON<AppNotification[]>(APP_NOTIFS_KEY)) || [];
}

export async function addAppNotification(n: AppNotification): Promise<void> {
  const all = await listAppNotifications();
  await setJSON(APP_NOTIFS_KEY, [n, ...all].slice(0, APP_NOTIFS_MAX));
}

export async function deleteAppNotification(id: string): Promise<void> {
  const all = await listAppNotifications();
  await setJSON(APP_NOTIFS_KEY, all.filter((n) => n.id !== id));
}

// --- Coupons (Admin -> Coupons). Maths lives in lib/couponMath.ts ---
const COUPONS_KEY = "coupons";

export async function listCoupons(): Promise<Coupon[]> {
  return (await getJSON<Coupon[]>(COUPONS_KEY)) || [];
}

export async function saveCoupons(list: Coupon[]): Promise<void> {
  await setJSON(COUPONS_KEY, list.slice(0, 200));
}

export async function findCoupon(code: string): Promise<Coupon | null> {
  const all = await listCoupons();
  return all.find((c) => c.code === code) || null;
}

// Counts one use after a booking goes through.
export async function recordCouponUse(code: string, userId: string): Promise<void> {
  const all = await listCoupons();
  const c = all.find((x) => x.code === code);
  if (!c) return;
  c.used += 1;
  if (c.onePerUser && !c.usedBy.includes(userId)) c.usedBy = [...c.usedBy, userId].slice(-5000);
  await saveCoupons(all);
}

// --- Admin activity feed for the Health365 Admin Android app ---
// Browser web-push doesn't work inside the admin app (an Android WebView),
// so every admin push is ALSO written here. The admin app checks this feed
// in the background every ~15 minutes and shows new items as notifications.
export interface AdminEvent {
  id: string;
  title: string;
  body: string;
  url: string; // admin page, e.g. "/admin/messages"
  at: number; // ms
}
const ADMIN_EVENTS_KEY = "admin_events";

export async function addAdminEvent(e: AdminEvent): Promise<void> {
  const all = (await getJSON<AdminEvent[]>(ADMIN_EVENTS_KEY)) || [];
  await setJSON(ADMIN_EVENTS_KEY, [e, ...all].slice(0, 100));
}

export async function listAdminEvents(): Promise<AdminEvent[]> {
  return (await getJSON<AdminEvent[]>(ADMIN_EVENTS_KEY)) || [];
}

// ---------- Play Store version (auto update popup) ----------
// Reads the version that is live on Google Play, so the app's "Update available"
// popup turns on by itself once Google approves a new release. Cached for 3 hours.
const PLAY_VER_KEY = "h365:playVersion";
const PLAY_PKG = "com.frontpagestudios.health365";
export async function getPlayVersion(): Promise<string> {
  let cached: { v: string; at: number } | null = null;
  try { cached = await getJSON<{ v: string; at: number }>(PLAY_VER_KEY); } catch { cached = null; }
  // a found version is re-checked every 30 minutes; a failed lookup is retried after 10 minutes
  if (cached && Date.now() - cached.at < (cached.v ? 30 * 60 * 1000 : 10 * 60 * 1000)) return cached.v || "";
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(`https://play.google.com/store/apps/details?id=${PLAY_PKG}&hl=en&gl=IN`, {
      headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36", "Accept-Language": "en" },
      signal: ctl.signal,
      cache: "no-store",
    });
    clearTimeout(t);
    const html = r.ok ? await r.text() : "";
    const m = html.match(/\[\[\["(\d+(?:\.\d+){1,3})"\]\]/);
    if (!m) console.warn("Play version not found", r.status, html.length);
    const v = m ? m[1] : cached?.v || "";
    // remember when this version first appeared on Play (updates become required a day later)
    const since = cached && cached.v === v && (cached as { since?: number }).since ? (cached as { since?: number }).since : Date.now();
    await setJSON(PLAY_VER_KEY, { v, at: Date.now(), since });
    return v;
  } catch {
    if (cached) { try { await setJSON(PLAY_VER_KEY, { ...cached, at: Date.now() - 20 * 60 * 1000 }); } catch {} }
    return cached?.v || "";
  }
}
const verLt = (a: string, b: string) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const p = x[i] || 0, q = y[i] || 0; if (p !== q) return p < q; }
  return false;
};
/** True once the newest Play version has been live for 2 hours (time for Play to offer it to everyone): every older app must update. */
export async function playUpdateRequired(): Promise<boolean> {
  try {
    const c = await getJSON<{ v: string; since?: number }>(PLAY_VER_KEY);
    return !!(c && c.v && c.since && Date.now() - c.since > 2 * 3600 * 1000);
  } catch { return false; }
}
/** The newer of the admin's typed "latest version" and the version live on Play. */
export async function effectiveLatestVersion(admin: string): Promise<string> {
  const play = await getPlayVersion().catch(() => "");
  if (!play) return admin || "";
  if (!admin) return play;
  return verLt(admin, play) ? play : admin;
}
