import mongoose from "mongoose";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Appointment, Doctor, MedicalRecord, Patient, User } from "@/models";

export async function POST(request: Request, { params }: { params: Promise<{ appointmentId: string }> }) {
  try {
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ ok: false, error: "Sign in is required." }, { status: 401 });
    const { appointmentId } = await params;
    if (!mongoose.Types.ObjectId.isValid(appointmentId)) return NextResponse.json({ ok: false, error: "Appointment not found." }, { status: 404 });
    await connectDB();
    const user = await User.findOne({ clerkId: userId }).lean();
    if (!user || user.role !== "doctor") return NextResponse.json({ ok: false, error: "Only the appointment doctor can prescribe." }, { status: 403 });
    const doctor = await Doctor.findOne({ user_id: user._id as any }).lean();
    const appointment = await Appointment.findById(appointmentId).lean();
    if (!doctor || !appointment || appointment.doctor_id.toString() !== doctor._id.toString()) return NextResponse.json({ ok: false, error: "Appointment not found for this doctor." }, { status: 404 });
    if (appointment.payment_status !== "paid" || appointment.consultation_status !== "scheduled") return NextResponse.json({ ok: false, error: "Prescriptions can only be added during an active, paid consultation." }, { status: 409 });

    const body = await request.json();
    const medicines = Array.isArray(body.prescriptions) ? body.prescriptions : [];
    const prescriptions = medicines.map((item: any) => ({
      medication_name: String(item.medication_name || "").trim(),
      dosage: String(item.dosage || "").trim(),
      frequency: String(item.frequency || "").trim(),
      duration: String(item.duration || "").trim(),
      instructions: String(item.instructions || "").trim(),
    })).filter((item: any) => item.medication_name && item.dosage && item.frequency && item.duration);
    const diagnosis = Array.isArray(body.diagnosis) ? body.diagnosis.map((value: unknown) => String(value).trim()).filter(Boolean).slice(0, 10) : [];
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 5000) : "";
    if (!prescriptions.length && !diagnosis.length && !notes) return NextResponse.json({ ok: false, error: "Add a medicine, diagnosis, or clinical note before saving." }, { status: 400 });

    const patient = await Patient.findById(appointment.patient_id).select("user_id").lean();
    const patientUser = patient ? await User.findById(patient.user_id as any).select("fullName").lean() : null;
    const record = await MedicalRecord.create({
      patient_id: appointment.patient_id, doctor_id: doctor._id, appointment_id: appointment._id,
      record_type: prescriptions.length ? "prescription" : "consultation_note",
      title: prescriptions.length ? "Consultation prescription" : "Consultation clinical note",
      clinical_notes: notes, diagnosis, prescriptions,
    } as any);
    return NextResponse.json({ ok: true, recordId: record._id.toString(), patientName: patientUser?.fullName || "Patient" }, { status: 201 });
  } catch (error: any) {
    console.error("[consultation prescription]", error);
    return NextResponse.json({ ok: false, error: "Could not save the consultation note or prescription." }, { status: 500 });
  }
}
