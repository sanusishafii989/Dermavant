import { connectDB } from "@/lib/db";
import { COMMISSION } from "@/lib/commission";
import { Appointment, Doctor, Payment, User, Wallet, WalletTransaction } from "@/models";

const COMPANY_WALLET_OWNER_ID = "000000000000000000000000";

/** Credits the doctor and platform once for a paid consultation. Safe to call from both Paystack retries and session completion. */
export async function settlePaidConsultation(appointmentId: string) {
  await connectDB();
  const appointment = await Appointment.findById(appointmentId).lean();
  if (!appointment || appointment.payment_status !== "paid") return { settled: false, reason: "not_paid" as const };

  const doctor = await Doctor.findById(appointment.doctor_id as any).lean();
  if (!doctor?.user_id) throw new Error("Doctor profile is missing for this appointment");
  const doctorUser = await User.findById(doctor.user_id as any).lean();
  const payment = await Payment.findOne({ appointment_id: appointment._id, status: "success" } as any).sort({ paid_at: -1 }).lean();
  const amount = Number(payment?.amount || doctor.consultation_fee || 5000);
  const doctorAmount = Math.max(0, amount - Math.round(amount * COMMISSION.DOCTOR_RATE / 100));
  const commission = amount - doctorAmount;
  const doctorReference = `DOC-EARN-${appointment._id}`;

  let doctorWallet = await Wallet.findOne({ ownerId: doctor.user_id as any });
  if (!doctorWallet) doctorWallet = await Wallet.create({ ownerId: doctor.user_id, ownerRole: "doctor", balance: 0, currency: "NGN" } as any);
  const existingDoctorCredit = await WalletTransaction.findOne({
    $or: [
      { reference: doctorReference },
      { type: "consultation_fee", direction: "credit", "metadata.appointment_id": appointment._id.toString() },
    ],
  } as any).lean();
  if (!existingDoctorCredit) {
    try {
      await WalletTransaction.create({
        wallet_id: doctorWallet._id, patient_id: appointment.patient_id, type: "consultation_fee", amount: doctorAmount,
        direction: "credit", currency: "NGN", status: "completed", reference: doctorReference,
        description: `Consultation earnings — ${doctorUser?.fullName || "Aetheris Health patient"}`,
        metadata: { appointment_id: appointment._id.toString(), gross_amount: amount, commission_rate: COMMISSION.DOCTOR_RATE, commission_amount: commission, source: "consultation_earning" },
      } as any);
      await Wallet.updateOne({ _id: doctorWallet._id as any }, { $inc: { balance: doctorAmount } });
    } catch (error: any) {
      if (error?.code !== 11000) throw error;
    }
  }

  if (commission > 0) {
    let adminWallet = await Wallet.findOne({ ownerId: COMPANY_WALLET_OWNER_ID as any, ownerRole: "admin" });
    if (!adminWallet) adminWallet = await Wallet.create({ ownerId: COMPANY_WALLET_OWNER_ID, ownerRole: "admin", balance: 0, currency: "NGN" } as any);
    const commissionReference = `COMM-CONSULT-${appointment._id}`;
    const existingCommission = await WalletTransaction.findOne({ reference: commissionReference }).lean();
    if (!existingCommission) {
      try {
        await WalletTransaction.create({
          wallet_id: adminWallet._id, patient_id: appointment.patient_id, type: "bonus", amount: commission,
          direction: "credit", currency: "NGN", status: "completed", reference: commissionReference,
          description: `${COMMISSION.DOCTOR_RATE}% platform commission from consultation`,
          metadata: { appointment_id: appointment._id.toString(), gross_amount: amount, commission_rate: COMMISSION.DOCTOR_RATE, source: "consultation_commission" },
        } as any);
        await Wallet.updateOne({ _id: adminWallet._id as any }, { $inc: { balance: commission } });
      } catch (error: any) {
        if (error?.code !== 11000) throw error;
      }
    }
  }
  return { settled: true, doctorAmount, commission };
}
