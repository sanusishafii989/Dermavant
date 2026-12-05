import Link from "next/link";
import { auth, currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { PortalDashboardShell } from "@/components/layout/PortalDashboardShell";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { MobileList, MobileListItem } from "@/components/ui/MobileList";
import { doctorNavLinks } from "@/lib/portal-nav";
import { ROLE_DASHBOARD } from "@/lib/roles";
import { connectDB } from "@/lib/db";
import { Appointment, Doctor, Patient, Payment, User } from "@/models";
import { Calendar, CheckCircle, Star, Wallet } from "lucide-react";

export const dynamic = "force-dynamic";

function StatCard({
  icon,
  label,
  value,
  variant = "cyan",
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  variant?: "cyan" | "gold" | "success";
}) {
  const colorMap = {
    cyan: "text-accent-cyan",
    gold: "text-accent-gold",
    success: "text-success",
  };
  return (
    <Card className="space-y-2">
      <div className="flex items-center gap-3">
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl bg-surface-elevated ${colorMap[variant]}`}>
          {icon}
        </div>
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-muted">{label}</p>
          <p className="text-2xl font-bold text-primary">{value}</p>
        </div>
      </div>
    </Card>
  );
}

function formatDate(dateStr: string) {
  const date = new Date(dateStr);
  return date.toLocaleDateString("en-NG", { weekday: "short", month: "short", day: "numeric" });
}

export default async function DoctorDashboardPage() {
  const { userId } = await auth();
  if (!userId) {
    redirect("/sign-in");
  }

  let fullName = "Doctor";
  let doctor: any = null;
  let upcomingAppointments: any[] = [];
  let completedCount = 0;
  let scheduledCount = 0;
  let totalEarnings = 0;
  let recentPayments: any[] = [];
  let redirectTarget: string | null = null;

  try {
    await connectDB();
    const userDoc = await User.findOne({ clerkId: userId })
      .select("_id fullName role")
      .lean();

    if (userDoc?.role && userDoc.role !== "doctor") {
      redirectTarget = ROLE_DASHBOARD[userDoc.role as keyof typeof ROLE_DASHBOARD] || "/";
    } else if (userDoc?.fullName) {
      fullName = userDoc.fullName;
    } else {
      const user = await currentUser();
      if (!user) {
        redirectTarget = "/sign-in";
      } else {
        const userRole = (user as any)?.publicMetadata?.role;
        if (userRole && userRole !== "doctor") {
          redirectTarget = ROLE_DASHBOARD[userRole as keyof typeof ROLE_DASHBOARD] || "/";
        }
        fullName =
          user.fullName ||
          [user.firstName, user.lastName].filter(Boolean).join(" ") ||
          "Doctor";
      }
    }

    if (!redirectTarget && userDoc) {
      doctor = await Doctor.findOne({ user_id: userDoc._id as any })
        .select("_id status available_today rating")
        .lean();

      if (doctor) {
        const now = new Date();
        const [upcomingRaw, completedRes, scheduledRes, aptIdDocs] = await Promise.all([
          Appointment.find({
            doctor_id: doctor._id as any,
            consultation_status: "scheduled",
            date: { $gte: now },
          } as any)
            .select("_id patient_id date time type")
            .sort({ date: 1 })
            .limit(5)
            .lean(),
          Appointment.countDocuments({
            doctor_id: doctor._id as any,
            consultation_status: "completed",
          } as any),
          Appointment.countDocuments({
            doctor_id: doctor._id as any,
            consultation_status: "scheduled",
          } as any),
          Appointment.find({ doctor_id: doctor._id as any } as any)
            .select("_id")
            .lean(),
        ]);

        completedCount = completedRes;
        scheduledCount = scheduledRes;

        const patientIds = [...new Set(upcomingRaw.map((apt) => apt.patient_id?.toString()).filter(Boolean))];
        const allAptIds = aptIdDocs.map((apt) => apt._id);

        const [patients, payments] = await Promise.all([
          patientIds.length
            ? Patient.find({ _id: { $in: patientIds } } as any).select("_id user_id").lean()
            : Promise.resolve([]),
          allAptIds.length
            ? Payment.find({
                appointment_id: { $in: allAptIds },
                status: "success",
              } as any)
                .select("_id amount paid_at channel")
                .sort({ paid_at: -1 })
                .lean()
            : Promise.resolve([]),
        ]);

        const patientUserIds = [...new Set(patients.map((p: any) => p.user_id?.toString()).filter(Boolean))];
        const patientUsers = patientUserIds.length
          ? await User.find({ _id: { $in: patientUserIds } } as any).select("_id fullName").lean()
          : [];
        const userMap = new Map(patientUsers.map((u) => [u._id.toString(), u]));
        const patientMap = new Map(patients.map((p: any) => [p._id.toString(), p]));

        upcomingAppointments = upcomingRaw.map((apt) => {
          const patient = patientMap.get(apt.patient_id?.toString());
          const patientUser = patient ? userMap.get(patient.user_id?.toString()) : null;
          return {
            ...apt,
            _id: apt._id.toString(),
            patient_name: patientUser?.fullName || "Unknown patient",
          };
        });

        totalEarnings = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
        recentPayments = payments.slice(0, 5);
      }
    }
  } catch (err) {
    const error = err as Error;
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-primary)] px-4">
        <div className="max-w-lg rounded-2xl border border-red-500/30 bg-red-500/5 p-6">
          <h1 className="text-xl font-bold text-red-400">Dashboard Error</h1>
          <p className="mt-2 text-sm text-red-300">{error.message}</p>
        </div>
      </div>
    );
  }

  if (redirectTarget) {
    redirect(redirectTarget);
  }

  return (
    <PortalDashboardShell title="Doctor Portal" links={doctorNavLinks}>
      <div className="space-y-6 max-w-5xl mx-auto">
        <PageHeader
          title={`Welcome back, ${fullName}`}
          description="Manage your schedule, appointments, and earnings from your command center."
          actions={
            <div className="flex items-center gap-2">
              <Badge variant="gold">Doctor</Badge>
              {doctor?.status === "verified" ? (
                <Badge variant="success">Verified</Badge>
              ) : (
                <Badge variant="warning">Pending verification</Badge>
              )}
              {doctor?.available_today && (
                <Badge variant="cyan">Available today</Badge>
              )}
            </div>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard icon={<Calendar className="h-5 w-5" />} label="Upcoming" value={scheduledCount} />
          <StatCard icon={<CheckCircle className="h-5 w-5" />} label="Completed" value={completedCount} variant="success" />
          <StatCard icon={<Wallet className="h-5 w-5" />} label="Total earnings" value={`₦${totalEarnings.toLocaleString()}`} variant="gold" />
          <StatCard icon={<Star className="h-5 w-5" />} label="Rating" value={doctor?.rating ? doctor.rating.toFixed(1) : "—"} variant="gold" />
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-4">
            <SectionHeader
              title="Upcoming appointments"
              description="Next consultations"
              actions={
                <Link href="/doctor/appointments" className="text-sm font-medium text-accent-cyan hover:underline">
                  View all
                </Link>
              }
            />
            {upcomingAppointments.length === 0 ? (
              <EmptyState title="No upcoming appointments" description="Your schedule is clear." className="py-12" />
            ) : (
              <MobileList>
                {upcomingAppointments.map((apt) => (
                  <MobileListItem
                    key={apt._id}
                    icon={<Calendar className="h-5 w-5" />}
                    title={apt.patient_name}
                    subtitle={`${formatDate(apt.date)} at ${apt.time}`}
                    status={<Badge variant="cyan" className="capitalize">{apt.type}</Badge>}
                  />
                ))}
              </MobileList>
            )}
          </div>

          <div className="space-y-4">
            <SectionHeader title="Recent earnings" description="Latest payments" />
            {recentPayments.length === 0 ? (
              <EmptyState title="No payments received" description="Your recent payments will appear here." className="py-12" />
            ) : (
              <MobileList>
                {recentPayments.map((payment) => (
                  <MobileListItem
                    key={payment._id.toString()}
                    icon={<Wallet className="h-5 w-5 text-accent-gold" />}
                    title={`₦${payment.amount.toLocaleString()}`}
                    subtitle={payment.paid_at ? new Date(payment.paid_at).toLocaleDateString("en-NG", { month: "short", day: "numeric", year: "numeric" }) : "—"}
                    status={<Badge variant="success">{payment.channel || "paystack"}</Badge>}
                  />
                ))}
              </MobileList>
            )}
          </div>
        </div>
      </div>
    </PortalDashboardShell>
  );
}
