"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Video, Phone, MessageSquare, Mic, MicOff, VideoOff, PhoneOff, Send, Loader2, Pill, Plus, CheckCircle2, RefreshCw } from "lucide-react";

type Role = "doctor" | "patient";
type SignalType = "offer" | "answer" | "ice" | "hangup";
type RoomMessage = { id: string; role: Role; content: string; time: string };
type RoomSignal = {
  id: string;
  role: Role;
  type: SignalType;
  callId: string;
  payload: RTCSessionDescriptionInit | RTCIceCandidateInit | null;
};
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
  const turnConfiguredRef = useRef(false);
  const [relayWarning, setRelayWarning] = useState("");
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
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: "stun:stun.l.google.com:19302" }]);
  const iceConfigLoadedRef = useRef(false);
  const callIdRef = useRef<string | null>(null);
  const seenSignalsRef = useRef(new Set<string>());
  const pendingOfferRef = useRef<RoomSignal | null>(null);
  const pendingLocalIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  const canSendIceRef = useRef(false);
  const pollBusyRef = useRef(false);
  const callStateRef = useRef<CallState>("idle");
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
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser does not support microphone or camera access.");
    if (localStreamRef.current) return localStreamRef.current;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: type === "video",
    });
    localStreamRef.current = stream;
    setLocalStream(stream);
    return stream;
  }, [type]);

  const loadIceServers = useCallback(async (refresh = false) => {
    if (refresh) iceConfigLoadedRef.current = false;
    if (iceConfigLoadedRef.current) return;
    iceConfigLoadedRef.current = true;
    try {
      const response = await fetch(`/api/appointments/${appointmentId}/ice-servers`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.ok || !Array.isArray(data.iceServers)) {
        throw new Error(data.error || "Call relay configuration could not be loaded.");
      }
      iceServersRef.current = data.iceServers as RTCIceServer[];
      const configured = data.configured === true;
      turnConfiguredRef.current = configured;
      setRelayWarning(configured ? "" : "The Dermavant TURN server is not configured. Calls may fail on campus or restricted Wi-Fi.");
    } catch (error) {
      iceConfigLoadedRef.current = false;
      turnConfiguredRef.current = false;
      setRelayWarning(error instanceof Error ? error.message : "TURN server configuration is unavailable. Calls may fail on restricted Wi-Fi.");
    }
  }, [appointmentId]);

  const createPeer = useCallback((callId: string, stream: MediaStream) => {
    peerRef.current?.close();
    const peer = new RTCPeerConnection({ iceServers: iceServersRef.current });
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
        setRoomError(turnConfiguredRef.current
          ? "The call could not connect through the relay. Retry the call or switch networks."
          : "This network may block direct calls. Configure the Dermavant TURN server in Vercel, then retry the call.");
      }
      if (peer.connectionState === "disconnected") setCallState("waiting");
    };
    stream.getTracks().forEach((track) => peer.addTrack(track, stream));
    peerRef.current = peer;
    return peer;
  }, [sendSignal]);

  const acceptOffer = useCallback(async (signal: RoomSignal) => {
    const offer = signal.payload as RTCSessionDescriptionInit | null;
    if (!offer || role !== "doctor" || !localStreamRef.current) return;
    const peer = peerRef.current || createPeer(signal.callId, localStreamRef.current);
    callIdRef.current = signal.callId;
    await peer.setRemoteDescription(new RTCSessionDescription(offer));
    await flushRemoteIce(peer);
    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    canSendIceRef.current = false;
    await sendSignal("answer", signal.callId, peer.localDescription?.toJSON() || answer);
    canSendIceRef.current = true;
    await flushLocalIce(signal.callId);
    setIncomingCall(false);
    setCallState("connecting");
  }, [createPeer, flushLocalIce, flushRemoteIce, role, sendSignal]);

  const handleSignal = useCallback(async (signal: RoomSignal) => {
    if (seenSignalsRef.current.has(signal.id)) return;
    seenSignalsRef.current.add(signal.id);

    if (signal.type === "offer" && role === "doctor") {
      pendingOfferRef.current = signal;
      callIdRef.current = signal.callId;
      setIncomingCall(true);
      if (readyToAnswer && localStreamRef.current) await acceptOffer(signal);
      else setCallState("ringing");
      return;
    }

    if (signal.callId !== callIdRef.current) return;
    if (signal.type === "answer" && role === "patient" && signal.payload && peerRef.current) {
      await peerRef.current.setRemoteDescription(new RTCSessionDescription(signal.payload as RTCSessionDescriptionInit));
      await flushRemoteIce(peerRef.current);
      setCallState("connecting");
    } else if (signal.type === "ice" && signal.payload) {
      const candidate = signal.payload as RTCIceCandidateInit;
      if (peerRef.current?.remoteDescription) await peerRef.current.addIceCandidate(new RTCIceCandidate(candidate));
      else pendingRemoteIceRef.current.push(candidate);
    } else if (signal.type === "hangup") {
      peerRef.current?.close();
      peerRef.current = null;
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
      setRemoteStream(null);
      callIdRef.current = null;
      canSendIceRef.current = false;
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
        const response = await fetch(`/api/appointments/${appointmentId}/room`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || "Could not connect to the consultation room.");
        if (!active) return;
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        for (const signal of (Array.isArray(data.signals) ? data.signals : []) as RoomSignal[]) {
          await signalHandlerRef.current(signal);
        }
        if (role === "doctor" && data.currentCallId && data.currentCallId !== callIdRef.current && !data.signals?.length) {
          setCallState((current) => current === "idle" ? "waiting" : current);
        }
      } catch (error) {
        if (active && callStateRef.current !== "error") setRoomError(error instanceof Error ? error.message : "Room connection lost.");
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
      await loadIceServers();
      const stream = await getLocalMedia();
      setMicOn(true);
      if (role === "patient") {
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
      } else {
        setReadyToAnswer(true);
        const offer = pendingOfferRef.current;
        if (offer) await acceptOffer(offer);
        else setCallState("waiting");
      }
    } catch (error) {
      setCallState("error");
      setRoomError(error instanceof Error ? error.message : "Could not start the call. Check microphone and camera permissions.");
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
    }
  };

  const retryCall = async () => {
    peerRef.current?.close();
    peerRef.current = null;
    setRemoteStream(null);
    callIdRef.current = null;
    pendingOfferRef.current = null;
    pendingLocalIceRef.current = [];
    pendingRemoteIceRef.current = [];
    canSendIceRef.current = false;
    setIncomingCall(false);
    setRoomError("");
    setCallDuration(0);
    if (role === "patient") {
      seenSignalsRef.current.clear();
      await loadIceServers(true);
      await startOrJoinCall();
      return;
    }
    setReadyToAnswer(true);
    setCallState("waiting");
    try {
      await loadIceServers(true);
      await getLocalMedia();
      if (pendingOfferRef.current) await acceptOffer(pendingOfferRef.current);
    } catch (error) {
      setCallState("error");
      setRoomError(error instanceof Error ? error.message : "Could not prepare the call. Check microphone and camera permissions.");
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
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ diagnosis: diagnosis.split(",").map((value) => value.trim()).filter(Boolean), notes: clinicalNotes, prescriptions }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Prescription could not be saved.");
      setPrescriptionSaved(true);
      setPrescriptionOpen(false);
    } catch (error) {
      setRoomError(error instanceof Error ? error.message : "Prescription could not be saved.");
    } finally { setPrescriptionSaving(false); }
  };

  const completeConsultation = async () => {
    setClosing(true);
    setRoomError("");
    try {
      const response = await fetch("/api/appointments", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appointmentId, consultation_status: "completed" }) });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Could not complete this consultation.");
      window.location.assign("/doctor/appointments");
    } catch (error) {
      setRoomError(error instanceof Error ? error.message : "Could not complete this consultation.");
      setClosing(false);
    }
  };

  const formatDuration = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const otherParty = role === "doctor" ? patientName : doctorName;
  const statusLabel: Record<CallState, string> = {
    idle: "Ready",
    preparing: "Requesting media…",
    waiting: role === "doctor" ? "Waiting for patient" : "Calling…",
    ringing: "Incoming call",
    connecting: "Connecting…",
    connected: `Connected · ${formatDuration(callDuration)}`,
    ended: "Call ended",
    error: "Call unavailable",
  };

  return (
    <div className="flex h-[calc(100vh-7rem)] min-h-[620px] flex-col gap-4">
      <Card className="flex shrink-0 items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--accent-cyan)]/15 text-[var(--accent-cyan)]">
            {type === "video" ? <Video className="h-6 w-6" /> : type === "voice" ? <Phone className="h-6 w-6" /> : <MessageSquare className="h-6 w-6" />}
          </div>
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[var(--accent-cyan)]">Consultation room</p>
            <h1 className="mt-1 text-xl font-semibold text-[var(--text-primary)]">{otherParty}</h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Badge variant={callState === "connected" ? "success" : callState === "error" ? "danger" : "warning"}>{statusLabel[callState]}</Badge>
          <Badge variant="cyan" className="capitalize">{type} consultation</Badge>
        </div>
      </Card>

      {roomError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"><span>{roomError}</span>{callState === "error" && type !== "chat" ? <Button size="sm" variant="secondary" onClick={() => void retryCall()}><RefreshCw className="mr-1.5 h-4 w-4" />Retry call</Button> : null}</div> : null}
      {relayWarning && callState === "error" && type !== "chat" ? <p className="text-xs text-secondary">{relayWarning}</p> : null}

      {role === "doctor" ? <Card className="shrink-0 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><p className="font-medium text-[var(--text-primary)]">Visit notes & prescription</p><p className="text-xs text-secondary">Saved to the patient’s medical history.</p></div>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setPrescriptionOpen((open) => !open)}><Pill className="mr-1.5 h-4 w-4" />{prescriptionSaved ? "Update notes" : "Add prescription"}</Button>
            <Button size="sm" onClick={() => void completeConsultation()} disabled={closing}><CheckCircle2 className="mr-1.5 h-4 w-4" />{closing ? "Closing…" : "Complete session"}</Button>
          </div>
        </div>
        {prescriptionSaved ? <p className="mt-2 text-xs text-emerald-400">Prescription or clinical note saved for {patientName}.</p> : null}
        {prescriptionOpen ? <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-3">
          <label className="block text-xs text-secondary">Diagnosis, separated by commas<input value={diagnosis} onChange={(event) => setDiagnosis(event.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)]" placeholder="e.g. Acne vulgaris" /></label>
          {prescriptions.map((item, index) => <div key={index} className="grid gap-2 sm:grid-cols-2">
            {([["medication_name", "Medicine name"], ["dosage", "Dose"], ["frequency", "Frequency"], ["duration", "Duration"], ["instructions", "Instructions"]] as const).map(([key, label]) => <label key={key} className="block text-xs text-secondary">{label}<input value={item[key]} onChange={(event) => updatePrescription(index, key, event.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)]" placeholder={label} /></label>)}
          </div>)}
          <button type="button" onClick={() => setPrescriptions((items) => [...items, { medication_name: "", dosage: "", frequency: "", duration: "", instructions: "" }])} className="inline-flex items-center gap-1 text-xs text-[var(--accent-cyan)]"><Plus className="h-3.5 w-3.5" />Add another medicine</button>
          <label className="block text-xs text-secondary">Clinical note<textarea rows={3} value={clinicalNotes} onChange={(event) => setClinicalNotes(event.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)]" placeholder="Consultation summary and patient instructions" /></label>
          <div className="flex flex-wrap justify-between gap-2"><button type="button" onClick={dictateNotes} className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-3 py-2 text-xs text-secondary"><Mic className="h-3.5 w-3.5" />Dictate note</button><Button size="sm" onClick={() => void savePrescription()} disabled={prescriptionSaving}>{prescriptionSaving ? "Saving…" : "Save to patient record"}</Button></div>
        </div> : null}
      </Card> : null}

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[2fr_1fr]">
        <Card className="flex min-h-0 flex-col overflow-hidden p-0">
          {type === "chat" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center text-secondary">
              <MessageSquare className="h-14 w-14 text-[var(--accent-cyan)]/50" />
              <p>This appointment uses text consultation. Send messages in the chat panel.</p>
            </div>
          ) : (
            <>
              <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-slate-950 p-3">
                {type === "video" && remoteStream ? (
                  <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full rounded-xl object-contain" />
                ) : (
                  <div className="flex flex-col items-center gap-3 text-center text-white">
                    {type === "voice" && remoteStream ? <audio ref={remoteAudioRef} autoPlay /> : null}
                    <div className="flex h-24 w-24 items-center justify-center rounded-full bg-cyan-500/20 text-3xl font-bold text-cyan-300">
                      {otherParty.charAt(0).toUpperCase()}
                    </div>
                    <p>{remoteStream ? otherParty : callState === "ringing" ? "Incoming call…" : "Waiting for the other participant…"}</p>
                  </div>
                )}
                {type === "video" && localStream ? (
                  <video ref={localVideoRef} autoPlay muted playsInline className="absolute bottom-5 right-5 h-28 w-40 rounded-xl border border-white/30 bg-black object-cover shadow-xl" />
                ) : null}
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-center gap-3 border-t border-[var(--border)] p-4">
                {localStream ? (
                  <>
                    <button type="button" onClick={toggleMic} title={micOn ? "Mute microphone" : "Unmute microphone"} className={`flex h-12 w-12 items-center justify-center rounded-full ${micOn ? "bg-[var(--bg-input)] text-primary" : "bg-rose-500/20 text-rose-400"}`}>
                      {micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
                    </button>
                    {type === "video" ? <button type="button" onClick={toggleVideo} title={videoOn ? "Turn off camera" : "Turn on camera"} className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-input)] text-primary">{videoOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}</button> : null}
                    <Button variant="secondary" onClick={() => void endCall()} className="h-12 bg-rose-600 px-5 text-white hover:bg-rose-500">
                      <PhoneOff className="mr-2 h-4 w-4" /> End call
                    </Button>
                  </>
                ) : (
                  <Button variant="primary" onClick={() => void startOrJoinCall()} disabled={callState === "preparing" || (role === "doctor" && callState === "connected")} className="h-12 px-6">
                    {callState === "preparing" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : type === "video" ? <Video className="mr-2 h-4 w-4" /> : <Phone className="mr-2 h-4 w-4" />}
                    {role === "doctor" ? (incomingCall ? "Join incoming call" : readyToAnswer ? "Waiting for patient" : "Enable mic and join") : `Start ${type} call`}
                  </Button>
                )}
              </div>
            </>
          )}
        </Card>

        <Card className="flex min-h-0 flex-col p-0">
          <div className="shrink-0 border-b border-[var(--border)] p-4">
            <p className="text-xs uppercase tracking-[0.2em] text-[var(--accent-cyan)]">Live chat</p>
            <h2 className="mt-1 text-sm font-semibold text-[var(--text-primary)]">Messages with {otherParty}</h2>
          </div>
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4">
            {messages.length ? <div className="space-y-3">
              {messages.map((message) => {
                const isMe = message.role === role;
                return <div key={message.id} className={`flex ${isMe ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[88%] rounded-2xl px-3 py-2 text-sm ${isMe ? "bg-[var(--accent-cyan)] text-white" : "border border-[var(--border)] bg-[var(--bg-input)] text-[var(--text-primary)]"}`}>
                    {!isMe ? <p className="mb-1 text-xs font-medium text-[var(--accent-cyan)]">{message.role === "doctor" ? doctorName : patientName}</p> : null}
                    <p className="whitespace-pre-wrap break-words">{message.content}</p>
                    <p className="mt-1 text-right text-[10px] opacity-70">{new Date(message.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
                  </div>
                </div>;
              })}
            </div> : <p className="text-sm text-secondary">Messages sent here will appear for both participants.</p>}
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
