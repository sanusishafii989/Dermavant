import Link from "next/link";
import mongoose from "mongoose";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Calendar,
  Clock,
  CreditCard,
  FileText,
  MessageSquare,
  Phone,
  Pill,
  Receipt,
  Stethoscope,
  Video,
} from "lucide-react";
import { PortalDashboardShell } from "@/components/layout/PortalDashboardShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Avatar } from "@/components/ui/Avatar";
import { patientNavLinks } from "@/lib/portal-nav";
import { connectDB } from "@/lib/db";
import { Appointment, Doctor, MedicalRecord, Patient, Payment, User } from "@/models";

export const dynamic = "force-dynamic";

type BadgeVariant = "default" | "cyan" | "gold" | "success" | "warning" | "danger";

const STATUS_BADGE: Record<string, { variant: BadgeVariant; label: string }> = {
  scheduled: { variant: "cyan", label: "Scheduled" },
  completed: { variant: "success", label: "Completed" },
  cancelled: { variant: "danger", label: "Cancelled" },
  no_show: { variant: "warning", label: "No Show" },
};

const PAYMENT_BADGE: Record<string, { variant: BadgeVariant; label: string }> = {
  paid: { variant: "success", label: "Paid" },
  pending: { variant: "warning", label: "Pending" },
  failed: { variant: "danger", label: "Failed" },
  refunded: { variant: "default", label: "Refunded" },
};

function formatDateDisplay(value?: Date | string | null) {
  if (!value) return "Date not set";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Date not set";
  return parsed.toLocaleDateString("en-NG", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function getChannelLabel(type?: string) {
  if (type === "voice") return "Voice Call";
  if (type === "chat") return "Live Chat";
  return "Video Call";
}

function ChannelIcon({ type }: { type?: string }) {
  if (type === "voice") return <Phone className="h-4 w-4 text-accent-cyan" />;
  if (type === "chat") return <MessageSquare className="h-4 w-4 text-accent-cyan" />;
  return <Video className="h-4 w-4 text-accent-cyan" />;
}

export default async function PatientAppointmentDetailPage({
  params,
}: {
  params: Promise<{ appointmentId: string }>;
}) {
  const { appointmentId } = await params;

  const { userId } = await auth();
  if (!userId) {
    redirect("/sign-in");
  }

  await connectDB();

  const userDoc = await User.findOne({ clerkId: userId }).select("_id role").lean();
  if (!userDoc || userDoc.role !== "patient") {
    redirect("/patient/dashboard");
  }

  const patient = await Patient.findOne({ user_id: userDoc._id as any }).lean();
  if (!patient) {
    redirect("/patient/dashboard");
  }

  const orClauses: Record<string, unknown>[] = [{ appointment_id: appointmentId }];
  if (mongoose.Types.ObjectId.isValid(appointmentId)) {
    orClauses.unshift({ _id: new mongoose.Types.ObjectId(appointmentId) });
  }

  const appointment = await Appointment.findOne({
    $or: orClauses,
    patient_id: patient._id as any,
    deleted_at: null,
  } as any).lean();

  if (!appointment) {
    return (
      <PortalDashboardShell title="Patient Portal" links={patientNavLinks}>
        <div className="mx-auto max-w-3xl space-y-6">
          <Link
            href="/patient/consultation"
            className="inline-flex items-center gap-2 text-sm font-medium text-accent-cyan hover:underline"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Consultations
          </Link>

          <Card className="p-8 text-center space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-500/15 text-accent-cyan">
              <Stethoscope className="h-7 w-7" />
            </div>
            <h1 className="text-xl font-bold text-primary">Consultation not found</h1>
            <p className="mx-auto max-w-md text-sm text-secondary">
              This consultation record could not be found or is no longer active under your patient account.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Button variant="primary" asChild>
                <Link href="/patient/consultation">View My Consultations</Link>
              </Button>
              <Button variant="secondary" asChild>
                <Link href="/patient/dashboard">Return to Dashboard</Link>
              </Button>
            </div>
          </Card>
        </div>
      </PortalDashboardShell>
    );
  }

  const [doctor, payment, records] = await Promise.all([
    Doctor.findById(appointment.doctor_id as any).lean(),
    Payment.findOne({ appointment_id: appointment._id as any, deleted_at: null })
      .sort({ created_at: -1 })
      .lean(),
    MedicalRecord.find({ appointment_id: appointment._id as any, deleted_at: null })
      .sort({ recorded_at: -1 })
      .lean(),
  ]);

  const doctorUser = doctor ? await User.findById(doctor.user_id as any).lean() : null;
  const doctorName = doctorUser?.fullName || "Specialist Doctor";
  const specialization = doctor?.specialization || "Dermatology";
  const consultationStatus = appointment.consultation_status || "scheduled";
  const paymentStatus = appointment.payment_status || "pending";
  const statusBadge = STATUS_BADGE[consultationStatus] || STATUS_BADGE.scheduled;
  const paymentBadge = PAYMENT_BADGE[paymentStatus] || PAYMENT_BADGE.pending;
  const feeAmount = payment?.amount ?? doctor?.consultation_fee ?? 0;
  const appointmentIdStr = appointment._id.toString();

  return (
    <PortalDashboardShell title="Patient Portal" links={patientNavLinks}>
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/patient/consultation"
            className="inline-flex items-center gap-2 text-sm font-medium text-accent-cyan hover:underline"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Consultations
          </Link>

          <Link
            href="/patient/dashboard"
            className="text-xs font-medium text-secondary hover:text-primary"
          >
            Patient Dashboard
          </Link>
        </div>

        <PageHeader
          badge={<Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>}
          title={`${getChannelLabel(appointment.type)} Consultation`}
          description={`Consultation with ${doctorName} scheduled for ${formatDateDisplay(appointment.date)} at ${appointment.time}.`}
          actions={
            <div className="flex flex-wrap gap-2">
              {consultationStatus === "scheduled" && paymentStatus === "paid" ? (
                <Button variant="primary" asChild>
                  <Link href={`/patient/consultation/${appointmentIdStr}`}>
                    <ChannelIcon type={appointment.type} />
                    <span className="ml-2">Join Consultation Room</span>
                  </Link>
                </Button>
              ) : consultationStatus === "scheduled" && paymentStatus !== "paid" ? (
                <Button variant="gold" asChild>
                  <Link href="/patient/dashboard/book-specialist">Complete Payment</Link>
                </Button>
              ) : null}

              <Button variant="secondary" asChild>
                <Link href="/patient/dashboard/medical-history">Medical History</Link>
              </Button>
            </div>
          }
        />

        <div className="grid gap-5 md:grid-cols-2">
          <Card className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-accent-cyan">
              <Stethoscope className="h-4 w-4" /> Specialist Details
            </div>

            <div className="flex items-start gap-4">
              <Avatar src={doctorUser?.profilePhoto || null} name={doctorName} size="lg" />
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="text-lg font-bold text-primary">{doctorName}</h2>
                <p className="text-sm font-medium text-accent-cyan">{specialization}</p>
                {doctor?.hospital ? (
                  <p className="flex items-center gap-1.5 text-xs text-secondary">
                    <Building2 className="h-3.5 w-3.5 shrink-0" /> {doctor.hospital}
                  </p>
                ) : null}
              </div>
            </div>

            {doctor?.bio ? (
              <p className="rounded-xl border border-border bg-surface-elevated p-3 text-xs leading-relaxed text-secondary">
                {doctor.bio}
              </p>
            ) : null}

            <div className="flex items-center justify-between border-t border-border pt-3 text-sm">
              <span className="text-secondary">Consultation Fee</span>
              <span className="font-bold text-primary">₦{Number(feeAmount).toLocaleString()}</span>
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-accent-cyan">
              <Calendar className="h-4 w-4" /> Schedule &amp; Payment
            </div>

            <div className="space-y-3 rounded-xl border border-border bg-surface-elevated p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-secondary">
                  <Calendar className="h-4 w-4 text-accent-cyan" /> Date
                </span>
                <span className="font-semibold text-primary">{formatDateDisplay(appointment.date)}</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-secondary">
                  <Clock className="h-4 w-4 text-accent-gold" /> Time
                </span>
                <span className="font-mono font-semibold text-accent-gold">{appointment.time}</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-secondary">
                  <ChannelIcon type={appointment.type} /> Channel
                </span>
                <span className="font-semibold text-primary">{getChannelLabel(appointment.type)}</span>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
                <span className="flex items-center gap-2 text-secondary">
                  <CreditCard className="h-4 w-4 text-accent-cyan" /> Payment Status
                </span>
                <Badge variant={paymentBadge.variant}>{paymentBadge.label}</Badge>
              </div>

              {payment?.reference ? (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 text-secondary">
                    <Receipt className="h-3.5 w-3.5" /> Receipt Ref
                  </span>
                  <span className="font-mono text-primary truncate max-w-[200px]">{payment.reference}</span>
                </div>
              ) : null}

              {payment?.paid_at ? (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-secondary">Paid On</span>
                  <span className="text-primary">{formatDateDisplay(payment.paid_at)}</span>
                </div>
              ) : null}
            </div>
          </Card>
        </div>

        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-cyan">
                Clinical Record
              </p>
              <h2 className="mt-1 text-lg font-bold text-primary">
                Doctor Notes &amp; Prescriptions
              </h2>
            </div>

            <Button variant="ghost" size="sm" asChild>
              <Link href="/patient/pharmacy">
                <Pill className="mr-1.5 h-4 w-4" /> Open E-Pharmacy
              </Link>
            </Button>
          </div>

          {records.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface-elevated p-5 text-sm text-secondary">
              No clinical notes or prescriptions have been attached to this appointment yet. Notes saved by {doctorName} during or after your session will appear here automatically.
            </div>
          ) : (
            <div className="space-y-4">
              {records.map((record) => (
                <div
                  key={record._id.toString()}
                  className="rounded-xl border border-border bg-surface-elevated p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-accent-cyan" />
                      <h3 className="font-semibold text-primary">{record.title}</h3>
                    </div>
                    <span className="text-xs text-secondary">{formatDateDisplay(record.recorded_at)}</span>
                  </div>

                  {Array.isArray(record.diagnosis) && record.diagnosis.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {record.diagnosis.map((item, idx) => (
                        <Badge key={`${item}-${idx}`} variant="cyan">
                          {item}
                        </Badge>
                      ))}
                    </div>
                  ) : null}

                  {record.clinical_notes ? (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-primary">
                      {record.clinical_notes}
                    </p>
                  ) : null}

                  {Array.isArray(record.prescriptions) && record.prescriptions.length > 0 ? (
                    <div className="space-y-2 border-t border-border pt-3">
                      <p className="text-xs font-semibold uppercase tracking-wider text-accent-gold">
                        Prescribed Medications
                      </p>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {record.prescriptions.map((med, idx) => (
                          <div
                            key={`${med.medication_name}-${idx}`}
                            className="rounded-lg border border-border bg-surface p-3 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-primary">{med.medication_name}</span>
                              <Badge variant="gold">{med.dosage}</Badge>
                            </div>
                            <p className="text-secondary">
                              {med.frequency} · {med.duration}
                            </p>
                            {med.instructions ? (
                              <p className="text-secondary italic">{med.instructions}</p>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </PortalDashboardShell>
  );
}
