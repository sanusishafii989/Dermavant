"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { getWebRtcConfiguration } from "@/lib/webrtc";
import type { PatientClinicalContext } from "@/lib/consultationContext";
import {
  Activity,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Pill,
  Plus,
  Send,
  Video,
  VideoOff,
} from "lucide-react";

type Role = "doctor" | "patient";
type SignalType = "offer" | "answer" | "ice" | "hangup";
type RoomMessage = { id: string; role: Role; content: string; time: string };
type RoomSignal = { id: string; role: Role; type: SignalType; callId: string; payload: unknown };
type CallState = "idle" | "preparing" | "waiting" | "ringing" | "connecting" | "connected" | "ended" | "error";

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
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [incomingCall, setIncomingCall] = useState(false);
  const [readyToAnswer, setReadyToAnswer] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const callIdRef = useRef<string | null>(null);
  const seenSignalsRef = useRef(new Set<string>());
  const pendingOfferRef = useRef<RoomSignal | null>(null);
  const pendingLocalIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  const canSendIceRef = useRef(false);
  const pollBusyRef = useRef(false);
  const callStateRef = useRef<CallState>("idle");
  const contextLoadedRef = useRef(false);
  const signalHandlerRef = useRef<(signal: RoomSignal) => Promise<void>>(async () => {});

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream;
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = remoteStream;
  }, [remoteStream]);

  useEffect(() => {
    if (callState !== "connected") return;
    const timer = window.setInterval(() => setCallDuration((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(timer);
  }, [callState]);

  const sendSignal = useCallback(async (signalType: SignalType, callId: string, payload: unknown = null) => {
    await postRoom(appointmentId, { kind: "signal", type: signalType, callId, payload });
  }, [appointmentId]);

  const flushLocalIce = useCallback(async (callId: string) => {
    const candidates = pendingLocalIceRef.current.splice(0);
    for (const candidate of candidates) await sendSignal("ice", callId, candidate);
  }, [sendSignal]);

  const flushRemoteIce = useCallback(async (peer: RTCPeerConnection) => {
    const candidates = pendingRemoteIceRef.current.splice(0);
    for (const candidate of candidates) await peer.addIceCandidate(new RTCIceCandidate(candidate));
  }, []);

  const getLocalMedia = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("This browser does not support microphone or camera access.");
    }
    if (localStreamRef.current) return localStreamRef.current;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: type === "video",
    });
    localStreamRef.current = stream;
    setLocalStream(stream);
    return stream;
  }, [type]);

  const createPeer = useCallback((callId: string, stream: MediaStream) => {
    peerRef.current?.close();
    const peer = new RTCPeerConnection(getWebRtcConfiguration());
    callIdRef.current = callId;
    peer.onicecandidate = (event) => {
      if (!event.candidate) return;
      const candidate = event.candidate.toJSON();
      if (!canSendIceRef.current) pendingLocalIceRef.current.push(candidate);
      else void sendSignal("ice", callId, candidate).catch((error) => setRoomError(error.message));
    };
    peer.ontrack = (event) => {
      const [streamFromPeer] = event.streams;
      if (streamFromPeer) setRemoteStream(streamFromPeer);
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "connected") setCallState("connected");
      if (peer.connectionState === "failed") {
        setCallState("error");
        setRoomError("The call could not connect. Check firewall/network settings and try again.");
      }
      if (peer.connectionState === "disconnected") setCallState("waiting");
    };
    stream.getTracks().forEach((track) => peer.addTrack(track, stream));
    peerRef.current = peer;
    return peer;
  }, [sendSignal]);

  const acceptOffer = useCallback(async (signal: RoomSignal) => {
    const offer = signal.payload as RTCSessionDescriptionInit | null;
    if (!offer || !localStreamRef.current) return;
    const peer = createPeer(signal.callId, localStreamRef.current);
    callIdRef.current = signal.callId;
    pendingOfferRef.current = null;
    await peer.setRemoteDescription(new RTCSessionDescription(offer));
    await flushRemoteIce(peer);
    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    canSendIceRef.current = false;
    await sendSignal("answer", signal.callId, peer.localDescription?.toJSON() || answer);
    canSendIceRef.current = true;
    await flushLocalIce(signal.callId);
    setIncomingCall(false);
    setCallDuration(0);
    setCallState("connecting");
  }, [createPeer, flushLocalIce, flushRemoteIce, sendSignal]);

  const handleSignal = useCallback(async (signal: RoomSignal) => {
    if (seenSignalsRef.current.has(signal.id)) return;
    seenSignalsRef.current.add(signal.id);

    if (signal.type === "offer") {
      // If both participants initiated near-simultaneously, let the doctor's offer take priority cleanly.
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
        setCallState("connecting");
      }
    } else if (signal.type === "ice" && signal.payload) {
      const candidate = signal.payload as RTCIceCandidateInit;
      if (peerRef.current?.remoteDescription) {
        await peerRef.current.addIceCandidate(new RTCIceCandidate(candidate));
      } else {
        pendingRemoteIceRef.current.push(candidate);
      }
    } else if (signal.type === "hangup") {
      peerRef.current?.close();
      peerRef.current = null;
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
      setRemoteStream(null);
      callIdRef.current = null;
      pendingOfferRef.current = null;
      canSendIceRef.current = false;
      setReadyToAnswer(false);
      setIncomingCall(false);
      setCallState("ended");
    }
  }, [acceptOffer, flushRemoteIce, readyToAnswer, role]);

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
      peerRef.current?.close();
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [appointmentId, role]);

  const startOrJoinCall = async () => {
    setRoomError("");
    setCallState("preparing");
    try {
      const stream = await getLocalMedia();
      setMicOn(true);
      setVideoOn(type === "video");

      const pendingOffer = pendingOfferRef.current;
      if (pendingOffer) {
        setReadyToAnswer(true);
        await acceptOffer(pendingOffer);
        return;
      }

      const callId = crypto.randomUUID();
      const peer = createPeer(callId, stream);
      canSendIceRef.current = false;
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await sendSignal("offer", callId, peer.localDescription?.toJSON() || offer);
      canSendIceRef.current = true;
      await flushLocalIce(callId);
      setCallDuration(0);
      setCallState("waiting");
    } catch (error) {
      setCallState("error");
      setRoomError(error instanceof Error ? error.message : "Could not start the call. Check microphone and camera permissions.");
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
    }
  };

  const endCall = async () => {
    const callId = callIdRef.current;
    if (callId) await sendSignal("hangup", callId).catch(() => {});
    peerRef.current?.close();
    peerRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    callIdRef.current = null;
    pendingOfferRef.current = null;
    canSendIceRef.current = false;
    setReadyToAnswer(false);
    setIncomingCall(false);
    setCallState("ended");
  };

  const toggleMic = () => {
    const next = !micOn;
    localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = next; });
    setMicOn(next);
  };

  const toggleVideo = () => {
    const next = !videoOn;
    localStreamRef.current?.getVideoTracks().forEach((track) => { track.enabled = next; });
    setVideoOn(next);
  };

  const sendMessage = async () => {
    const content = input.trim();
    if (!content || sending) return;
    setSending(true);
    setRoomError("");
    setInput("");
    try {
      const data = await postRoom(appointmentId, { kind: "message", content });
      if (data.message) setMessages((current) => [...current, data.message]);
    } catch (error) {
      setInput(content);
      setRoomError(error instanceof Error ? error.message : "Message could not be sent.");
    } finally {
      setSending(false);
    }
  };

  const updatePrescription = (index: number, key: string, value: string) => {
    setPrescriptions((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  };

  const dictateNotes = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) { setRoomError("Speech-to-text is not available in this browser. You can type the note instead."); return; }
    const recognition = new SpeechRecognition();
    recognition.lang = "en-NG";
    recognition.interimResults = false;
    recognition.onresult = (event: any) => setClinicalNotes((current) => `${current}${current ? " " : ""}${event.results[0][0].transcript}`);
    recognition.onerror = () => setRoomError("Voice dictation stopped. Please try again or type the note.");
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
    connected: `Connected · ${formatDuration(callDuration)}`,
    ended: "Call ended",
    error: "Call unavailable",
  };

  return (
    <div className="flex flex-col gap-4 lg:h-[calc(100vh-7rem)] lg:min-h-[620px]">
      <Card className="flex shrink-0 flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-500/15 text-[var(--accent-cyan)]">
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
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-200">
          {roomError}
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
                <p className="text-sm font-semibold text-[var(--text-primary)]">Patient Clinical & AI Triage Brief</p>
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
                  <Activity className="h-3.5 w-3.5" /> Patient Vitals & Alerts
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
                <p className="flex items-center gap-1.5 font-semibold text-[var(--accent-gold)]">
                  <Brain className="h-3.5 w-3.5" /> Latest AI Triage Summary
                </p>
                {patientContext.latestTriage ? (
                  <>
                    <p className="text-[var(--text-primary)] line-clamp-2">
                      Symptoms: {patientContext.latestTriage.symptoms}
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
                  <p className="text-[var(--text-secondary)]">No prior AI triage report recorded for this patient.</p>
                )}
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      {role === "doctor" ? (
        <Card className="shrink-0 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-medium text-[var(--text-primary)]">Visit notes & prescription</p>
              <p className="text-xs text-secondary">Saved to the patient’s medical history & e-pharmacy ordering.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setPrescriptionOpen((open) => !open)}>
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

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[2fr_1fr]">
        <Card className="flex min-h-0 flex-col overflow-hidden p-0">
          {type === "chat" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-secondary">
              <MessageSquare className="h-14 w-14 text-[var(--accent-cyan)]/60" />
              <p>This appointment uses text consultation. Send messages in the live chat panel.</p>
            </div>
          ) : (
            <>
              <div className="relative flex aspect-video min-h-[220px] flex-1 items-center justify-center overflow-hidden bg-slate-950 p-3 lg:aspect-auto lg:min-h-0">
                {type === "video" && remoteStream ? (
                  <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full rounded-xl object-contain" />
                ) : (
                  <div className="flex flex-col items-center gap-3 text-center text-white">
                    {type === "voice" && remoteStream ? <audio ref={remoteAudioRef} autoPlay /> : null}
                    <div className="flex h-20 w-20 sm:h-24 sm:w-24 items-center justify-center rounded-full bg-teal-500/20 text-2xl sm:text-3xl font-bold text-teal-300">
                      {otherParty.charAt(0).toUpperCase()}
                    </div>
                    <p className="text-sm sm:text-base">
                      {remoteStream
                        ? otherParty
                        : incomingCall
                        ? `Incoming ${type} call from ${otherParty}…`
                        : callState === "waiting"
                        ? `Calling ${otherParty}…`
                        : `Ready to start ${type} consultation`}
                    </p>
                  </div>
                )}
                {type === "video" && localStream ? (
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="absolute bottom-3 right-3 h-24 w-32 rounded-xl border border-white/30 bg-black object-cover shadow-xl sm:bottom-5 sm:right-5 sm:h-28 sm:w-40"
                  />
                ) : null}
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-center gap-3 border-t border-[var(--border)] p-3 sm:p-4">
                {localStream ? (
                  <>
                    <button
                      type="button"
                      onClick={toggleMic}
                      title={micOn ? "Mute microphone" : "Unmute microphone"}
                      className={`flex h-11 w-11 items-center justify-center rounded-full ${micOn ? "bg-[var(--bg-input)] text-primary" : "bg-rose-500/20 text-rose-500"}`}
                    >
                      {micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
                    </button>
                    {type === "video" ? (
                      <button
                        type="button"
                        onClick={toggleVideo}
                        title={videoOn ? "Turn off camera" : "Turn on camera"}
                        className={`flex h-11 w-11 items-center justify-center rounded-full ${videoOn ? "bg-[var(--bg-input)] text-primary" : "bg-rose-500/20 text-rose-500"}`}
                      >
                        {videoOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
                      </button>
                    ) : null}
                    <Button variant="secondary" onClick={() => void endCall()} className="h-11 bg-rose-600 px-5 text-white hover:bg-rose-500">
                      <PhoneOff className="mr-2 h-4 w-4" /> End call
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
                    ) : incomingCall ? (
                      <PhoneIncoming className="mr-2 h-4 w-4" />
                    ) : type === "video" ? (
                      <Video className="mr-2 h-4 w-4" />
                    ) : (
                      <Phone className="mr-2 h-4 w-4" />
                    )}
                    {incomingCall ? "Answer incoming call" : `Start ${type} call`}
                  </Button>
                )}
              </div>
            </>
          )}
        </Card>

        <Card className="flex min-h-[300px] max-h-[420px] flex-col p-0 lg:min-h-0 lg:max-h-none">
          <div className="shrink-0 border-b border-[var(--border)] p-4">
            <p className="text-xs uppercase tracking-[0.2em] text-[var(--accent-cyan)]">Live chat</p>
            <h2 className="mt-1 text-sm font-semibold text-[var(--text-primary)]">Messages with {otherParty}</h2>
          </div>
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4">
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
