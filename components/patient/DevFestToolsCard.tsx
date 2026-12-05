"use client";

import Link from "next/link";
import { ShieldCheck, Sparkles, Stethoscope } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

export function DevFestToolsCard() {
  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-cyan">
            Aetheris Health Care Suite
          </p>
          <h3 className="mt-1 text-base font-bold text-primary">
            Connected Dermatology &amp; Pharmacy Tools
          </h3>
        </div>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/10 text-accent-cyan">
          <Sparkles className="h-5 w-5" aria-hidden="true" />
        </div>
      </div>

      <p className="text-sm leading-relaxed text-secondary">
        Screen skin symptoms with Aetheris Health AI, connect with verified clinicians, and order QR-authenticated prescriptions seamlessly.
      </p>

      <div className="flex flex-wrap gap-2.5">
        <Button variant="primary" size="sm" asChild>
          <Link href="/patient/dashboard/book-specialist">
            <Stethoscope className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Book Specialist
          </Link>
        </Button>
        <Button variant="secondary" size="sm" asChild>
          <Link href="/patient/pharmacy">
            <ShieldCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Verified Pharmacy
          </Link>
        </Button>
      </div>
    </Card>
  );
}

export default DevFestToolsCard;
