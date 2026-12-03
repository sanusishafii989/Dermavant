import mongoose from "mongoose";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { buildPatientClinicalContext } from "@/lib/consultationContext";
import { isActiveRingingCall, isUserRecentlyOnline, maskEmailAddress } from "@/lib/callPresence";
import { sendOfflineCallAlertEmail } from "@/lib/email";
import { AIReport, Appointment, ConsultationRoom, Doctor, Patient, User } from "@/models";

type RoomRole = "doctor" | "patient";
type SignalType = "offer" | "answer" | "ice" | "ice_batch" | "hangup";
type StoredMessage = { _id: mongoose.Types.ObjectId; role: RoomRole; content: string; created_at?: Date };
type StoredSignal = {
  _id: mongoose.Types.ObjectId;
  role: RoomRole;
  toRole: RoomRole;
  type: SignalType;
  callId: string;
  payload: unknown;
};

async function resolveRoomParticipant(appointmentId: string) {
  const { userId } = await auth();
  if (!userId) return { error: "Sign in is required.", status: 401 as const };
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    return { error: "Appointment not found.", status: 404 as const };
  }

  await connectDB();
  const user = await User.findOneAndUpdate(
    { clerkId: userId },
    { $set: { last_seen_at: new Date() } },
    { new: true }
  ).lean();
  if (!user || (user.role !== "doctor" && user.role !== "patient")) {
    return { error: "Only the appointment doctor and patient can enter this room.", status: 403 as const };
  }

  const appointment = await Appointment.findById(appointmentId).lean();
  if (!appointment || appointment.consultation_status !== "scheduled") {
    return { error: "This consultation is unavailable or has ended.", status: 404 as const };
  }
  if (appointment.payment_status !== "paid") {
    return { error: "Complete the consultation payment before joining the room.", status: 402 as const };
  }

  const profile = user.role === "doctor"
    ? await Doctor.findOne({ user_id: user._id as any }).lean()
    : await Patient.findOne({ user_id: user._id as any }).lean();
  const profileId = profile?._id?.toString();
  const appointmentProfileId = (user.role === "doctor" ? appointment.doctor_id : appointment.patient_id)?.toString();
  if (!profileId || profileId !== appointmentProfileId) {
    return { error: "You are not a participant in this consultation.", status: 403 as const };
  }

  return { user, role: user.role as RoomRole, appointment };
}

async function resolveCounterpartUser(appointment: any, currentRole: RoomRole) {
  const targetRole: RoomRole = currentRole === "doctor" ? "patient" : "doctor";
  const targetProfile =
    targetRole === "doctor"
      ? await Doctor.findById(appointment.doctor_id as any).lean()
      : await Patient.findById(appointment.patient_id as any).lean();
  if (!targetProfile?.user_id) return { targetRole, targetUser: null };
  const targetUser = await User.findById(targetProfile.user_id as any).lean();
  return { targetRole, targetUser };
}

async function getOrCreateRoom(appointmentId: mongoose.Types.ObjectId) {
  let room: any = await ConsultationRoom.findOne({ appointment_id: appointmentId } as any).exec();
  if (room) return room;
  try {
    return await ConsultationRoom.create({ appointment_id: appointmentId } as any);
  } catch (error: any) {
    if (error?.code !== 11000) throw error;
    room = await ConsultationRoom.findOne({ appointment_id: appointmentId } as any).exec();
    if (!room) throw error;
    return room;
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ appointmentId: string }> },
) {
  try {
    const { appointmentId } = await params;
    const participant = await resolveRoomParticipant(appointmentId);
    if ("error" in participant) {
      return NextResponse.json({ ok: false, error: participant.error }, { status: participant.status });
    }

    const room = await getOrCreateRoom(participant.appointment._id);
    const messages = (room.messages as StoredMessage[]).slice(-150).map((message: StoredMessage) => ({
      id: message._id.toString(),
      role: message.role,
      content: message.content,
      time: message.created_at,
    }));

    const callEnded = room.callStatus === "ended";
    const signals = room.currentCallId
      ? (room.signals as StoredSignal[])
          .filter((signal: StoredSignal) => {
            if (signal.callId !== room.currentCallId || signal.toRole !== participant.role) return false;
            if (callEnded && signal.type !== "hangup") return false;
            return true;
          })
          .map((signal: StoredSignal) => ({
            id: signal._id.toString(),
            role: signal.role,
            type: signal.type,
            callId: signal.callId,
            payload: signal.payload,
          }))
      : [];

    const url = new URL(request.url);
    const includeContext = participant.role === "doctor" && url.searchParams.get("includeContext") === "1";
    let patientContext = undefined;
    if (includeContext && participant.appointment.patient_id) {
      const patientDoc = await Patient.findById(participant.appointment.patient_id as any).lean();
      const latestReport = await AIReport.findOne({
        patient_id: participant.appointment.patient_id as any,
        deleted_at: null,
      } as any)
        .sort({ generated_at: -1 })
        .lean();
      patientContext = buildPatientClinicalContext(patientDoc, latestReport);
    }

    return NextResponse.json({
      ok: true,
      messages,
      signals,
      currentCallId: room.currentCallId,
      callStatus: room.callStatus || "idle",
      ringing: isActiveRingingCall({
        callStatus: room.callStatus,
        ringStartedAt: room.ringStartedAt,
      }),
      ...(patientContext ? { patientContext } : {}),
    });
  } catch (error) {
    console.error("[consultation room] Failed to load room:", error);
    return NextResponse.json({ ok: false, error: "Could not load this consultation room." }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ appointmentId: string }> },
) {
  try {
    const { appointmentId } = await params;
    const participant = await resolveRoomParticipant(appointmentId);
    if ("error" in participant) {
      return NextResponse.json({ ok: false, error: participant.error }, { status: participant.status });
    }

    const body = await request.json();
    const room = await getOrCreateRoom(participant.appointment._id);

    if (body.kind === "message") {
      const content = typeof body.content === "string" ? body.content.trim() : "";
      if (!content || content.length > 4000) {
        return NextResponse.json({ ok: false, error: "Messages must be between 1 and 4,000 characters." }, { status: 400 });
      }
      const messageId = new mongoose.Types.ObjectId();
      const createdAt = new Date();
      await ConsultationRoom.updateOne(
        { _id: room._id } as any,
        {
          $push: {
            messages: {
              $each: [{ _id: messageId, role: participant.role, content, created_at: createdAt }],
              $slice: -150,
            },
          },
        } as any,
      );
      return NextResponse.json({
        ok: true,
        message: { id: messageId.toString(), role: participant.role, content, time: createdAt },
      }, { status: 201 });
    }

    if (body.kind === "notify_offline") {
      const callId = typeof body.callId === "string" ? body.callId : "";
      if (!callId || room.currentCallId !== callId || room.callStatus !== "ringing") {
        return NextResponse.json({ ok: true, skipped: true });
      }
      if (room.notifiedCallId === callId) {
        return NextResponse.json({ ok: true, alreadyNotified: true });
      }
      const { targetRole, targetUser } = await resolveCounterpartUser(
        participant.appointment,
        participant.role
      );
      if (!targetUser?.email) {
        return NextResponse.json({
          ok: true,
          emailAlert: { attempted: false, sent: false, provider: "none", recipientMasked: "", reason: "No recipient email on file." },
        });
      }
      const emailAlert = await sendOfflineCallAlertEmail({
        recipientEmail: targetUser.email,
        recipientName: targetUser.fullName || targetRole,
        callerName: participant.user.fullName || participant.role,
        appointmentId: participant.appointment._id.toString(),
        recipientRole: targetRole,
        callType: (participant.appointment.type as "video" | "voice" | "chat") || "video",
      });
      if (emailAlert.sent) {
        await ConsultationRoom.updateOne(
          { _id: room._id } as any,
          { $set: { notifiedCallId: callId } } as any
        );
      }
      return NextResponse.json({ ok: true, emailAlert });
    }

    if (body.kind === "signal") {
      const type = body.type as SignalType;
      const callId = typeof body.callId === "string" ? body.callId : "";
      if (!["offer", "answer", "ice", "ice_batch", "hangup"].includes(type) || !/^[\w-]{8,100}$/.test(callId)) {
        return NextResponse.json({ ok: false, error: "Invalid call signal." }, { status: 400 });
      }
      const payload = body.payload ?? null;
      if (JSON.stringify(payload).length > 45000) {
        return NextResponse.json({ ok: false, error: "Call signal is too large." }, { status: 413 });
      }

      const update = {
        role: participant.role,
        toRole: participant.role === "doctor" ? "patient" : "doctor",
        type,
        callId,
        payload,
      };

      if (type === "offer") {
        const isIceRestart = Boolean(
          payload && typeof payload === "object" && (payload as { iceRestart?: unknown }).iceRestart === true
        );

        // Glare prevention: if the counterpart already initiated an active ringing call, attach to that call cleanly
        if (
          !isIceRestart &&
          room.callStatus === "ringing" &&
          room.currentCallId &&
          room.callerRole !== participant.role &&
          isActiveRingingCall({ callStatus: room.callStatus, ringStartedAt: room.ringStartedAt })
        ) {
          const existingOffer = (room.signals as StoredSignal[]).find(
            (s) => s.callId === room.currentCallId && s.type === "offer" && s.role !== participant.role
          );
          if (existingOffer) {
            return NextResponse.json({
              ok: true,
              alreadyRinging: true,
              existingOffer: {
                id: existingOffer._id.toString(),
                role: existingOffer.role,
                type: existingOffer.type,
                callId: existingOffer.callId,
                payload: existingOffer.payload,
              },
            });
          }
        }

        if (isIceRestart && room.currentCallId === callId) {
          await ConsultationRoom.updateOne(
            { _id: room._id } as any,
            { $push: { signals: { $each: [update], $slice: -60 } } } as any,
          );
          return NextResponse.json({ ok: true, iceRestarted: true });
        }

        await ConsultationRoom.updateOne(
          { _id: room._id } as any,
          {
            $set: {
              currentCallId: callId,
              callStatus: "ringing",
              callerRole: participant.role,
              ringStartedAt: new Date(),
            },
            $push: { signals: { $each: [update], $slice: -60 } },
          } as any,
        );

        const { targetRole, targetUser } = await resolveCounterpartUser(
          participant.appointment,
          participant.role
        );
        const recipientOnline = isUserRecentlyOnline(targetUser?.last_seen_at);
        const recipientEmailMasked = maskEmailAddress(targetUser?.email);
        let emailAlert = null;

        if (!recipientOnline && targetUser?.email && room.notifiedCallId !== callId) {
          emailAlert = await sendOfflineCallAlertEmail({
            recipientEmail: targetUser.email,
            recipientName: targetUser.fullName || targetRole,
            callerName: participant.user.fullName || participant.role,
            appointmentId: participant.appointment._id.toString(),
            recipientRole: targetRole,
            callType: (participant.appointment.type as "video" | "voice" | "chat") || "video",
          });
          if (emailAlert.sent) {
            await ConsultationRoom.updateOne(
              { _id: room._id } as any,
              { $set: { notifiedCallId: callId } } as any
            );
          }
        }

        return NextResponse.json({
          ok: true,
          recipientOnline,
          recipientEmailMasked,
          emailAlert,
        });
      }

      const statusSet =
        type === "answer"
          ? { callStatus: "connected" }
          : type === "hangup"
          ? { callStatus: "ended" }
          : null;

      const result = await ConsultationRoom.updateOne(
        { _id: room._id, currentCallId: callId } as any,
        {
          ...(statusSet ? { $set: statusSet } : {}),
          $push: { signals: { $each: [update], $slice: -60 } },
        } as any,
      );
      if (!result.matchedCount) {
        return NextResponse.json({ ok: false, error: "This call has ended. Start a new call to reconnect." }, { status: 409 });
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: "Unsupported room action." }, { status: 400 });
  } catch (error) {
    console.error("[consultation room] Failed to update room:", error);
    return NextResponse.json({ ok: false, error: "Could not send the consultation update." }, { status: 500 });
  }
}
