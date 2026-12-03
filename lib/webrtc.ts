export function getWebRtcConfiguration(env: Record<string, string | undefined> = process.env): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
  ];

  const turnUrl = (env.NEXT_PUBLIC_WEBRTC_TURN_URL || "").trim();
  const turnUsername = (env.NEXT_PUBLIC_WEBRTC_TURN_USERNAME || "").trim();
  const turnCredential = (env.NEXT_PUBLIC_WEBRTC_TURN_CREDENTIAL || "").trim();

  if (turnUrl) {
    const turnServer: RTCIceServer = { urls: turnUrl.split(",").map((u) => u.trim()).filter(Boolean) };
    if (turnUsername) turnServer.username = turnUsername;
    if (turnCredential) turnServer.credential = turnCredential;
    iceServers.push(turnServer);
  }

  return {
    iceServers,
    iceCandidatePoolSize: 4,
  };
}
