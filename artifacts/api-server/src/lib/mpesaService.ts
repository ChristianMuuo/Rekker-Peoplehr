import crypto from "node:crypto";
import { maskPhoneNumber } from "./security";

export interface MpesaDisbursementRequest {
  employeeId: string;
  employeeName: string;
  phone: string | null | undefined;
  amountKes: number;
  period: string;
  idempotencyKey?: string;
}

export type MpesaPayoutStatus =
  | "queued"
  | "disbursed"
  | "failed"
  | "reconciliation_required";

export interface MpesaDisbursementResult {
  employeeId: string;
  employeeName: string;
  recipientMasked: string;
  amountKes: number;
  channel: "mpesa_b2c";
  providerMode: "LIVE_DARAJA" | "SANDBOX_SIMULATION";
  transactionReference: string;
  originatorConversationId: string;
  conversationId: string | null;
  status: MpesaPayoutStatus;
  message: string;
}

export function normalizeKenyanMsisdn(phone: string | null | undefined): string {
  if (!phone || typeof phone !== "string") return "";
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.startsWith("254") && digits.length === 12 && (digits[3] === "7" || digits[3] === "1")) {
    return digits;
  }
  if (digits.startsWith("0") && digits.length === 10 && (digits[1] === "7" || digits[1] === "1")) {
    return `254${digits.slice(1, 10)}`;
  }
  if ((digits.startsWith("7") || digits.startsWith("1")) && digits.length === 9) {
    return `254${digits}`;
  }
  return "";
}

export function isMpesaLiveConfigured(): boolean {
  return Boolean(
    process.env.MPESA_CONSUMER_KEY &&
      process.env.MPESA_CONSUMER_SECRET &&
      process.env.MPESA_SHORTCODE &&
      process.env.MPESA_SECURITY_CREDENTIAL &&
      process.env.MPESA_INITIATOR_NAME &&
      process.env.MPESA_TIMEOUT_URL &&
      process.env.MPESA_RESULT_URL,
  );
}

async function getDarajaAccessToken(): Promise<string> {
  const baseUrl =
    process.env.MPESA_ENV === "production"
      ? "https://api.safaricom.co.ke"
      : "https://sandbox.safaricom.co.ke";
  const creds = Buffer.from(
    `${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`,
  ).toString("base64");

  const res = await fetch(
    `${baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
    {
      headers: { Authorization: `Basic ${creds}` },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!res.ok) {
    throw new Error(`Daraja OAuth failed with HTTP ${res.status}`);
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error("Daraja OAuth did not return access_token");
  }
  return data.access_token;
}

export async function initiateMpesaSalaryPayout(
  item: MpesaDisbursementRequest,
): Promise<MpesaDisbursementResult> {
  const originatorConversationId =
    item.idempotencyKey || `REKKER-${crypto.randomUUID()}`;
  const providerMode = isMpesaLiveConfigured()
    ? "LIVE_DARAJA"
    : "SANDBOX_SIMULATION";

  if (!item.phone || !String(item.phone).trim()) {
    return {
      employeeId: item.employeeId,
      employeeName: item.employeeName,
      recipientMasked: "[MISSING_PHONE]",
      amountKes: Math.round(item.amountKes),
      channel: "mpesa_b2c",
      providerMode,
      transactionReference: `ERR-MISSING-PHONE-${Date.now()}`,
      originatorConversationId,
      conversationId: null,
      status: "failed",
      message: "Employee M-Pesa phone number is missing; payout blocked (no default phone substitution permitted).",
    };
  }

  const msisdn = normalizeKenyanMsisdn(item.phone);
  if (!msisdn || msisdn.length !== 12) {
    return {
      employeeId: item.employeeId,
      employeeName: item.employeeName,
      recipientMasked: maskPhoneNumber(item.phone) || "[INVALID_PHONE]",
      amountKes: Math.round(item.amountKes),
      channel: "mpesa_b2c",
      providerMode,
      transactionReference: `REJ-INVALID-MSISDN-${Date.now()}`,
      originatorConversationId,
      conversationId: null,
      status: "failed",
      message: "Invalid Kenyan MSISDN phone number (expected +2547XXXXXXXX or +2541XXXXXXXX) for M-Pesa B2C payout.",
    };
  }

  if (!Number.isFinite(item.amountKes) || item.amountKes <= 0) {
    return {
      employeeId: item.employeeId,
      employeeName: item.employeeName,
      recipientMasked: maskPhoneNumber(msisdn) || "2547****000",
      amountKes: 0,
      channel: "mpesa_b2c",
      providerMode,
      transactionReference: `REJ-INVALID-AMT-${Date.now()}`,
      originatorConversationId,
      conversationId: null,
      status: "failed",
      message: "Payout amount must be a positive integer in KES.",
    };
  }

  const masked = maskPhoneNumber(msisdn) || "2547****000";

  if (!isMpesaLiveConfigured()) {
    return {
      employeeId: item.employeeId,
      employeeName: item.employeeName,
      recipientMasked: masked,
      amountKes: Math.round(item.amountKes),
      channel: "mpesa_b2c",
      providerMode: "SANDBOX_SIMULATION",
      transactionReference: `SIM-MPESA-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
      originatorConversationId,
      conversationId: `SIM-CONV-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
      status: "disbursed",
      message:
        "Simulated M-Pesa B2C disbursement recorded (MPESA_* Daraja secrets not configured; no real funds moved).",
    };
  }

  try {
    const token = await getDarajaAccessToken();
    const baseUrl =
      process.env.MPESA_ENV === "production"
        ? "https://api.safaricom.co.ke"
        : "https://sandbox.safaricom.co.ke";

    const response = await fetch(`${baseUrl}/mpesa/b2c/v3/paymentrequest`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        OriginatorConversationID: originatorConversationId,
        InitiatorName: process.env.MPESA_INITIATOR_NAME,
        SecurityCredential: process.env.MPESA_SECURITY_CREDENTIAL,
        CommandID: "SalaryPayment",
        Amount: Math.round(item.amountKes),
        PartyA: process.env.MPESA_SHORTCODE,
        PartyB: msisdn,
        Remarks: `Rekker PeopleOS Salary - ${item.period}`,
        QueueTimeOutURL: process.env.MPESA_TIMEOUT_URL,
        ResultURL: process.env.MPESA_RESULT_URL,
        Occasion: item.period,
      }),
    });

    const data = (await response.json()) as {
      ConversationID?: string;
      OriginatorConversationID?: string;
      ResponseDescription?: string;
    };

    if (!response.ok) {
      return {
        employeeId: item.employeeId,
        employeeName: item.employeeName,
        recipientMasked: masked,
        amountKes: Math.round(item.amountKes),
        channel: "mpesa_b2c",
        providerMode: "LIVE_DARAJA",
        transactionReference: `ERR-${Date.now()}`,
        originatorConversationId,
        conversationId: data.ConversationID ?? null,
        status: "failed",
        message: data.ResponseDescription || `Daraja HTTP ${response.status}`,
      };
    }

    return {
      employeeId: item.employeeId,
      employeeName: item.employeeName,
      recipientMasked: masked,
      amountKes: Math.round(item.amountKes),
      channel: "mpesa_b2c",
      providerMode: "LIVE_DARAJA",
      transactionReference:
        data.ConversationID || data.OriginatorConversationID || `DAR-${Date.now()}`,
      originatorConversationId: data.OriginatorConversationID || originatorConversationId,
      conversationId: data.ConversationID ?? null,
      status: "queued",
      message:
        data.ResponseDescription ||
        "Submitted to Safaricom Daraja B2C payment queue (awaiting async ResultURL callback).",
    };
  } catch (err) {
    return {
      employeeId: item.employeeId,
      employeeName: item.employeeName,
      recipientMasked: masked,
      amountKes: Math.round(item.amountKes),
      channel: "mpesa_b2c",
      providerMode: "LIVE_DARAJA",
      transactionReference: `ERR-${Date.now()}`,
      originatorConversationId,
      conversationId: null,
      status: "failed",
      message: err instanceof Error ? err.message : "Daraja network failure",
    };
  }
}

export function derivePayrollRunStatusFromDisbursements(
  statuses: readonly string[],
): "disbursed" | "processing_disbursement" | "partially_disbursed" | "disbursement_failed" | "reconciliation_required" {
  if (statuses.length === 0) return "disbursement_failed";
  const disbursedCount = statuses.filter((s) => s === "disbursed").length;
  const queuedCount = statuses.filter((s) => s === "queued" || s === "submitted" || s === "processing").length;
  const failedCount = statuses.filter((s) => s === "failed").length;
  const reconCount = statuses.filter((s) => s === "reconciliation_required").length;

  if (reconCount > 0) return "reconciliation_required";
  if (disbursedCount === statuses.length) return "disbursed";
  if (failedCount === statuses.length) return "disbursement_failed";
  if (failedCount > 0) return "partially_disbursed";
  if (queuedCount > 0) return "processing_disbursement";
  return "partially_disbursed";
}
