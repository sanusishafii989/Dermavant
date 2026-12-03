import mongoose from "mongoose";
import { createHmac } from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Appointment, Doctor, Patient, User } from "@/models";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const STUN_FALLBACK: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];

export async function GET(_request: Request, { params }: { params: Promise<{ appointmentId: string }> }) {
  try {
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    const { appointmentId } = await params;
    if (!mongoose.Types.ObjectId.isValid(appointmentId)) return NextResponse.json({ ok: false, error: "Appointment not found." }, { status: 404 });

    await connectDB();
    const user = await User.findOne({ clerkId: userId }).lean();
    if (!user || (user.role !== "doctor" && user.role !== "patient")) return NextResponse.json({ ok: false, error: "Only appointment participants can request call configuration." }, { status: 403 });
    const appointment = await Appointment.findById(appointmentId).lean();
    if (!appointment || appointment.consultation_status !== "scheduled" || appointment.payment_status !== "paid") {
      return NextResponse.json({ ok: false, error: "This consultation is unavailable." }, { status: 404 });
    }
    const profile = user.role === "doctor"
      ? await Doctor.findOne({ user_id: user._id }).select("_id").lean()
      : await Patient.findOne({ user_id: user._id }).select("_id").lean();
    const expectedProfileId = (user.role === "doctor" ? appointment.doctor_id : appointment.patient_id).toString();
    if (!profile || profile._id.toString() !== expectedProfileId) return NextResponse.json({ ok: false, error: "You are not a participant in this consultation." }, { status: 403 });

    const sharedSecret = process.env.TURN_SHARED_SECRET?.trim();
    const configuredUrls = process.env.TURN_URLS?.split(",").map((url) => url.trim()).filter(Boolean) ?? [];
    if (!sharedSecret || !configuredUrls.length) {
      return NextResponse.json({ ok: true, configured: false, iceServers: STUN_FALLBACK });
    }
    if (configuredUrls.some((url) => !/^turns?:[^\s,]+$/i.test(url))) {
      return NextResponse.json({ ok: false, error: "TURN server configuration is invalid." }, { status: 503 });
    }

    const requestedTtl = Number.parseInt(process.env.TURN_CREDENTIAL_TTL_SECONDS ?? "3600", 10);
    const ttlSeconds = Number.isFinite(requestedTtl) ? Math.min(Math.max(requestedTtl, 600), 86400) : 3600;
    const username = `${Math.floor(Date.now() / 1000) + ttlSeconds}:${user._id.toString()}`;
    const credential = createHmac("sha1", sharedSecret).update(username).digest("base64");
    const iceServers: RTCIceServer[] = [
      ...STUN_FALLBACK,
      { urls: configuredUrls, username, credential },
    ];
    return NextResponse.json({ ok: true, configured: true, iceServers }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[TURN credentials] Failed to generate relay credentials:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ ok: false, error: "Call relay credentials are temporarily unavailable." }, { status: 503 });
  }
}
