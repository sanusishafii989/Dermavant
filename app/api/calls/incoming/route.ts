import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { isActiveRingingCall } from "@/lib/callPresence";
import { Appointment, ConsultationRoom, Doctor, Patient, User } from "@/models";

export async function GET() {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    await connectDB();
    const userDoc = await User.findOneAndUpdate(
      { clerkId: userId },
      { $set: { last_seen_at: new Date() } },
      { new: true }
    ).lean();

    if (!userDoc || (userDoc.role !== "doctor" && userDoc.role !== "patient")) {
      return NextResponse.json({ ok: true, incomingCall: null });
    }

    const profile =
      userDoc.role === "doctor"
        ? await Doctor.findOne({ user_id: userDoc._id as any }).lean()
        : await Patient.findOne({ user_id: userDoc._id as any }).lean();

    if (!profile) {
      return NextResponse.json({ ok: true, incomingCall: null });
    }

    const appointmentFilter =
      userDoc.role === "doctor"
        ? { doctor_id: profile._id as any, consultation_status: "scheduled", payment_status: "paid" }
        : { patient_id: profile._id as any, consultation_status: "scheduled", payment_status: "paid" };

    const appointments = await Appointment.find(appointmentFilter as any)
      .select("_id doctor_id patient_id type")
      .lean();
    if (appointments.length === 0) {
      return NextResponse.json({ ok: true, incomingCall: null });
    }

    const appointmentIds = appointments.map((apt) => apt._id);
    const activeRooms = await ConsultationRoom.find({
      appointment_id: { $in: appointmentIds },
      callStatus: "ringing",
      callerRole: { $ne: userDoc.role },
    } as any)
      .sort({ ringStartedAt: -1 })
      .limit(3)
      .lean();

    const ringingRoom = activeRooms.find((room: any) =>
      Boolean(room.currentCallId) &&
      isActiveRingingCall({
        callStatus: room.callStatus,
        ringStartedAt: room.ringStartedAt,
      })
    );

    if (!ringingRoom) {
      return NextResponse.json({ ok: true, incomingCall: null });
    }

    const matchedAppointment = appointments.find(
      (apt) => apt._id.toString() === ringingRoom.appointment_id.toString()
    );
    if (!matchedAppointment) {
      return NextResponse.json({ ok: true, incomingCall: null });
    }

    let callerName = userDoc.role === "doctor" ? "Patient" : "Doctor";
    if (userDoc.role === "doctor") {
      const patient = await Patient.findById(matchedAppointment.patient_id as any).lean();
      const patientUser = patient ? await User.findById(patient.user_id as any).lean() : null;
      if (patientUser?.fullName) callerName = patientUser.fullName;
    } else {
      const doctor = await Doctor.findById(matchedAppointment.doctor_id as any).lean();
      const doctorUser = doctor ? await User.findById(doctor.user_id as any).lean() : null;
      if (doctorUser?.fullName) callerName = doctorUser.fullName;
    }

    const appointmentIdStr = matchedAppointment._id.toString();
    return NextResponse.json({
      ok: true,
      incomingCall: {
        appointmentId: appointmentIdStr,
        callId: ringingRoom.currentCallId,
        callerName,
        callerRole: ringingRoom.callerRole === "doctor" ? "doctor" : "patient",
        type: matchedAppointment.type || "video",
        roomHref: `/${userDoc.role}/consultation/${appointmentIdStr}?answer=1`,
      },
    });
  } catch (error) {
    console.error("[calls incoming] Failed to check ringing calls:", error);
    return NextResponse.json({ ok: true, incomingCall: null });
  }
}
