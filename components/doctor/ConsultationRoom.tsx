"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { getWebRtcConfiguration, hasTurnServer } from "@/lib/webrtc";
import { startIncomingRingtone, startOutgoingRingback, stopCallTone } from "@/lib/callRingtone";
import type { PatientClinicalContext } from "@/lib/consultationContext";
import {
  Activity,
  ArrowLeftRight,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Mail,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Pill,
  Plus,
  RefreshCw,
  Send,
  Video,
  VideoOff,
} from "lucide-react";

type Role = "doctor" | "patient";
type SignalType = "offer" | "answer" | "ice" | "ice_batch" | "hangup";
type RoomMessage = { id: string; role: Role; content: string; time: string };
type RoomSignal = { id: string; role: Role; type: SignalType; callId: string; payload: unknown };
type CallState =
  | "idle"
  | "preparing"
  | "waiting"
  | "ringing"
  | "connecting"
  | "reconnecting"
  | "connected"
  | "ended"
  | "error";

interface ConsultationRoomProps {
  appointmentId: string;
  patientName: string;
  doctorName: string;
  type: "video" | "voice" | "chat";
  role: Role;
}

async function postRoom(appointmentId: string, body: Record<string, unknown>) {
  const response = await fetch(`/api/appointments/${appointmentId}/room`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || "The consultation room could not be updated.");
  return data;
}

export function ConsultationRoom({ appointmentId, patientName, doctorName, type, role }: ConsultationRoomProps) {
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [prescriptionOpen, setPrescriptionOpen] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);
  const [patientContext, setPatientContext] = useState<PatientClinicalContext | null>(null);
  const [prescriptionSaving, setPrescriptionSaving] = useState(false);
  const [prescriptionSaved, setPrescriptionSaved] = useState(false);
  const [closing, setClosing] = useState(false);
  const [diagnosis, setDiagnosis] = useState("");
  const [clinicalNotes, setClinicalNotes] = useState("");
  const [prescriptions, setPrescriptions] = useState([{ medication_name: "", dosage: "", frequency: "", duration: "", instructions: "" }]);
  const [micOn, setMicOn] = useState(true);
  const [videoOn, setVideoOn] = useState(type === "video");
  const [callState, setCallState] = useState<CallState>("idle");
  const [callDuration, setCallDuration] = useState(0);
  const [roomError, setRoomError] = useState("");
  const [mediaNotice, setMediaNotice] = useState("");
  const [deliveryNotice, setDeliveryNotice] = useState("");
  const [sendingEmailAlert, setSendingEmailAlert] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [incomingCall, setIncomingCall] = useState(false);
  const [readyToAnswer, setReadyToAnswer] = useState(false);
  const [swapVideoView, setSwapVideoView] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isCssFullscreen, setIsCssFullscreen] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const mainVideoRef = useRef<HTMLVideoElement>(null);
  const pipVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const callIdRef = useRef<string | null>(null);
  const seenSignalsRef = useRef(new Set<string>());
  const pendingOfferRef = useRef<RoomSignal | null>(null);
  const pendingLocalIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  const canSendIceRef = useRef(false);
  const iceFlushTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pollBusyRef = useRef(false);
  const callStateRef = useRef<CallState>("idle");
  const contextLoadedRef = useRef(false);
  const autoAnsweredRef = useRef(false);
  const emailNotifiedForCallRef = useRef<string | null>(null);
  const isInitiatorRef = useRef(false);
  const iceRestartAttemptRef = useRef(0);
  const hasTurnRelayRef = useRef(false);
  const rtcConfigRef = useRef<RTCConfiguration | null>(null);
  const signalHandlerRef = useRef<(signal: RoomSignal) => Promise<void>>(async () => {});

  const fullscreenActive = isNativeFullscreen || isCssFullscreen;
  const mainStream = swapVideoView ? localStream : remoteStream;
  const pipStream = swapVideoView ? remoteStream : localStream;

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (mainVideoRef.current) {
      mainVideoRef.current.srcObject = mainStream;
      if (mainStream) mainVideoRef.current.play().catch(() => {});
    }
  }, [mainStream, fullscreenActive, swapVideoView]);

  useEffect(() => {
    if (pipVideoRef.current) {
      pipVideoRef.current.srcObject = pipStream;
      if (pipStream) pipVideoRef.current.play().catch(() => {});
    }
  }, [pipStream, fullscreenActive, swapVideoView]);

  useEffect(() => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
      if (remoteStream) remoteAudioRef.current.play().catch(() => {});
    }
  }, [remoteStream]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === stageContainerRef.current));
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && isCssFullscreen) {
        setIsCssFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isCssFullscreen]);

  useEffect(() => {
    if (callState !== "connected") return;
    const timer = window.setInterval(() => setCallDuration((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(timer);
  }, [callState]);

  // Audible ringing for incoming calls and ringback while waiting for recipient
  useEffect(() => {
    if (callState === "ringing" && incomingCall) {
      startIncomingRingtone();
      return () => stopCallTone();
    }
    if (callState === "waiting") {
      startOutgoingRingback();
      return () => stopCallTone();
    }
    stopCallTone();
  }, [callState, incomingCall]);

  // If recipient is logged in elsewhere or did not answer after 15s, send an instant email alert once
  useEffect(() => {
    if (callState !== "waiting" || !callIdRef.current) return;
    const activeCallId = callIdRef.current;
    if (emailNotifiedForCallRef.current === activeCallId) return;

    const timer = window.setTimeout(() => {
      if (callStateRef.current !== "waiting" || callIdRef.current !== activeCallId) return;
      if (emailNotifiedForCallRef.current === activeCallId) return;
      emailNotifiedForCallRef.current = activeCallId;

      void postRoom(appointmentId, { kind: "notify_offline", callId: activeCallId })
        .then((res) => {
          if (res?.emailAlert?.sent) {
            setDeliveryNotice(`No answer yet — email reminder sent to ${res.emailAlert.recipientMasked}.`);
          }
        })
        .catch(() => {});
    }, 15_000);

    return () => window.clearTimeout(timer);
  }, [appointmentId, callState]);

  const sendSignal = useCallback(async (signalType: SignalType, callId: string, payload: unknown = null) => {
    return postRoom(appointmentId, { kind: "signal", type: signalType, callId, payload });
  }, [appointmentId]);

  const fetchIceConfiguration = useCallback(async (): Promise<RTCConfiguration> => {
    if (rtcConfigRef.current) return rtcConfigRef.current;
    const fallback = getWebRtcConfiguration();
    hasTurnRelayRef.current = hasTurnServer(fallback.iceServers || []);

    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 2500);
      const response = await fetch("/api/calls/ice-config", {
        cache: "no-store",
        signal: controller.signal,
      });
      window.clearTimeout(timeout);

      if (response.ok) {
        const data = await response.json();
        if (data?.ok && Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          const config: RTCConfiguration = {
            iceServers: data.iceServers,
            iceCandidatePoolSize: typeof data.iceCandidatePoolSize === "number" ? data.iceCandidatePoolSize : 6,
          };
          rtcConfigRef.current = config;
          hasTurnRelayRef.current = Boolean(data.hasTurnRelay) || hasTurnServer(config.iceServers || []);
          return config;
        }
      }
    } catch {
      // Graceful fallback to default STUN/env config
    }

    rtcConfigRef.current = fallback;
    return fallback;
  }, []);

  const flushLocalIce = useCallback(async (callId: string) => {
    if (iceFlushTimerRef.current) {
      window.clearTimeout(iceFlushTimerRef.current);
      iceFlushTimerRef.current = null;
    }
    const candidates = pendingLocalIceRef.current.splice(0);
    if (candidates.length === 0) return;
    if (candidates.length === 1) {
      await sendSignal("ice", callId, candidates[0]).catch(() => {});
      return;
    }
    await sendSignal("ice_batch", callId, candidates).catch(() => {});
  }, [sendSignal]);

  const addIceCandidateSafe = useCallback(async (peer: RTCPeerConnection, candidate: RTCIceCandidateInit) => {
    try {
      await peer.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore stale/incompatible ICE candidates cleanly so polling continues uninterrupted
    }
  }, []);

  const flushRemoteIce = useCallback(async (peer: RTCPeerConnection) => {
    const candidates = pendingRemoteIceRef.current.splice(0);
    for (const candidate of candidates) {
      await addIceCandidateSafe(peer, candidate);
    }
  }, [addIceCandidateSafe]);

  const getLocalMedia = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("This browser does not support microphone or camera access.");
    }
    if (localStreamRef.current) return localStreamRef.current;
    setMediaNotice("");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: type === "video",
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      return stream;
    } catch (err: any) {
      if (type === "video" && (err?.name === "NotReadableError" || err?.name === "AbortError" || err?.name === "NotFoundError")) {
        const audioOnlyStream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
        localStreamRef.current = audioOnlyStream;
        setLocalStream(audioOnlyStream);
        setVideoOn(false);
        setMediaNotice("Camera is unavailable or busy in another tab — joined with microphone audio.");
        return audioOnlyStream;
      }
      throw err;
    }
  }, [type]);

  const triggerIceRestart = useCallback(async (peer: RTCPeerConnection, callId: string) => {
    if (!isInitiatorRef.current || iceRestartAttemptRef.current >= 1 || callIdRef.current !== callId) {
      return false;
    }
    iceRestartAttemptRef.current += 1;
    setCallState("reconnecting");
    setDeliveryNotice("Network changed — attempting automatic connection recovery…");
    try {
      if (typeof peer.restartIce === "function") {
        peer.restartIce();
      }
      const offer = await peer.createOffer({ iceRestart: true });
      await peer.setLocalDescription(offer);
      const serialized = peer.localDescription?.toJSON() || { type: offer.type, sdp: offer.sdp };
      await sendSignal("offer", callId, { ...serialized, iceRestart: true });
      await flushLocalIce(callId);
      return true;
    } catch {
      return false;
    }
  }, [flushLocalIce, sendSignal]);

  const createPeer = useCallback((callId: string, stream: MediaStream, rtcConfig: RTCConfiguration) => {
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (iceFlushTimerRef.current) {
      window.clearTimeout(iceFlushTimerRef.current);
      iceFlushTimerRef.current = null;
    }

    const switchingCall = callIdRef.current !== callId;
    if (switchingCall) {
      pendingLocalIceRef.current = [];
      pendingRemoteIceRef.current = [];
      iceRestartAttemptRef.current = 0;
    }

    peerRef.current?.close();
    const peer = new RTCPeerConnection(rtcConfig);
    callIdRef.current = callId;

    peer.onicecandidate = (event) => {
      if (!event.candidate) return;
      const candidate = event.candidate.toJSON();
      pendingLocalIceRef.current.push(candidate);
      if (!canSendIceRef.current) return;
      if (iceFlushTimerRef.current === null) {
        iceFlushTimerRef.current = window.setTimeout(() => {
          iceFlushTimerRef.current = null;
          void flushLocalIce(callId);
        }, 150);
      }
    };

    peer.ontrack = (event) => {
      const streamFromPeer = event.streams?.[0];
      if (streamFromPeer) {
        setRemoteStream(streamFromPeer);
        return;
      }
      setRemoteStream((prev) => {
        const next = prev ? new MediaStream(prev.getTracks()) : new MediaStream();
        if (!next.getTracks().some((t) => t.id === event.track.id)) {
          next.addTrack(event.track);
        }
        return next;
      });
    };

    const handleFailure = () => {
      if (callIdRef.current !== callId) return;
      void triggerIceRestart(peer, callId).then((restarted) => {
        if (restarted || callIdRef.current !== callId) return;
        stopCallTone();
        setCallState("error");
        setDeliveryNotice("");
        setRoomError(
          hasTurnRelayRef.current
            ? "The call could not connect across this network. Click Retry Call to reconnect."
            : "Wi-Fi/firewall blocked direct peer connection. Click Retry Call, or configure free Metered TURN (METERED_APP_NAME & METERED_API_KEY) for campus/strict Wi-Fi."
        );
      });
    };

    peer.onconnectionstatechange = () => {
      if (callIdRef.current !== callId) return;
      if (peer.connectionState === "connected") {
        if (reconnectTimerRef.current) {
          window.clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        stopCallTone();
        iceRestartAttemptRef.current = 0;
        setDeliveryNotice("");
        setRoomError("");
        setCallState("connected");
      } else if (peer.connectionState === "disconnected") {
        setCallState("reconnecting");
        if (!reconnectTimerRef.current) {
          reconnectTimerRef.current = window.setTimeout(() => {
            reconnectTimerRef.current = null;
            if (callIdRef.current === callId && peer.connectionState === "disconnected") {
              handleFailure();
            }
          }, 4500);
        }
      } else if (peer.connectionState === "failed") {
        handleFailure();
      }
    };

    peer.oniceconnectionstatechange = () => {
      if (callIdRef.current !== callId) return;
      if (peer.iceConnectionState === "failed") {
        handleFailure();
      }
    };

    stream.getTracks().forEach((track) => peer.addTrack(track, stream));
    peerRef.current = peer;
    return peer;
  }, [flushLocalIce, triggerIceRestart]);

  const acceptOffer = useCallback(async (signal: RoomSignal) => {
    const rawPayload = signal.payload as (RTCSessionDescriptionInit & { iceRestart?: boolean }) | null;
    if (!rawPayload || !rawPayload.type || !rawPayload.sdp || !localStreamRef.current) return;

    const isIceRestart = Boolean(
      rawPayload.iceRestart && peerRef.current && callIdRef.current === signal.callId
    );
    isInitiatorRef.current = false;

    const peer = isIceRestart && peerRef.current
      ? peerRef.current
      : createPeer(signal.callId, localStreamRef.current, await fetchIceConfiguration());

    callIdRef.current = signal.callId;
    pendingOfferRef.current = null;
    await peer.setRemoteDescription(new RTCSessionDescription({ type: rawPayload.type, sdp: rawPayload.sdp }));
    await flushRemoteIce(peer);
    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    canSendIceRef.current = false;
    await sendSignal("answer", signal.callId, peer.localDescription?.toJSON() || answer);
    canSendIceRef.current = true;
    await flushLocalIce(signal.callId);
    setIncomingCall(false);
    setDeliveryNotice("");
    setRoomError("");
    if (!isIceRestart) {
      setCallDuration(0);
    }
    setCallState("connecting");
  }, [createPeer, fetchIceConfiguration, flushLocalIce, flushRemoteIce, sendSignal]);

  const handleSignal = useCallback(async (signal: RoomSignal) => {
    if (seenSignalsRef.current.has(signal.id)) return;
    seenSignalsRef.current.add(signal.id);

    if (signal.type === "offer") {
      const payload = signal.payload as { iceRestart?: boolean } | null;
      if (payload?.iceRestart && peerRef.current && callIdRef.current === signal.callId && localStreamRef.current) {
        await acceptOffer(signal);
        return;
      }

      const isGlare = Boolean(callIdRef.current && callIdRef.current !== signal.callId && callStateRef.current === "waiting");
      if (isGlare && role === "doctor") {
        return;
      }
      pendingOfferRef.current = signal;
      callIdRef.current = signal.callId;
      setIncomingCall(true);
      if ((readyToAnswer || isGlare) && localStreamRef.current) {
        await acceptOffer(signal);
      } else {
        setCallState("ringing");
      }
      return;
    }

    if (signal.callId !== callIdRef.current) return;

    if (signal.type === "answer" && signal.payload && peerRef.current) {
      if (peerRef.current.signalingState === "have-local-offer") {
        await peerRef.current.setRemoteDescription(new RTCSessionDescription(signal.payload as RTCSessionDescriptionInit));
        await flushRemoteIce(peerRef.current);
        setDeliveryNotice("");
        setCallState("connecting");
      }
    } else if (signal.type === "ice" && signal.payload) {
      const candidate = signal.payload as RTCIceCandidateInit;
      if (peerRef.current?.remoteDescription) {
        await addIceCandidateSafe(peerRef.current, candidate);
      } else {
        pendingRemoteIceRef.current.push(candidate);
      }
    } else if (signal.type === "ice_batch" && Array.isArray(signal.payload)) {
      const candidates = signal.payload as RTCIceCandidateInit[];
      if (peerRef.current?.remoteDescription) {
        for (const candidate of candidates) {
          await addIceCandidateSafe(peerRef.current, candidate);
        }
      } else {
        pendingRemoteIceRef.current.push(...candidates);
      }
    } else if (signal.type === "hangup") {
      stopCallTone();
      peerRef.current?.close();
      peerRef.current = null;
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
      setRemoteStream(null);
      callIdRef.current = null;
      pendingOfferRef.current = null;
      canSendIceRef.current = false;
      isInitiatorRef.current = false;
      setReadyToAnswer(false);
      setIncomingCall(false);
      setDeliveryNotice("");
      setIsCssFullscreen(false);
      setCallState("ended");
    }
  }, [acceptOffer, addIceCandidateSafe, flushRemoteIce, readyToAnswer, role]);

  useEffect(() => {
    signalHandlerRef.current = handleSignal;
  }, [handleSignal]);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      if (!active || pollBusyRef.current) return;
      pollBusyRef.current = true;
      try {
        const shouldIncludeContext = role === "doctor" && !contextLoadedRef.current;
        const query = shouldIncludeContext ? "?includeContext=1" : "";
        const response = await fetch(`/api/appointments/${appointmentId}/room${query}`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || "Could not connect to the consultation room.");
        if (!active) return;

        if (data.patientContext) {
          setPatientContext(data.patientContext);
          contextLoadedRef.current = true;
          if (data.patientContext.latestTriage) {
            setBriefOpen(true);
          }
        }

        setMessages(Array.isArray(data.messages) ? data.messages : []);
        for (const signal of (Array.isArray(data.signals) ? data.signals : []) as RoomSignal[]) {
          await signalHandlerRef.current(signal);
        }
      } catch (error) {
        if (active && callStateRef.current !== "error") {
          setRoomError(error instanceof Error ? error.message : "Room connection lost.");
        }
      } finally {
        pollBusyRef.current = false;
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 1200);
    return () => {
      active = false;
      window.clearInterval(timer);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (iceFlushTimerRef.current) window.clearTimeout(iceFlushTimerRef.current);
      stopCallTone();
      peerRef.current?.close();
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [appointmentId, role]);

  const startOrJoinCall = useCallback(async () => {
    setRoomError("");
    setDeliveryNotice("");
    setCallState("preparing");
    try {
      const [stream, rtcConfig] = await Promise.all([getLocalMedia(), fetchIceConfiguration()]);
      setMicOn(true);
      setVideoOn(stream.getVideoTracks().length > 0 && type === "video");

      const pendingOffer = pendingOfferRef.current;
      if (pendingOffer) {
        setReadyToAnswer(true);
        setCallState("connecting");
        await acceptOffer(pendingOffer);
        return;
      }

      const callId = crypto.randomUUID();
      isInitiatorRef.current = true;
      iceRestartAttemptRef.current = 0;
      const peer = createPeer(callId, stream, rtcConfig);
      canSendIceRef.current = false;
      setCallState("waiting");
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      const offerResult = await sendSignal("offer", callId, peer.localDescription?.toJSON() || offer);

      // Glare resolution: counterpart started ringing first -> join their call cleanly
      if (offerResult?.alreadyRinging && offerResult?.existingOffer) {
        peer.close();
        peerRef.current = null;
        pendingLocalIceRef.current = [];
        seenSignalsRef.current.add(offerResult.existingOffer.id);
        setReadyToAnswer(true);
        setCallState("connecting");
        await acceptOffer(offerResult.existingOffer as RoomSignal);
        return;
      }

      canSendIceRef.current = true;
      await flushLocalIce(callId);
      setCallDuration(0);

      if (offerResult?.emailAlert?.sent) {
        emailNotifiedForCallRef.current = callId;
        setDeliveryNotice(
          `Recipient is offline — instant call alert emailed to ${offerResult.emailAlert.recipientMasked}.`
        );
      } else if (offerResult?.recipientOnline) {
        setDeliveryNotice("Recipient is online — ringing on their Aetheris Health device now.");
      } else if (offerResult?.emailAlert?.reason) {
        setDeliveryNotice(offerResult.emailAlert.reason);
      }
    } catch (error) {
      setCallState("error");
      setRoomError(error instanceof Error ? error.message : "Could not start the call. Check microphone and camera permissions.");
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
    }
  }, [acceptOffer, createPeer, fetchIceConfiguration, flushLocalIce, getLocalMedia, sendSignal, type]);

  // If arriving from the portal-wide IncomingCallWatcher "Answer Call" button (?answer=1), auto-join once offer loads
  useEffect(() => {
    if (typeof window === "undefined" || autoAnsweredRef.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("answer") === "1" && incomingCall && pendingOfferRef.current && callState === "ringing") {
      autoAnsweredRef.current = true;
      void startOrJoinCall();
    }
  }, [callState, incomingCall, startOrJoinCall]);

  const retryCall = async () => {
    peerRef.current?.close();
    peerRef.current = null;
    pendingOfferRef.current = null;
    callIdRef.current = null;
    canSendIceRef.current = false;
    isInitiatorRef.current = false;
    setRemoteStream(null);
    setRoomError("");
    await startOrJoinCall();
  };

  const declineIncomingCall = async () => {
    stopCallTone();
    const callId = pendingOfferRef.current?.callId || callIdRef.current;
    if (callId) {
      await sendSignal("hangup", callId, { declined: true }).catch(() => {});
    }
    pendingOfferRef.current = null;
    callIdRef.current = null;
    setIncomingCall(false);
    setReadyToAnswer(false);
    setCallState("ended");
  };

  const triggerManualEmailAlert = async () => {
    const activeCallId = callIdRef.current;
    if (!activeCallId) return;
    setSendingEmailAlert(true);
    try {
      const res = await postRoom(appointmentId, { kind: "notify_offline", callId: activeCallId });
      if (res?.emailAlert?.sent) {
        setDeliveryNotice(`Email reminder sent to ${res.emailAlert.recipientMasked}.`);
      } else if (res?.emailAlert?.reason) {
        setDeliveryNotice(res.emailAlert.reason);
      } else if (res?.alreadyNotified) {
        setDeliveryNotice("An email alert was already sent for this call.");
      }
    } catch {
      setDeliveryNotice("Could not send email reminder right now.");
    } finally {
      setSendingEmailAlert(false);
    }
  };

  const toggleFullscreen = async () => {
    const container = stageContainerRef.current;
    if (!container) return;

    if (isNativeFullscreen) {
      try {
        await document.exitFullscreen();
      } catch {
        setIsNativeFullscreen(false);
      }
      return;
    }
    if (isCssFullscreen) {
      setIsCssFullscreen(false);
      return;
    }

    if (typeof container.requestFullscreen === "function") {
      try {
        await container.requestFullscreen();
        return;
      } catch {
        // Fallback cleanly to full-viewport CSS fullscreen when native API is blocked
      }
    }
    setIsCssFullscreen(true);
  };

  const endCall = async () => {
    stopCallTone();
    if (isNativeFullscreen) {
      await document.exitFullscreen().catch(() => {});
    }
    setIsCssFullscreen(false);
    const activeCallId = callIdRef.current;
    if (activeCallId) {
      await sendSignal("hangup", activeCallId).catch(() => {});
    }
    peerRef.current?.close();
    peerRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    callIdRef.current = null;
    pendingOfferRef.current = null;
    canSendIceRef.current = false;
    isInitiatorRef.current = false;
    setReadyToAnswer(false);
    setIncomingCall(false);
    setDeliveryNotice("");
    setCallState("ended");
  };

  const toggleMic = () => {
    const next = !micOn;
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = next;
    });
    setMicOn(next);
  };

  const toggleVideo = () => {
    const next = !videoOn;
    localStreamRef.current?.getVideoTracks().forEach((track) => {
      track.enabled = next;
    });
    setVideoOn(next);
  };

  const sendMessage = async () => {
    const content = input.trim();
    if (!content) return;
    setSending(true);
    setRoomError("");
    try {
      const data = await postRoom(appointmentId, { kind: "message", content });
      if (data.message) setMessages((prev) => [...prev, data.message]);
      setInput("");
    } catch (error) {
      setRoomError(error instanceof Error ? error.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  };

  const updatePrescription = (index: number, field: string, value: string) => {
    setPrescriptions((current) => current.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
  };

  const dictateNotes = () => {
    const Recognition = (window as unknown as {
      SpeechRecognition?: new () => { lang: string; onresult: (e: any) => void; start: () => void };
      webkitSpeechRecognition?: new () => { lang: string; onresult: (e: any) => void; start: () => void };
    }).SpeechRecognition || (window as unknown as { webkitSpeechRecognition?: any }).webkitSpeechRecognition;
    if (!Recognition) {
      setRoomError("Voice dictation is not available in this browser.");
      return;
    }
    const recognition = new Recognition();
    recognition.lang = "en-NG";
    recognition.onresult = (event: any) => {
      const text = event.results?.[0]?.[0]?.transcript;
      if (text) setClinicalNotes((prev) => (prev ? `${prev} ${text}` : text));
    };
    recognition.start();
  };

  const savePrescription = async () => {
    setPrescriptionSaving(true);
    setRoomError("");
    try {
      const response = await fetch(`/api/appointments/${appointmentId}/prescription`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diagnosis: diagnosis.split(",").map((value) => value.trim()).filter(Boolean),
          notes: clinicalNotes,
          prescriptions,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Prescription could not be saved.");
      setPrescriptionSaved(true);
      setPrescriptionOpen(false);
    } catch (error) {
      setRoomError(error instanceof Error ? error.message : "Prescription could not be saved.");
    } finally {
      setPrescriptionSaving(false);
    }
  };

  const completeConsultation = async () => {
    setClosing(true);
    setRoomError("");
    try {
      const response = await fetch("/api/appointments", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId, consultation_status: "completed" }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Could not complete this consultation.");
      window.location.assign("/doctor/appointments");
    } catch (error) {
      setRoomError(error instanceof Error ? error.message : "Could not complete this consultation.");
      setClosing(false);
    }
  };

  const formatDuration = (seconds: number) =>
    `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  const otherParty = role === "doctor" ? patientName : doctorName;
  const statusLabel: Record<CallState, string> = {
    idle: "Ready",
    preparing: "Requesting media…",
    waiting: `Ringing ${otherParty}…`,
    ringing: "Incoming call",
    connecting: "Connecting…",
    reconnecting: "Reconnecting…",
    connected: `Connected · ${formatDuration(callDuration)}`,
    ended: "Call ended",
    error: "Call unavailable",
  };

  const renderCallControls = (floating = false) => (
    <div
      className={
        floating
          ? "flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-white/15 bg-slate-900/80 px-4 py-2.5 backdrop-blur-md shadow-2xl"
          : "flex shrink-0 flex-wrap items-center justify-center gap-3 border-t border-[var(--border)] p-3.5 sm:p-4"
      }
    >
      {localStream ? (
        <>
          <button
            type="button"
            onClick={toggleMic}
            title={micOn ? "Mute microphone" : "Unmute microphone"}
            aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
            className={`flex h-11 w-11 items-center justify-center rounded-full ${
              micOn
                ? floating
                  ? "bg-white/15 text-white hover:bg-white/25"
                  : "bg-[var(--bg-input)] text-primary"
                : "bg-rose-500/20 text-rose-400"
            }`}
          >
            {micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
          </button>

          {type === "video" ? (
            <button
              type="button"
              onClick={toggleVideo}
              title={videoOn ? "Turn off camera" : "Turn on camera"}
              aria-label={videoOn ? "Turn off camera" : "Turn on camera"}
              className={`flex h-11 w-11 items-center justify-center rounded-full ${
                videoOn
                  ? floating
                    ? "bg-white/15 text-white hover:bg-white/25"
                    : "bg-[var(--bg-input)] text-primary"
                  : "bg-rose-500/20 text-rose-400"
              }`}
            >
              {videoOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
            </button>
          ) : null}

          {type === "video" && remoteStream ? (
            <button
              type="button"
              onClick={() => setSwapVideoView((prev) => !prev)}
              title="Swap camera view"
              aria-label="Swap camera view"
              className={`flex h-11 w-11 items-center justify-center rounded-full ${
                floating ? "bg-white/15 text-white hover:bg-white/25" : "bg-[var(--bg-input)] text-primary"
              }`}
            >
              <ArrowLeftRight className="h-4 w-4" />
            </button>
          ) : null}

          {type === "video" ? (
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              title={fullscreenActive ? "Exit full screen" : "Full screen"}
              aria-label={fullscreenActive ? "Exit full screen" : "Full screen"}
              className={`flex h-11 w-11 items-center justify-center rounded-full ${
                floating ? "bg-white/15 text-white hover:bg-white/25" : "bg-[var(--bg-input)] text-primary"
              }`}
            >
              {fullscreenActive ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          ) : null}

          {callState === "error" || callState === "reconnecting" ? (
            <Button
              variant="secondary"
              onClick={() => void retryCall()}
              className="h-11 px-4"
            >
              <RefreshCw className="mr-2 h-4 w-4" /> Retry call
            </Button>
          ) : null}

          <Button variant="secondary" onClick={() => void endCall()} className="h-11 bg-rose-600 px-5 text-white hover:bg-rose-500 border-none">
            <PhoneOff className="mr-2 h-4 w-4" /> End call
          </Button>
        </>
      ) : incomingCall ? (
        <>
          <Button
            variant="secondary"
            onClick={() => void declineIncomingCall()}
            className="h-11 bg-rose-600 px-5 text-white hover:bg-rose-500 border-none"
          >
            <PhoneOff className="mr-2 h-4 w-4" /> Decline
          </Button>
          <Button
            variant="primary"
            onClick={() => void startOrJoinCall()}
            className="h-11 bg-emerald-600 px-6 text-white hover:bg-emerald-500"
          >
            <PhoneIncoming className="mr-2 h-4 w-4" /> Answer incoming call
          </Button>
        </>
      ) : (
        <Button
          variant="primary"
          onClick={() => void startOrJoinCall()}
          disabled={callState === "preparing"}
          className="h-11 px-6"
        >
          {callState === "preparing" ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : callState === "error" ? (
            <RefreshCw className="mr-2 h-4 w-4" />
          ) : type === "video" ? (
            <Video className="mr-2 h-4 w-4" />
          ) : (
            <Phone className="mr-2 h-4 w-4" />
          )}
          {callState === "error" ? `Retry ${type} call` : `Start ${type} call`}
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex shrink-0 flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/15 text-[var(--accent-cyan)]">
            {type === "video" ? <Video className="h-5 w-5" /> : type === "voice" ? <Phone className="h-5 w-5" /> : <MessageSquare className="h-5 w-5" />}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[0.2em] text-[var(--accent-cyan)]">Consultation room</p>
            <h1 className="truncate text-lg font-semibold text-[var(--text-primary)] sm:text-xl">{otherParty}</h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={callState === "connected" ? "success" : callState === "error" ? "danger" : "warning"}>{statusLabel[callState]}</Badge>
          <Badge variant="cyan" className="capitalize">{type} consultation</Badge>
        </div>
      </Card>

      {roomError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-200">
          <span>{roomError}</span>
          {type !== "chat" ? (
            <Button variant="secondary" size="sm" onClick={() => void retryCall()}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Retry Call
            </Button>
          ) : null}
        </div>
      ) : null}

      {mediaNotice ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200">
          {mediaNotice}
        </div>
      ) : null}

      {deliveryNotice ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-500/30 bg-teal-500/10 px-4 py-2.5 text-xs text-teal-800 dark:text-teal-200">
          <span>{deliveryNotice}</span>
          {callState === "waiting" ? (
            <button
              type="button"
              onClick={() => void triggerManualEmailAlert()}
              disabled={sendingEmailAlert}
              className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 bg-surface px-2.5 py-1 text-xs font-semibold text-[var(--accent-cyan)] hover:opacity-90 disabled:opacity-60"
            >
              <Mail className="h-3.5 w-3.5" />
              {sendingEmailAlert ? "Sending…" : "Email Reminder"}
            </button>
          ) : null}
        </div>
      ) : null}

      {role === "doctor" && patientContext ? (
        <Card className="shrink-0 p-3 sm:p-4">
          <button
            type="button"
            onClick={() => setBriefOpen((open) => !open)}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-500/15 text-[var(--accent-cyan)]">
                <Brain className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">Patient Clinical &amp; AI Triage Brief</p>
                <p className="text-xs text-secondary">
                  {patientContext.latestTriage
                    ? "Latest Gemini skin triage and patient vitals attached"
                    : "Patient vitals and medical allergies"}
                </p>
              </div>
            </div>
            {briefOpen ? <ChevronUp className="h-4 w-4 shrink-0 text-secondary" /> : <ChevronDown className="h-4 w-4 shrink-0 text-secondary" />}
          </button>

          {briefOpen ? (
            <div className="mt-3 grid gap-3 border-t border-[var(--border)] pt-3 md:grid-cols-2">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-input)] p-3 text-xs space-y-1.5">
                <p className="flex items-center gap-1.5 font-semibold text-[var(--accent-cyan)]">
                  <Activity className="h-3.5 w-3.5" /> Patient Vitals &amp; Alerts
                </p>
                <p className="text-[var(--text-primary)]">
                  Blood Group: <span className="font-semibold">{patientContext.vitals.bloodGroup || "Not set"}</span>
                  {patientContext.vitals.bloodPressure ? ` · BP: ${patientContext.vitals.bloodPressure}` : ""}
                </p>
                <p className="text-[var(--text-secondary)]">
                  Allergies: <span className="text-[var(--text-primary)]">{patientContext.vitals.allergies.length ? patientContext.vitals.allergies.join(", ") : "None reported"}</span>
                </p>
                {patientContext.vitals.chronicConditions.length ? (
                  <p className="text-[var(--text-secondary)]">
                    Chronic: <span className="text-[var(--text-primary)]">{patientContext.vitals.chronicConditions.join(", ")}</span>
                  </p>
                ) : null}
                {patientContext.vitals.currentMedications.length ? (
                  <p className="text-[var(--text-secondary)]">
                    Medications: <span className="text-[var(--text-primary)]">{patientContext.vitals.currentMedications.join(", ")}</span>
                  </p>
                ) : null}
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-input)] p-3 text-xs space-y-1.5">
                <p className="font-semibold text-[var(--accent-gold)]">Latest AI Triage Summary</p>
                {patientContext.latestTriage ? (
                  <>
                    <p className="text-[var(--text-primary)]">
                      Symptoms: <span className="text-[var(--text-secondary)]">{patientContext.latestTriage.symptoms || "Visual skin scan"}</span>
                    </p>
                    {patientContext.latestTriage.possibleConditions.length ? (
                      <p className="text-[var(--text-secondary)]">
                        Top match: <span className="font-semibold text-[var(--text-primary)]">{patientContext.latestTriage.possibleConditions[0].condition}</span>
                        {" "}({Math.round(patientContext.latestTriage.possibleConditions[0].confidence * 100)}%)
                      </p>
                    ) : null}
                    {patientContext.latestTriage.recommendation ? (
                      <p className="text-[var(--text-secondary)] line-clamp-2">
                        Guidance: {patientContext.latestTriage.recommendation}
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="text-[var(--text-secondary)]">No AI skin triage report uploaded yet.</p>
                )}
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      {role === "doctor" ? (
        <Card className="shrink-0 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">Visit notes &amp; prescription</p>
              <p className="text-xs text-secondary">Saved to the patient&apos;s medical history &amp; e-pharmacy ordering.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => setPrescriptionOpen((open) => !open)}>
                <Pill className="mr-1.5 h-4 w-4" />{prescriptionSaved ? "Update notes" : "Add prescription"}
              </Button>
              <Button size="sm" onClick={() => void completeConsultation()} disabled={closing}>
                <CheckCircle2 className="mr-1.5 h-4 w-4" />{closing ? "Closing…" : "Complete session"}
              </Button>
            </div>
          </div>
          {prescriptionSaved ? <p className="mt-2 text-xs text-emerald-500">Prescription or clinical note saved for {patientName}.</p> : null}
          {prescriptionOpen ? (
            <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-3">
              <label className="block text-xs text-secondary">
                Diagnosis, separated by commas
                <input
                  value={diagnosis}
                  onChange={(event) => setDiagnosis(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  placeholder="e.g. Acne vulgaris"
                />
              </label>
              {prescriptions.map((item, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-2">
                  {([["medication_name", "Medicine name"], ["dosage", "Dose"], ["frequency", "Frequency"], ["duration", "Duration"], ["instructions", "Instructions"]] as const).map(([key, label]) => (
                    <label key={key} className="block text-xs text-secondary">
                      {label}
                      <input
                        value={item[key]}
                        onChange={(event) => updatePrescription(index, key, event.target.value)}
                        className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)]"
                        placeholder={label}
                      />
                    </label>
                  ))}
                </div>
              ))}
              <button
                type="button"
                onClick={() => setPrescriptions((items) => [...items, { medication_name: "", dosage: "", frequency: "", duration: "", instructions: "" }])}
                className="inline-flex items-center gap-1 text-xs text-[var(--accent-cyan)]"
              >
                <Plus className="h-3.5 w-3.5" />Add another medicine
              </button>
              <label className="block text-xs text-secondary">
                Clinical note
                <textarea
                  rows={3}
                  value={clinicalNotes}
                  onChange={(event) => setClinicalNotes(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  placeholder="Consultation summary and patient instructions"
                />
              </label>
              <div className="flex flex-wrap justify-between gap-2">
                <button type="button" onClick={dictateNotes} className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-3 py-2 text-xs text-secondary">
                  <Mic className="h-3.5 w-3.5" />Dictate note
                </button>
                <Button size="sm" onClick={() => void savePrescription()} disabled={prescriptionSaving}>
                  {prescriptionSaving ? "Saving…" : "Save to patient record"}
                </Button>
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr] lg:items-start">
        <Card className="flex flex-col overflow-hidden p-0">
          {type === "chat" ? (
            <div className="flex min-h-[360px] flex-col items-center justify-center gap-3 p-6 text-center text-secondary lg:h-[572px]">
              <MessageSquare className="h-14 w-14 text-[var(--accent-cyan)]/60" />
              <p>This appointment uses text consultation. Send messages in the live chat panel.</p>
            </div>
          ) : (
            <>
              <div
                ref={stageContainerRef}
                className={
                  isCssFullscreen
                    ? "fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col items-center justify-center overflow-hidden bg-slate-950 p-3 sm:p-6"
                    : isNativeFullscreen
                    ? "relative flex h-screen w-screen flex-col items-center justify-center overflow-hidden bg-slate-950 p-3 sm:p-6"
                    : "relative flex min-h-[340px] sm:min-h-[420px] lg:h-[500px] w-full items-center justify-center overflow-hidden bg-slate-950 p-4"
                }
              >
                <audio ref={remoteAudioRef} autoPlay playsInline />

                {type === "video" && (remoteStream || localStream) ? (
                  <div className="absolute right-3 top-3 z-20 flex items-center gap-2">
                    {remoteStream && localStream ? (
                      <button
                        type="button"
                        onClick={() => setSwapVideoView((prev) => !prev)}
                        title="Swap camera view"
                        aria-label="Swap camera view"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-slate-900/75 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur-md hover:bg-slate-800/90"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Swap</span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => void toggleFullscreen()}
                      title={fullscreenActive ? "Exit full screen" : "Full screen"}
                      aria-label={fullscreenActive ? "Exit full screen" : "View full screen"}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-slate-900/75 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur-md hover:bg-slate-800/90"
                    >
                      {fullscreenActive ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                      <span className="hidden sm:inline">{fullscreenActive ? "Exit full screen" : "Full screen"}</span>
                    </button>
                  </div>
                ) : null}

                {type === "video" && mainStream ? (
                  <div className="relative h-full w-full overflow-hidden rounded-xl bg-black">
                    <video
                      ref={mainVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className={fullscreenActive ? "h-full w-full object-contain" : "h-full w-full object-cover"}
                    />
                    <span className="pointer-events-none absolute left-3 top-3 rounded-lg bg-slate-900/70 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
                      {swapVideoView ? "You" : otherParty}
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3.5 text-center text-white">
                    <div className="relative flex h-24 w-24 items-center justify-center rounded-full bg-teal-500/20 text-3xl font-bold text-teal-300">
                      {(callState === "waiting" || callState === "ringing" || callState === "reconnecting") ? (
                        <span className="absolute inset-0 animate-ping rounded-full bg-teal-400/25" aria-hidden="true" />
                      ) : null}
                      <span className="relative">{otherParty.charAt(0).toUpperCase()}</span>
                    </div>
                    <div className="space-y-1">
                      <p className="text-base font-semibold">
                        {remoteStream
                          ? otherParty
                          : incomingCall
                          ? `Incoming ${type} call from ${otherParty}`
                          : callState === "waiting"
                          ? `Ringing ${otherParty}…`
                          : callState === "reconnecting"
                          ? `Reconnecting to ${otherParty}…`
                          : `Ready to start ${type} consultation`}
                      </p>
                      <p className="text-xs text-slate-300">
                        {incomingCall
                          ? "Tap Answer below to connect live audio & video."
                          : callState === "waiting"
                          ? `Waiting for ${otherParty} to pick up…`
                          : callState === "reconnecting"
                          ? "Recovering network connection…"
                          : `Click Start ${type} call to ring ${otherParty}.`}
                      </p>
                    </div>
                  </div>
                )}

                {type === "video" && pipStream ? (
                  <button
                    type="button"
                    onClick={() => remoteStream && setSwapVideoView((prev) => !prev)}
                    title={remoteStream ? "Click to swap full camera view" : "Your camera preview"}
                    aria-label={remoteStream ? "Swap main and preview camera" : "Your camera preview"}
                    className={`group absolute z-20 overflow-hidden rounded-xl border border-white/30 bg-black shadow-2xl transition hover:border-teal-400 ${
                      fullscreenActive
                        ? "bottom-20 right-4 h-32 w-44 sm:bottom-24 sm:right-6 sm:h-44 sm:w-64"
                        : "bottom-4 right-4 h-28 w-36 sm:h-36 sm:w-48"
                    }`}
                  >
                    <video
                      ref={pipVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute bottom-1.5 left-1.5 rounded bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
                      {swapVideoView ? otherParty : "You"}
                    </span>
                  </button>
                ) : null}

                {fullscreenActive ? (
                  <div className="absolute bottom-4 left-1/2 z-30 -translate-x-1/2">
                    {renderCallControls(true)}
                  </div>
                ) : null}
              </div>

              {!fullscreenActive ? renderCallControls(false) : null}
            </>
          )}
        </Card>

        <Card className="flex h-[400px] lg:h-[572px] flex-col overflow-hidden p-0">
          <div className="shrink-0 border-b border-[var(--border)] p-4">
            <p className="text-xs uppercase tracking-[0.2em] text-[var(--accent-cyan)]">Live chat</p>
            <h2 className="mt-1 text-sm font-semibold text-[var(--text-primary)]">Messages with {otherParty}</h2>
          </div>

          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-4">
            {messages.length ? (
              <div className="space-y-3">
                {messages.map((message) => {
                  const isMe = message.role === role;
                  return (
                    <div key={message.id} className={`flex ${isMe ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[88%] rounded-2xl px-3 py-2 text-sm ${isMe ? "bg-[var(--accent-primary)] text-white" : "border border-[var(--border)] bg-[var(--bg-input)] text-[var(--text-primary)]"}`}>
                        {!isMe ? <p className="mb-1 text-xs font-medium text-[var(--accent-cyan)]">{message.role === "doctor" ? doctorName : patientName}</p> : null}
                        <p className="whitespace-pre-wrap break-words">{message.content}</p>
                        <p className="mt-1 text-right text-[10px] opacity-70">{new Date(message.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-secondary">Messages sent here will appear for both participants.</p>
            )}
          </div>

          <form className="flex shrink-0 items-end gap-2 border-t border-[var(--border)] p-3" onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
            <textarea
              className="flex-1 resize-none rounded-xl border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-cyan)] focus:outline-none"
              rows={1}
              placeholder="Write a message…"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }}
              maxLength={4000}
              disabled={sending}
            />
            <Button type="submit" size="sm" className="h-10 px-3" disabled={!input.trim() || sending}>
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
