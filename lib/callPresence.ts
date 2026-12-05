export type CallParticipantRole = "doctor" | "patient";

export const ONLINE_THRESHOLD_MS = 25_000;
export const ACTIVE_RING_WINDOW_MS = 120_000;

export function isUserRecentlyOnline(
  lastSeenAt: Date | string | number | null | undefined,
  nowMs = Date.now(),
  thresholdMs = ONLINE_THRESHOLD_MS
): boolean {
  if (!lastSeenAt) return false;
  const stamp =
    lastSeenAt instanceof Date
      ? lastSeenAt.getTime()
      : typeof lastSeenAt === "number"
      ? lastSeenAt
      : Date.parse(String(lastSeenAt));
  if (!Number.isFinite(stamp)) return false;
  return nowMs - stamp >= -5_000 && nowMs - stamp <= thresholdMs;
}

export function isActiveRingingCall(params: {
  callStatus?: string | null;
  ringStartedAt?: Date | string | number | null;
  nowMs?: number;
  windowMs?: number;
}): boolean {
  if (params.callStatus !== "ringing") return false;
  if (!params.ringStartedAt) return true;
  const nowMs = params.nowMs ?? Date.now();
  const windowMs = params.windowMs ?? ACTIVE_RING_WINDOW_MS;
  const started =
    params.ringStartedAt instanceof Date
      ? params.ringStartedAt.getTime()
      : typeof params.ringStartedAt === "number"
      ? params.ringStartedAt
      : Date.parse(String(params.ringStartedAt));
  if (!Number.isFinite(started)) return false;
  return nowMs - started <= windowMs;
}

export function maskEmailAddress(email: string | null | undefined): string {
  const clean = typeof email === "string" ? email.trim() : "";
  const atIndex = clean.indexOf("@");
  if (atIndex <= 0) return clean;
  const local = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex + 1);
  if (local.length <= 2) return `${local[0]}***@${domain}`;
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export function resolvePublicAppUrl(env: Record<string, string | undefined> = process.env): string {
  const raw =
    env.NEXT_PUBLIC_APP_URL?.trim() ||
    (env.VERCEL_URL?.trim() ? `https://${env.VERCEL_URL.trim()}` : "") ||
    "https://aetherishealth.com";
  return raw.replace(/\/+$/, "");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildCallAlertEmailContent(params: {
  appUrl: string;
  recipientName: string;
  callerName: string;
  appointmentId: string;
  recipientRole: CallParticipantRole;
  callType: "video" | "voice" | "chat";
}): { subject: string; text: string; html: string; joinUrl: string } {
  const cleanAppUrl = params.appUrl.replace(/\/+$/, "");
  const joinUrl = `${cleanAppUrl}/${params.recipientRole}/consultation/${params.appointmentId}?answer=1`;
  const callLabel = params.callType === "voice" ? "voice call" : "video consultation";
  const subject = `Incoming Aetheris Health ${callLabel} from ${params.callerName}`;

  const text = [
    `Hello ${params.recipientName || "there"},`,
    "",
    `${params.callerName} just started a ${callLabel} on Aetheris Health and is waiting for you in the consultation room.`,
    "",
    `Join the call right away: ${joinUrl}`,
    "",
    "— Aetheris Health Telehealth",
  ].join("\n");

  const html = `<!doctype html>
<html>
  <body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f8fafc;color:#0f172a;padding:24px;">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;">
      <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#0f766e;">
        Aetheris Health Live Consultation Alert
      </p>
      <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#0f172a;">
        ${escapeHtml(params.callerName)} is calling you now
      </h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#334155;">
        Hello ${escapeHtml(params.recipientName || "there")}, your ${escapeHtml(callLabel)} room on Aetheris Health is active and waiting for you to join.
      </p>
      <a href="${escapeHtml(joinUrl)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;">
        Answer &amp; Join Consultation
      </a>
      <p style="margin:20px 0 0;font-size:12px;line-height:1.5;color:#64748b;">
        Or copy this link into your browser:<br />
        <span style="word-break:break-all;color:#0f766e;">${escapeHtml(joinUrl)}</span>
      </p>
    </div>
  </body>
</html>`;

  return { subject, text, html, joinUrl };
}
