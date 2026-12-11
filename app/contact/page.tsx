import type { Metadata } from "next";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import ContactForm from "./ContactForm";
import { LEGAL_NAME, BUSINESS_PHONE, BUSINESS_PHONE_TEL } from "@/lib/business";

export const metadata: Metadata = {
  title: "Contact",
  description: "Get in touch with the Health365 team.",
};

export default async function ContactPage() {
  return (
    <>
      <SiteHeader />
      <main>
        <div className="wrap" style={{ maxWidth: 640, paddingTop: 56, paddingBottom: 90 }}>
          <div style={{ marginBottom: 36 }}>
            <span className="eyebrow">Get in touch</span>
            <h1 style={{ fontSize: "clamp(1.9rem,4vw,2.5rem)" }}>Contact us</h1>
            <p style={{ marginTop: 14, fontSize: "1.02rem", color: "var(--ink-soft)" }}>
              Questions about a consultation, a booking, or joining as a dietitian — send us a message and we&apos;ll get back to you. Forgot your password? Pick &ldquo;Forgot password&rdquo; below.
            </p>
          </div>

          <div style={{ marginBottom: 28, padding: "16px 18px", border: "1px solid var(--line)", borderRadius: 14, background: "var(--paper)", fontSize: ".95rem", lineHeight: 1.7 }}>
            <b>Business details</b><br />
            Health365 is owned and operated by <b>{LEGAL_NAME}</b><br />
            Phone / WhatsApp: <a href={`tel:${BUSINESS_PHONE_TEL}`} style={{ color: "var(--teal-deep)", fontWeight: 600 }}>{BUSINESS_PHONE}</a>
          </div>

          <ContactForm />
        </div>
      </main>

      <SiteFooter />
    </>
  );
}
