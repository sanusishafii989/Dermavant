"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { DoctorCard } from "@/components/patient/DoctorCard";
import { Video, Phone, MessageSquare } from "lucide-react";

type DoctorSummary = {
  id: string;
  doctorId: string;
  specialization: string;
  consultation_fee: number;
  rating: number;
  hospital: string;
  experience: number;
  bio: string;
  available_today: boolean;
  user: {
    fullName: string;
    email: string;
    imageUrl?: string;
  } | null;
};

function getLagosDateTime(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)?.value || "00";
  const dateValue = new Date(Date.UTC(Number(value("year")), Number(value("month")) - 1, Number(value("day"))));
  const nextHour = Math.floor((Number(value("hour")) * 60 + Number(value("minute"))) / 60) + 1;
  const timeHour = nextHour >= 24 ? 9 : nextHour;
  if (nextHour >= 24) dateValue.setUTCDate(dateValue.getUTCDate() + 1);
  const date = `${dateValue.getUTCFullYear()}-${String(dateValue.getUTCMonth() + 1).padStart(2, "0")}-${String(dateValue.getUTCDate()).padStart(2, "0")}`;
  return { date, time: `${String(timeHour).padStart(2, "0")}:00` };
}

export function BookingWizard({ patientName }: { patientName: string }) {
  const [specialization, setSpecialization] = useState("all");
  const [preferredDoctorId, setPreferredDoctorId] = useState("");
  const [specializations, setSpecializations] = useState<string[]>([]);
  const [doctors, setDoctors] = useState<DoctorSummary[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState(() => getLagosDateTime().date);
  const [selectedTime, setSelectedTime] = useState(() => getLagosDateTime().time);
  const [consultationType, setConsultationType] = useState<"video" | "voice" | "chat">("video");
  const [walletBalance, setWalletBalance] = useState(0);
  const [payWithWallet, setPayWithWallet] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [appointmentId, setAppointmentId] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlDoc = params.get("doctor")?.trim();
    const urlSpec = params.get("specialization")?.trim();
    if (urlDoc) setPreferredDoctorId(urlDoc);
    if (urlSpec) setSpecialization(urlSpec);
  }, []);

  useEffect(() => {
    const loadDoctors = async () => {
      setIsLoading(true);
      const query = specialization && specialization !== "all" ? `?specialization=${encodeURIComponent(specialization)}` : "";

      try {
        const response = await fetch(`/api/doctors${query}`, { cache: "no-store" });
        const contentType = response.headers.get("content-type") || "";

        if (response.redirected || !response.ok || !contentType.includes("application/json")) {
          throw new Error("Session expired. Please reload the page.");
        }

        const payload = await response.json();

        if (!payload.ok) {
          setFeedback(payload.error || "Unable to load doctors");
          setDoctors([]);
          setSpecializations([]);
          return;
        }

        setDoctors(payload.doctors || []);
        setSpecializations(payload.specializations || []);
      } catch (error: any) {
        setFeedback(error?.message || "Unable to load doctors");
      } finally {
        setIsLoading(false);
      }
    };

    loadDoctors();

    // Load wallet balance
    const loadWallet = async () => {
      try {
        const res = await fetch("/api/patient/wallet");
        const data = await res.json();
        if (data.ok) setWalletBalance(data.balance || 0);
      } catch {}
    };
    void loadWallet();
  }, [specialization]);

  useEffect(() => {
    if (doctors.length === 0) return;
    if (preferredDoctorId && doctors.some((d) => d.id === preferredDoctorId)) {
      setSelectedDoctorId(preferredDoctorId);
      setPreferredDoctorId("");
      return;
    }
    if (!selectedDoctorId) {
      setSelectedDoctorId(doctors[0].id);
    }
  }, [doctors, preferredDoctorId, selectedDoctorId]);

  const filteredDoctors = useMemo(() => {
    if (specialization === "all") return doctors;
    return doctors.filter((doctor) => doctor.specialization.toLowerCase() === specialization.toLowerCase());
  }, [doctors, specialization]);

  const selectedDoctor = filteredDoctors.find((doctor) => doctor.id === selectedDoctorId) || null;

  async function handleConfirmBooking() {
    if (!selectedDoctor) {
      setFeedback("Please choose a doctor first.");
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    try {
      const appointmentResponse = await fetch("/api/appointments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          doctorId: selectedDoctor.id,
          date: selectedDate,
          time: selectedTime,
          type: consultationType,
        }),
      });

      const appointmentContentType = appointmentResponse.headers.get("content-type") || "";
      if (appointmentResponse.redirected || !appointmentResponse.ok || !appointmentContentType.includes("application/json")) {
        throw new Error("Session expired. Please reload the page.");
      }

      const appointmentPayload = await appointmentResponse.json();
      if (!appointmentPayload.ok) {
        throw new Error(appointmentPayload.details || appointmentPayload.error || "Booking failed");
      }

      // If paying with wallet, use wallet payment API
      if (payWithWallet && walletBalance >= selectedDoctor.consultation_fee) {
        const walletResponse = await fetch("/api/payment/wallet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "appointment",
            appointmentId: appointmentPayload.appointmentId,
          }),
        });

        const walletData = await walletResponse.json();
        if (walletData.ok) {
          setAppointmentId(appointmentPayload.appointmentId || null);
          window.location.href = walletData.redirectUrl;
          return;
        } else {
          throw new Error(walletData.error || "Wallet payment failed");
        }
      }

      // Otherwise use Paystack
      const paymentResponse = await fetch("/api/payment/paystack/init", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          appointmentId: appointmentPayload.appointmentId,
          amount: selectedDoctor.consultation_fee,
          callbackUrl: `${window.location.origin}/patient/dashboard/payment/success`,
        }),
      });

      const paymentContentType = paymentResponse.headers.get("content-type") || "";
      if (paymentResponse.redirected || !paymentContentType.includes("application/json")) {
        throw new Error("Unable to start payment. Please try again.");
      }

      const paymentPayload = await paymentResponse.json();
      if (!paymentResponse.ok || !paymentPayload.ok) {
        throw new Error(paymentPayload.details || paymentPayload.error || "Unable to start payment. Please try again.");
      }
      if (!paymentPayload.ok) {
        throw new Error(paymentPayload.details || paymentPayload.error || "Payment initialization failed");
      }

      setAppointmentId(appointmentPayload.appointmentId || null);
      window.location.assign(paymentPayload.authorization_url);
    } catch (error: any) {
      setFeedback(error?.message || "Booking failed");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card className="max-w-5xl">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-[var(--accent-cyan)]">Booking flow</p>
            <h2 className="mt-1 text-2xl font-semibold text-[var(--text-primary)]">Select a specialist</h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:min-w-[420px]">
            <div>
              <label className="mb-2 block text-sm text-[var(--text-primary)]">Specialty</label>
              <select
                value={specialization}
                onChange={(event) => setSpecialization(event.target.value)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-4 py-2.5 text-[var(--text-primary)] outline-none focus:border-cyan"
              >
                <option value="all">All specialties</option>
                {specializations.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-2 block text-sm text-[var(--text-primary)]">Visit time</label>
              <input
                type="time"
                value={selectedTime}
                onChange={(event) => setSelectedTime(event.target.value)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-4 py-2.5 text-[var(--text-primary)] outline-none focus:border-cyan"
              />
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filteredDoctors.map((doctor) => (
            <DoctorCard
              key={doctor.id}
              doctor={doctor}
              selected={selectedDoctorId === doctor.id}
              onSelect={(doctorId) => setSelectedDoctorId(doctorId)}
            />
          ))}
        </div>

        {isLoading ? (
          <p className="mt-4 text-sm text-[var(--text-secondary)]">Loading specialist directory…</p>
        ) : filteredDoctors.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--bg-input)] p-4 text-sm text-[var(--text-secondary)]">
            No verified doctors found for this specialty yet. Specialists appear here as soon as their license verification is approved.
          </div>
        ) : null}

        <div className="mt-6 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4">
            <p className="text-sm font-semibold text-[var(--text-primary)]">Selected appointment</p>
            <div className="mt-3 space-y-3 text-sm text-[var(--text-secondary)]">
              <p>Doctor: {selectedDoctor?.user?.fullName || "No doctor selected"}</p>
              <p>Specialization: {selectedDoctor?.specialization || "—"}</p>
              <p>Preferred date: {selectedDate}</p>
              <p>Preferred time: {selectedTime}</p>
              <p>Consultation type: <span className="capitalize">{consultationType}</span></p>
              <p>Fee: ₦{selectedDoctor?.consultation_fee?.toLocaleString() || "—"}</p>
              <p>Payment status: pending</p>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4">
            <label className="mb-2 block text-sm text-[var(--text-primary)]">Choose date</label>
            <Input
              type="date"
              value={selectedDate}
              min={getLagosDateTime().date}
              onChange={(event) => setSelectedDate(event.target.value)}
            />

            <div className="mt-4">
              <label className="mb-2 block text-sm text-[var(--text-primary)]">Consultation type</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { value: "video", label: "Video", icon: <Video className="h-4 w-4" /> },
                  { value: "voice", label: "Voice", icon: <Phone className="h-4 w-4" /> },
                  { value: "chat", label: "Chat", icon: <MessageSquare className="h-4 w-4" /> },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setConsultationType(opt.value as "video" | "voice" | "chat")}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
                      consultationType === opt.value
                        ? "border-[var(--accent-cyan)] bg-teal-500/10 text-[var(--accent-cyan)]"
                        : "border-[var(--border)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-teal-500/40"
                    }`}
                  >
                    {opt.icon}
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Wallet payment option */}
            <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--bg-input)] p-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={payWithWallet}
                  onChange={(e) => setPayWithWallet(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border)] text-[var(--accent-cyan)]"
                  disabled={walletBalance < (selectedDoctor?.consultation_fee || 0)}
                />
                <div className="flex-1">
                  <p className="text-sm font-medium text-[var(--text-primary)]">Pay from wallet</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Balance: ₦{walletBalance.toLocaleString()}
                    {walletBalance < (selectedDoctor?.consultation_fee || 0) && selectedDoctor
                      ? ` (insufficient — need ₦${selectedDoctor.consultation_fee.toLocaleString()})`
                      : payWithWallet
                        ? " — will be debited instantly"
                        : ""}
                  </p>
                </div>
              </label>
            </div>

            <div className="mt-4">
              <Button
                variant="gold"
                size="lg"
                className="w-full"
                onClick={handleConfirmBooking}
                disabled={isSubmitting || !selectedDoctor}
              >
                {isSubmitting ? "Confirming…" : payWithWallet ? "Pay from wallet & confirm" : "Pay with Paystack & confirm"}
              </Button>
            </div>
          </div>
        </div>

        {feedback ? (
          <div className="mt-4 rounded-2xl border border-teal-500/30 bg-teal-500/10 px-4 py-3 text-sm text-[var(--text-primary)]">
            {feedback}
          </div>
        ) : null}

        {appointmentId ? (
          <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-[var(--text-primary)]">
            Appointment created successfully. MongoDB appointment record stored with payment status pending.
          </div>
        ) : null}
      </Card>
    </div>
  );
}
