import { logger } from "./logger";

export interface EmailProviderStatus {
  configured: boolean;
  provider: "resend" | "webhook" | "unconfigured";
  mode: "live" | "dev_log_only" | "disabled";
  fromAddress: string | null;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  category: "password_reset" | "user_invitation" | "leave_notification" | "payroll_notification" | "security_alert";
  correlationId?: string;
}

export interface SendEmailResult {
  delivered: boolean;
  provider: EmailProviderStatus["provider"];
  mode: EmailProviderStatus["mode"];
  messageId?: string;
  error?: string;
}

export function getEmailProviderStatus(env: NodeJS.ProcessEnv = process.env): EmailProviderStatus {
  const resendKey = env.RESEND_API_KEY?.trim();
  const webhookUrl = env.EMAIL_WEBHOOK_URL?.trim();
  const fromAddress = env.EMAIL_FROM?.trim() || "no-reply@rekker.co.ke";

  if (resendKey) {
    return {
      configured: true,
      provider: "resend",
      mode: "live",
      fromAddress,
    };
  }
  if (webhookUrl) {
    return {
      configured: true,
      provider: "webhook",
      mode: "live",
      fromAddress,
    };
  }
  return {
    configured: false,
    provider: "unconfigured",
    mode: env.NODE_ENV === "production" ? "disabled" : "dev_log_only",
    fromAddress: null,
  };
}

/**
 * Transactional email delivery adapter.
 * Explicitly distinguishes configured live delivery (Resend or authenticated webhook/SMTP relay)
 * from unconfigured states without logging sensitive links or tokens in production logs.
 */
export async function sendTransactionalEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const status = getEmailProviderStatus();

  if (!status.configured) {
    logger.warn(
      {
        event: "EMAIL_PROVIDER_UNCONFIGURED",
        category: input.category,
        mode: status.mode,
        correlationId: input.correlationId,
      },
      "Email provider is not configured; transactional email was not externally transmitted.",
    );
    return {
      delivered: false,
      provider: status.provider,
      mode: status.mode,
      error: "No email delivery provider is configured (RESEND_API_KEY or EMAIL_WEBHOOK_URL).",
    };
  }

  if (status.provider === "resend") {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          from: status.fromAddress,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          html: input.html,
        }),
      });
      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        logger.error(
          { event: "EMAIL_DELIVERY_FAILED", provider: "resend", status: response.status },
          "Resend email delivery failed",
        );
        return {
          delivered: false,
          provider: "resend",
          mode: "live",
          error: `Resend API returned HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 120)}` : ""}`,
        };
      }
      const data = (await response.json()) as { id?: string };
      return {
        delivered: true,
        provider: "resend",
        mode: "live",
        messageId: data.id,
      };
    } catch (err) {
      return {
        delivered: false,
        provider: "resend",
        mode: "live",
        error: err instanceof Error ? err.message : "Email network failure",
      };
    }
  }

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    const secret = process.env.EMAIL_WEBHOOK_SECRET?.trim();
    if (secret) {
      headers["Authorization"] = `Bearer ${secret}`;
    }
    const response = await fetch(process.env.EMAIL_WEBHOOK_URL!.trim(), {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        from: status.fromAddress,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
        category: input.category,
      }),
    });
    if (!response.ok) {
      return {
        delivered: false,
        provider: "webhook",
        mode: "live",
        error: `Email relay returned HTTP ${response.status}`,
      };
    }
    return {
      delivered: true,
      provider: "webhook",
      mode: "live",
      messageId: `relay-${Date.now()}`,
    };
  } catch (err) {
    return {
      delivered: false,
      provider: "webhook",
      mode: "live",
      error: err instanceof Error ? err.message : "Email webhook error",
    };
  }
}
