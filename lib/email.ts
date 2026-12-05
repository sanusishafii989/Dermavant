import {
  type CallParticipantRole,
  buildCallAlertEmailContent,
  maskEmailAddress,
  resolvePublicAppUrl,
} from "@/lib/callPresence";

export interface EmailSendResult {
  attempted: boolean;
  sent: boolean;
  provider: "resend" | "brevo" | "none";
  recipientMasked: string;
  reason?: string;
}

export async function sendTransactionalEmail(params: {
  to: string;
  toName?: string;
  subject: string;
  text: string;
  html: string;
}): Promise<EmailSendResult> {
  const recipient = params.to.trim();
  const recipientMasked = maskEmailAddress(recipient);
  if (!recipient || !recipient.includes("@")) {
    return {
      attempted: false,
      sent: false,
      provider: "none",
      recipientMasked,
      reason: "Recipient does not have a valid email address.",
    };
  }

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const from = process.env.RESEND_FROM_EMAIL?.trim() || process.env.EMAIL_FROM?.trim() || "Aetheris Health <onboarding@resend.dev>";
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [recipient],
          subject: params.subject,
          text: params.text,
          html: params.html,
        }),
      });
      if (response.ok) {
        return { attempted: true, sent: true, provider: "resend", recipientMasked };
      }
      const errText = await response.text().catch(() => "");
      console.error("[EMAIL resend] Failed:", response.status, errText);
      return {
        attempted: true,
        sent: false,
        provider: "resend",
        recipientMasked,
        reason: `Email provider returned HTTP ${response.status}.`,
      };
    } catch (error) {
      console.error("[EMAIL resend] Network error:", error);
      return {
        attempted: true,
        sent: false,
        provider: "resend",
        recipientMasked,
        reason: "Network error contacting email service.",
      };
    }
  }

  const brevoKey = process.env.BREVO_API_KEY?.trim();
  if (brevoKey) {
    const senderEmail = process.env.EMAIL_FROM?.trim() || process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || "sanusishafii989@gmail.com";
    const senderName = process.env.NEXT_PUBLIC_COMPANY_NAME?.trim() || "Aetheris Health";
    try {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email: recipient, name: params.toName || recipient }],
          subject: params.subject,
          textContent: params.text,
          htmlContent: params.html,
        }),
      });
      if (response.ok) {
        return { attempted: true, sent: true, provider: "brevo", recipientMasked };
      }
      const errText = await response.text().catch(() => "");
      console.error("[EMAIL brevo] Failed:", response.status, errText);
      return {
        attempted: true,
        sent: false,
        provider: "brevo",
        recipientMasked,
        reason: `Email provider returned HTTP ${response.status}.`,
      };
    } catch (error) {
      console.error("[EMAIL brevo] Network error:", error);
      return {
        attempted: true,
        sent: false,
        provider: "brevo",
        recipientMasked,
        reason: "Network error contacting email service.",
      };
    }
  }

  return {
    attempted: false,
    sent: false,
    provider: "none",
    recipientMasked,
    reason: "Configure RESEND_API_KEY or BREVO_API_KEY in Vercel environment variables to email offline participants.",
  };
}

export async function sendOfflineCallAlertEmail(params: {
  recipientEmail: string;
  recipientName: string;
  callerName: string;
  appointmentId: string;
  recipientRole: CallParticipantRole;
  callType: "video" | "voice" | "chat";
}): Promise<EmailSendResult> {
  const emailContent = buildCallAlertEmailContent({
    appUrl: resolvePublicAppUrl(),
    recipientName: params.recipientName,
    callerName: params.callerName,
    appointmentId: params.appointmentId,
    recipientRole: params.recipientRole,
    callType: params.callType,
  });

  return sendTransactionalEmail({
    to: params.recipientEmail,
    toName: params.recipientName,
    subject: emailContent.subject,
    text: emailContent.text,
    html: emailContent.html,
  });
}
