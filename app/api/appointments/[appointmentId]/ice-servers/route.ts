import mongoose from "mongoose";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Appointment, Doctor, Patient, User } from "@/models";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const STUN_FALLBACK: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];

function isIceServer(value: unknown): value is RTCIceServer {
  if (!value || typeof value !== "object" || !("urls" in value)) return false;
  const server = value as { urls: unknown; username?: unknown; credential?: unknown };
  const urls = typeof server.urls === "string"
    ? [server.urls]
    : Array.isArray(server.urls) && server.urls.every((url): url is string => typeof url === "string")
      ? server.urls
      : [];
  if (!urls.length || !urls.every((url) => /^(stun|turns?):/i.test(url))) return false;
  if (urls.some((url) => /^turns?:/i.test(url))) {
    return typeof server.username === "string" && typeof server.credential === "string";
  }
  return true;
}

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

    const appName = process.env.METERED_APP_NAME?.trim();
    const apiKey = process.env.METERED_API_KEY?.trim();
    if (!appName || !apiKey) {
      return NextResponse.json({ ok: true, configured: false, iceServers: STUN_FALLBACK });
    }
    if (!/^[a-z0-9-]+$/i.test(appName)) {
      return NextResponse.json({ ok: false, error: "TURN service configuration is invalid." }, { status: 503 });
    }

    const endpoint = new URL(`https://${appName}.metered.live/api/v1/turn/credentials`);
    endpoint.searchParams.set("apiKey", apiKey);
    const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) {
      console.error("[TURN credentials] Metered returned HTTP", response.status);
      return NextResponse.json({ ok: false, error: "Relay credentials could not be loaded." }, { status: 503 });
    }
    const payload: unknown = await response.json();
    const iceServers = Array.isArray(payload) ? payload.filter(isIceServer) : [];
    if (!iceServers.some((server) => {
      const urls = typeof server.urls === "string" ? [server.urls] : server.urls;
      return urls.some((url) => /^turns?:/i.test(url));
    })) {
      console.error("[TURN credentials] Metered response did not contain a relay server.");
      return NextResponse.json({ ok: false, error: "Relay credentials returned no TURN server." }, { status: 503 });
    }
    return NextResponse.json({ ok: true, configured: true, iceServers }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[TURN credentials] Failed to load relay configuration:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ ok: false, error: "Call relay configuration is temporarily unavailable." }, { status: 503 });
  }
}
