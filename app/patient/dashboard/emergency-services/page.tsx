import Link from "next/link";
import { PortalDashboardShell } from "@/components/layout/PortalDashboardShell";
import { Card } from "@/components/ui/Card";
import { patientNavLinks } from "@/lib/portal-nav";
import { Phone, Mail, MessageSquare, AlertCircle, ChevronDown, ArrowRight } from "lucide-react";

export const dynamic = "force-dynamic";

const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "sanusishafii989@gmail.com";
const contactPhone = process.env.NEXT_PUBLIC_CONTACT_PHONE || "+234 800 000 0000";

const FAQS = [
  {
    q: "How do I book a consultation with a doctor?",
    a: "Go to 'Book Specialist' from your dashboard, select a verified doctor by specialization, choose a date and time, then complete payment via Paystack or your wallet.",
  },
  {
    q: "How does the AI dermatology triage work?",
    a: "Open 'Clinical AI Suite' from your dashboard. Describe your symptoms or speak by voice, and optionally upload a skin image. The AI provides preliminary explanations and helps route you to a specialist; it does not replace clinical diagnosis.",
  },
  {
    q: "How do I verify and order medicine from the e-pharmacy?",
    a: "Go to 'E-Pharmacy' from your dashboard, inspect batch QR authenticity before ordering, add items to your cart, and pay via Paystack or your wallet. Orders are fulfilled by verified pharmacy partners.",
  },
  {
    q: "How does the wallet system work?",
    a: "Your wallet holds your NGN balance. Top it up via Paystack and use it for instant consultations and pharmacy checkout. Your ledger updates automatically in the Wallet page.",
  },
  {
    q: "What happens if my payment fails?",
    a: "If your payment fails, you'll be redirected to a clear retry page and no wallet or card deduction is recorded on unfinished attempts.",
  },
  {
    q: "Can I access my medical history?",
    a: "Yes. Go to 'Medical History' to review your AI triage reports, doctor clinical notes, and prescriptions, or export a clean PDF summary.",
  },
  {
    q: "Is my medical data secure?",
    a: "Yes. All traffic is encrypted in transit, sign-in is handled by Clerk role-based auth, and medical records are scoped strictly to you and your assigned clinician.",
  },
];

export default function EmergencySupportPage() {
  return (
    <PortalDashboardShell title="Patient Portal" links={patientNavLinks}>
      <div className="mx-auto max-w-4xl space-y-6">
        <Card className="border border-rose-500/25 bg-rose-500/5">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-500">
              <AlertCircle className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-rose-500">Emergency support</p>
              <h1 className="mt-1 text-2xl font-bold text-[var(--text-primary)]">Need urgent help?</h1>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                If you are experiencing a medical emergency, contact local emergency responders or visit the nearest hospital immediately.
                For urgent dermatology guidance or booked telehealth consultations, use the channels below.
              </p>
            </div>
          </div>
        </Card>

        <div className="grid gap-4 sm:grid-cols-3">
          <Card className="space-y-3 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-teal-500/10 text-[var(--accent-cyan)]">
              <Phone className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-[var(--text-muted)]">Call us</p>
              <p className="mt-1 font-medium text-[var(--text-primary)] break-all">{contactPhone}</p>
            </div>
          </Card>
          <Card className="space-y-3 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/10 text-[var(--accent-gold)]">
              <Mail className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-[var(--text-muted)]">Email us</p>
              <p className="mt-1 font-medium text-[var(--text-primary)] break-all">{contactEmail}</p>
            </div>
          </Card>
          <Card className="space-y-3 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-teal-500/10 text-[var(--accent-cyan)]">
              <MessageSquare className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-[var(--text-muted)]">Live telehealth</p>
              <div className="mt-2 flex flex-col gap-1.5">
                <Link
                  href="/patient/consultation"
                  className="inline-flex items-center justify-center gap-1 text-sm font-semibold text-[var(--accent-cyan)] hover:underline"
                >
                  Open Live Rooms <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href="/patient/dashboard/start-ai-consultation"
                  className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
                >
                  Run AI Triage Now
                </Link>
              </div>
            </div>
          </Card>
        </div>

        <Card>
          <div className="mb-4">
            <p className="text-xs uppercase tracking-[0.2em] text-[var(--accent-cyan)]">FAQ</p>
            <h2 className="mt-1 text-xl font-semibold text-[var(--text-primary)]">Frequently asked questions</h2>
          </div>
          <div className="space-y-3">
            {FAQS.map((faq, i) => (
              <details key={i} className="group rounded-2xl border border-[var(--border)] bg-[var(--bg-input)] p-4">
                <summary className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium text-[var(--text-primary)]">
                  {faq.q}
                  <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform group-open:rotate-180" />
                </summary>
                <p className="mt-3 text-sm text-[var(--text-secondary)]">{faq.a}</p>
              </details>
            ))}
          </div>
        </Card>
      </div>
    </PortalDashboardShell>
  );
}
