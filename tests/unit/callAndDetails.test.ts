import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCallAlertEmailContent,
  isActiveRingingCall,
  isUserRecentlyOnline,
  maskEmailAddress,
  resolvePublicAppUrl,
} from "../../lib/callPresence";
import {
  getWebRtcConfiguration,
  hasTurnServer,
  mergeIceServers,
  parseMeteredIceServersResponse,
} from "../../lib/webrtc";

test("isUserRecentlyOnline detects active portal heartbeats within 25s", () => {
  const now = 1_700_000_000_000;
  assert.equal(isUserRecentlyOnline(new Date(now - 5_000), now), true);
  assert.equal(isUserRecentlyOnline(new Date(now - 24_900), now), true);
  assert.equal(isUserRecentlyOnline(new Date(now - 35_000), now), false);
  assert.equal(isUserRecentlyOnline(null, now), false);
});

test("isActiveRingingCall matches only fresh ringing calls", () => {
  const now = 1_700_000_000_000;
  assert.equal(isActiveRingingCall({ callStatus: "ringing", ringStartedAt: new Date(now - 10_000), nowMs: now }), true);
  assert.equal(isActiveRingingCall({ callStatus: "ringing", ringStartedAt: new Date(now - 180_000), nowMs: now }), false);
  assert.equal(isActiveRingingCall({ callStatus: "ended", ringStartedAt: new Date(now - 5_000), nowMs: now }), false);
  assert.equal(isActiveRingingCall({ callStatus: "connected", ringStartedAt: new Date(now - 5_000), nowMs: now }), false);
});

test("maskEmailAddress hides inner characters safely", () => {
  assert.equal(maskEmailAddress("sanusishafii989@gmail.com"), "s***9@gmail.com");
  assert.equal(maskEmailAddress("ab@example.com"), "a***@example.com");
});

test("buildCallAlertEmailContent creates safe HTML & direct answer link", () => {
  const content = buildCallAlertEmailContent({
    appUrl: "https://dermavant.vercel.app/",
    recipientName: "Bilal Faruq",
    callerName: "Dr. Abdullahi",
    appointmentId: "6b11daa71849655284422711",
    recipientRole: "patient",
    callType: "video",
  });
  assert.equal(content.joinUrl, "https://dermavant.vercel.app/patient/consultation/6b11daa71849655284422711?answer=1");
  assert.match(content.subject, /Dr. Abdullahi/);
  assert.match(content.html, /Answer &amp; Join Consultation/);
});

test("resolvePublicAppUrl prefers NEXT_PUBLIC_APP_URL cleanly", () => {
  assert.equal(
    resolvePublicAppUrl({ NEXT_PUBLIC_APP_URL: "https://dermavant.vercel.app/" }),
    "https://dermavant.vercel.app"
  );
  assert.equal(
    resolvePublicAppUrl({ VERCEL_URL: "dermavant-preview.vercel.app" }),
    "https://dermavant-preview.vercel.app"
  );
});

test("parseMeteredIceServersResponse validates TURN entries and preserves credentials", () => {
  const servers = parseMeteredIceServersResponse([
    { urls: "stun:stun.relay.metered.ca:80" },
    { urls: ["turn:global.relay.metered.ca:443?transport=tcp"], username: "u1", credential: "p1" },
    { urls: "" },
    null,
  ]);
  assert.equal(servers.length, 2);
  assert.equal(hasTurnServer(servers), true);
  assert.equal(servers[1].username, "u1");
});

test("mergeIceServers deduplicates identical endpoints and reads server WEBRTC_TURN vars", () => {
  const cfg = getWebRtcConfiguration({
    WEBRTC_TURN_URL: "turns:global.relay.metered.ca:443?transport=tcp",
    WEBRTC_TURN_USERNAME: "alice",
    WEBRTC_TURN_CREDENTIAL: "secret",
  });
  assert.equal(hasTurnServer(cfg.iceServers || []), true);
  const merged = mergeIceServers(cfg.iceServers || [], [
    { urls: "turns:global.relay.metered.ca:443?transport=tcp", username: "alice", credential: "secret" },
    { urls: "stun:stun.l.google.com:19302" },
  ]);
  assert.equal(merged.length, (cfg.iceServers || []).length);
});
