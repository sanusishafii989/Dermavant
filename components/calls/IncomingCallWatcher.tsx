"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Phone, PhoneIncoming, PhoneOff, Video } from "lucide-react";
import { startIncomingRingtone, stopCallTone } from "@/lib/callRingtone";

interface IncomingCallPayload {
  appointmentId: string;
  callId: string;
  callerName: string;
  callerRole: "doctor" | "patient";
  type: "video" | "voice" | "chat";
  roomHref: string;
}

export function IncomingCallWatcher() {
  const pathname = usePathname();
  const router = useRouter();
  const [incomingCall, setIncomingCall] = useState<IncomingCallPayload | null>(null);
  const [declining, setDeclining] = useState(false);
  const dismissedCallIdRef = useRef<string | null>(null);
  const ringingCallIdRef = useRef<string | null>(null);

  const isAlreadyInRoom = Boolean(
    incomingCall && pathname?.includes(`/consultation/${incomingCall.appointmentId}`)
  );

  useEffect(() => {
    let active = true;

    const checkIncoming = async () => {
      try {
        const res = await fetch("/api/calls/incoming", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; incomingCall?: IncomingCallPayload | null };
        if (!active) return;

        const next = data?.incomingCall ?? null;
        if (!next || dismissedCallIdRef.current === next.callId) {
          setIncomingCall(null);
          return;
        }
        setIncomingCall(next);
      } catch {
        // ignore transient network errors during background heartbeat
      }
    };

    void checkIncoming();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkIncoming();
      }
    }, 3500);

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void checkIncoming();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisible);
      stopCallTone();
    };
  }, []);

  useEffect(() => {
    if (incomingCall && !isAlreadyInRoom) {
      if (ringingCallIdRef.current !== incomingCall.callId) {
        ringingCallIdRef.current = incomingCall.callId;
        startIncomingRingtone();
      }
    } else if (ringingCallIdRef.current) {
      ringingCallIdRef.current = null;
      stopCallTone();
    }
  }, [incomingCall, isAlreadyInRoom]);

  if (!incomingCall || isAlreadyInRoom) {
    return null;
  }

  const handleAnswer = () => {
    stopCallTone();
    ringingCallIdRef.current = null;
    const href = incomingCall.roomHref;
    setIncomingCall(null);
    router.push(href);
  };

  const handleDecline = async () => {
    setDeclining(true);
    stopCallTone();
    dismissedCallIdRef.current = incomingCall.callId;
    ringingCallIdRef.current = null;
    try {
      await fetch(`/api/appointments/${incomingCall.appointmentId}/room`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "signal",
          type: "hangup",
          callId: incomingCall.callId,
          payload: { declined: true },
        }),
      });
    } catch {
      // ignore decline network error
    } finally {
      setDeclining(false);
      setIncomingCall(null);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      aria-label={`Incoming ${incomingCall.type} call from ${incomingCall.callerName}`}
      className="fixed inset-x-4 top-[calc(4.5rem+env(safe-area-inset-top))] z-[80] mx-auto max-w-md rounded-2xl border border-emerald-500/40 glass-modal p-4 shadow-2xl sm:inset-x-auto sm:right-6 sm:top-6 sm:w-96"
    >
      <div className="flex items-start gap-3.5">
        <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-500">
          <span className="absolute inset-0 animate-ping rounded-2xl bg-emerald-500/25" aria-hidden="true" />
          {incomingCall.type === "video" ? (
            <Video className="relative h-6 w-6" aria-hidden="true" />
          ) : (
            <PhoneIncoming className="relative h-6 w-6" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-500">
            Incoming {incomingCall.type} call
          </p>
          <p className="mt-0.5 truncate text-base font-bold text-primary">
            {incomingCall.callerName}
          </p>
          <p className="mt-0.5 text-xs text-secondary">
            Waiting for you in the Aetheris Health consultation room
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => void handleDecline()}
          disabled={declining}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-500 transition-colors hover:bg-rose-500/25 disabled:opacity-60"
        >
          <PhoneOff className="h-4 w-4" aria-hidden="true" />
          {declining ? "Declining…" : "Decline"}
        </button>

        <button
          type="button"
          onClick={handleAnswer}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-emerald-600/25 transition-colors hover:bg-emerald-500"
        >
          <Phone className="h-4 w-4" aria-hidden="true" />
          Answer Call
        </button>
      </div>
    </div>
  );
}
