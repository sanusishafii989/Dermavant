export const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.relay.metered.ca:80" },
];

export function hasTurnServer(iceServers: RTCIceServer[]): boolean {
  return iceServers.some((server) => {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    return urls.some((u) => typeof u === "string" && /^turns?:/i.test(u.trim()));
  });
}

export function mergeIceServers(base: RTCIceServer[], extra: RTCIceServer[]): RTCIceServer[] {
  const seen = new Set<string>();
  const result: RTCIceServer[] = [];

  for (const server of [...base, ...extra]) {
    const rawUrls = Array.isArray(server.urls) ? server.urls : [server.urls];
    const cleanUrls = rawUrls.map((u) => (typeof u === "string" ? u.trim() : "")).filter(Boolean);
    if (cleanUrls.length === 0) continue;

    const key = `${cleanUrls.join(",")}|${server.username || ""}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const entry: RTCIceServer = {
      urls: cleanUrls.length === 1 ? cleanUrls[0] : cleanUrls,
    };
    if (server.username) entry.username = server.username;
    if (server.credential) entry.credential = server.credential;
    result.push(entry);
  }

  return result;
}

export function parseMeteredIceServersResponse(payload: unknown): RTCIceServer[] {
  if (!Array.isArray(payload)) return [];
  const parsed: RTCIceServer[] = [];

  for (const item of payload) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as {
      urls?: unknown;
      username?: unknown;
      credential?: unknown;
    };
    const rawUrls = Array.isArray(candidate.urls)
      ? candidate.urls
      : typeof candidate.urls === "string"
        ? [candidate.urls]
        : [];
    const urls = rawUrls.map((u) => (typeof u === "string" ? u.trim() : "")).filter(Boolean);
    if (urls.length === 0) continue;

    const server: RTCIceServer = {
      urls: urls.length === 1 ? urls[0] : urls,
    };
    if (typeof candidate.username === "string" && candidate.username.trim()) {
      server.username = candidate.username.trim();
    }
    if (typeof candidate.credential === "string" && candidate.credential.trim()) {
      server.credential = candidate.credential.trim();
    }
    parsed.push(server);
  }

  return parsed;
}

export function getWebRtcConfiguration(
  env: Record<string, string | undefined> = process.env
): RTCConfiguration {
  const customServers: RTCIceServer[] = [];

  const turnUrl = (env.WEBRTC_TURN_URL || env.NEXT_PUBLIC_WEBRTC_TURN_URL || "").trim();
  const turnUsername = (env.WEBRTC_TURN_USERNAME || env.NEXT_PUBLIC_WEBRTC_TURN_USERNAME || "").trim();
  const turnCredential = (env.WEBRTC_TURN_CREDENTIAL || env.NEXT_PUBLIC_WEBRTC_TURN_CREDENTIAL || "").trim();

  if (turnUrl) {
    const parsedUrls = turnUrl
      .split(",")
      .map((u) => u.trim())
      .filter(Boolean);
    if (parsedUrls.length > 0) {
      const turnServer: RTCIceServer = {
        urls: parsedUrls.length === 1 ? parsedUrls[0] : parsedUrls,
      };
      if (turnUsername) turnServer.username = turnUsername;
      if (turnCredential) turnServer.credential = turnCredential;
      customServers.push(turnServer);
    }
  }

  return {
    iceServers: mergeIceServers(DEFAULT_STUN_SERVERS, customServers),
    iceCandidatePoolSize: 6,
  };
}
