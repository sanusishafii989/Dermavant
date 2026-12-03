import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import {
  DEFAULT_STUN_SERVERS,
  getWebRtcConfiguration,
  hasTurnServer,
  mergeIceServers,
  parseMeteredIceServersResponse,
} from "@/lib/webrtc";

export const dynamic = "force-dynamic";

export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const baseConfig = getWebRtcConfiguration(process.env);
  let iceServers: RTCIceServer[] = baseConfig.iceServers || [...DEFAULT_STUN_SERVERS];

  const meteredKey = (process.env.METERED_API_KEY || "").trim();
  const meteredDomainRaw = (
    process.env.METERED_TURN_DOMAIN ||
    process.env.METERED_APP_NAME ||
    ""
  ).trim();

  if (meteredKey && meteredDomainRaw) {
    const domain = meteredDomainRaw.includes(".")
      ? meteredDomainRaw.replace(/^https?:\/\//i, "").replace(/\/+$/, "")
      : `${meteredDomainRaw}.metered.live`;

    try {
      const response = await fetch(
        `https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`,
        { signal: AbortSignal.timeout(3500), cache: "no-store" }
      );
      if (response.ok) {
        const data = await response.json();
        const dynamicServers = parseMeteredIceServersResponse(data);
        if (dynamicServers.length > 0) {
          iceServers = mergeIceServers(dynamicServers, iceServers);
        }
      }
    } catch (error) {
      console.warn("[ice-config] Metered TURN lookup failed; falling back to STUN/env:", error);
    }
  }

  const cfTokenId = (process.env.CLOUDFLARE_TURN_TOKEN_ID || "").trim();
  const cfApiToken = (process.env.CLOUDFLARE_TURN_API_TOKEN || "").trim();
  if (!hasTurnServer(iceServers) && cfTokenId && cfApiToken) {
    try {
      const response = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfTokenId)}/credentials/generate-ice-servers`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${cfApiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ttl: 86400 }),
          signal: AbortSignal.timeout(3500),
        }
      );
      if (response.ok) {
        const data = await response.json();
        const cfServers = parseMeteredIceServersResponse(data?.iceServers);
        if (cfServers.length > 0) {
          iceServers = mergeIceServers(cfServers, iceServers);
        }
      }
    } catch (error) {
      console.warn("[ice-config] Cloudflare TURN lookup failed; falling back to STUN:", error);
    }
  }

  return NextResponse.json(
    {
      ok: true,
      iceServers,
      iceCandidatePoolSize: 6,
      hasTurnRelay: hasTurnServer(iceServers),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
