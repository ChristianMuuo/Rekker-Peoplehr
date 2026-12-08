import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { db, usersTable } from "@workspace/db";
import { recordAuditEvent } from "../lib/auditService";
import {
  buildTotpOtpAuthUri,
  consumeRecoveryCodeHash,
  createAuthSession,
  DEMO_USERS_CACHE,
  ensureDemoAuthUsersSeeded,
  generateRecoveryCodes,
  generateTotpBase32Secret,
  hashPassword,
  hashRecoveryCodes,
  hashToken,
  issueUserAccountInvitation,
  listUserSessions,
  markSessionMfaVerified,
  needsPasswordRehash,
  resolveSessionFromToken,
  revokeAllUserSessions,
  revokeAuthSession,
  revokeUserSessionById,
  validatePasswordStrength,
  verifyPassword,
  verifyTotpCode,
} from "../lib/authService";
import { ALL_VALID_ROLES, PEOPLEOS_ROLES } from "../lib/authorization";
import { getEmailProviderStatus, sendTransactionalEmail } from "../lib/emailService";
import { createRateLimiter, decryptSensitiveField, encryptSensitiveField } from "../lib/security";
import { ensureMembership, requireRoles } from "../middlewares/peopleosAccess";

const router: IRouter = Router();

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

export const SESSION_COOKIE_NAME = "peopleos_sid";
export const CSRF_COOKIE_NAME = "peopleos_csrf";

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (typeof header !== "string") return undefined;
  const prefix = `${name}=`;
  const match = header
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  return match ? decodeURIComponent(match.slice(prefix.length)) : undefined;
}

function setSessionCookies(
  res: Response,
  session: { rawToken: string; csrfSecret: string; expiresAt: Date },
): void {
  const isProd = process.env.NODE_ENV === "production";
  res.cookie(SESSION_COOKIE_NAME, session.rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    expires: session.expiresAt,
    path: "/",
  });
  res.cookie(CSRF_COOKIE_NAME, session.csrfSecret, {
    httpOnly: false,
    sameSite: "lax",
    secure: isProd,
    expires: session.expiresAt,
    path: "/",
  });
}

const loginLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 15,
  keyPrefix: "auth_login",
});

const forgotPasswordLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  maxRequests: 10,
  keyPrefix: "auth_forgot_pw",
});

const mfaLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 10,
  keyPrefix: "auth_mfa",
});

router.post("/auth/login", loginLimiter, async (req: Request, res: Response): Promise<void> => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const orgId =
    typeof req.body?.organizationId === "string" && req.body.organizationId.trim()
      ? req.body.organizationId.trim()
      : process.env.PEOPLEOS_ORGANIZATION_ID || "rekker-demo";

  if (!email || !password) {
    res.status(400).json({ error: "Email and password are required." });
    return;
  }

  const now = new Date();

  if (!process.env.DATABASE_URL) {
    const users = await ensureDemoAuthUsersSeeded();
    const user = users.find((u) => u.organizationId === orgId && u.email.toLowerCase() === email);
    if (!user || !user.isActive) {
      res.status(401).json({ error: "Invalid email or password.", code: "INVALID_CREDENTIALS" });
      return;
    }
    if (user.lockedUntil && user.lockedUntil > now) {
      res.status(423).json({
        error: "Account temporarily locked after repeated failed login attempts. Try again in 15 minutes.",
        code: "ACCOUNT_LOCKED",
      });
      return;
    }
    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
        user.lockedUntil = new Date(Date.now() + LOCKOUT_MS);
      }
      res.status(401).json({ error: "Invalid email or password.", code: "INVALID_CREDENTIALS" });
      return;
    }

    if (needsPasswordRehash(user.passwordHash)) {
      user.passwordHash = await hashPassword(password);
    }
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    user.lastLoginAt = now;

    const session = await createAuthSession({
      userId: user.id,
      organizationId: user.organizationId,
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"] ?? null,
      mfaVerified: !user.totpEnabled,
    });
    setSessionCookies(res, session);

    await recordAuditEvent({
      organizationId: user.organizationId,
      actorUserId: user.id,
      actor: user.role,
      action: user.totpEnabled ? "auth_login_mfa_pending" : "auth_login_succeeded",
      targetType: "user",
      targetId: user.id,
      summary: `User ${user.email} signed in${user.totpEnabled ? " (awaiting MFA challenge)" : ""}.`,
      correlationId: req.correlationId,
      isDemo: true,
    });

    res.json({
      authenticated: true,
      mfaRequired: user.totpEnabled,
      mfaVerified: !user.totpEnabled,
      csrfToken: session.csrfSecret,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        organizationId: user.organizationId,
        employeeId: user.employeeId,
        totpEnabled: user.totpEnabled,
      },
    });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.organizationId, orgId), eq(usersTable.email, email)))
    .limit(1);

  if (!user || !user.isActive || user.deletedAt) {
    res.status(401).json({ error: "Invalid email or password.", code: "INVALID_CREDENTIALS" });
    return;
  }
  if (user.lockedUntil && user.lockedUntil > now) {
    res.status(423).json({
      error: "Account temporarily locked after repeated failed login attempts.",
      code: "ACCOUNT_LOCKED",
    });
    return;
  }
  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    const nextAttempts = user.failedLoginAttempts + 1;
    await db
      .update(usersTable)
      .set({
        failedLoginAttempts: nextAttempts,
        lockedUntil: nextAttempts >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCKOUT_MS) : null,
      })
      .where(eq(usersTable.id, user.id));
    res.status(401).json({ error: "Invalid email or password.", code: "INVALID_CREDENTIALS" });
    return;
  }

  const nextPasswordHash = needsPasswordRehash(user.passwordHash)
    ? await hashPassword(password)
    : user.passwordHash;

  await db
    .update(usersTable)
    .set({
      passwordHash: nextPasswordHash,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: now,
    })
    .where(eq(usersTable.id, user.id));

  const session = await createAuthSession({
    userId: user.id,
    organizationId: user.organizationId,
    ipAddress: req.ip,
    userAgent: req.headers["user-agent"] ?? null,
    mfaVerified: !user.totpEnabled,
  });

  setSessionCookies(res, session);

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    actor: user.role,
    action: user.totpEnabled ? "auth_login_mfa_pending" : "auth_login_succeeded",
    targetType: "user",
    targetId: user.id,
    summary: `User ${user.email} signed in${user.totpEnabled ? " (awaiting MFA challenge)" : ""}.`,
    correlationId: req.correlationId,
    isDemo: user.isDemo,
  });

  res.json({
    authenticated: true,
    mfaRequired: user.totpEnabled,
    mfaVerified: !user.totpEnabled,
    csrfToken: session.csrfSecret,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      organizationId: user.organizationId,
      employeeId: user.employeeId,
      totpEnabled: user.totpEnabled,
    },
  });
});

router.post("/auth/logout", async (req: Request, res: Response): Promise<void> => {
  const token = readCookie(req, SESSION_COOKIE_NAME);
  await revokeAuthSession(token);
  res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
  res.clearCookie(CSRF_COOKIE_NAME, { path: "/" });
  res.json({ authenticated: false });
});

router.get("/auth/me", async (req: Request, res: Response): Promise<void> => {
  const token = readCookie(req, SESSION_COOKIE_NAME);
  const session = await resolveSessionFromToken(token);
  if (!session) {
    res.status(401).json({ error: "Not authenticated.", code: "UNAUTHENTICATED" });
    return;
  }
  res.json({
    authenticated: true,
    mfaRequired: session.totpEnabled && !session.mfaVerified,
    mfaVerified: session.mfaVerified,
    csrfToken: session.csrfSecret,
    user: {
      id: session.userId,
      email: session.email,
      fullName: session.fullName,
      role: session.role,
      organizationId: session.organizationId,
      employeeId: session.employeeId,
      totpEnabled: session.totpEnabled,
      mfaVerified: session.mfaVerified,
    },
  });
});

router.get("/auth/sessions", async (req: Request, res: Response): Promise<void> => {
  const token = readCookie(req, SESSION_COOKIE_NAME);
  const session = await resolveSessionFromToken(token);
  if (!session) {
    res.status(401).json({ error: "First-party session authentication required." });
    return;
  }
  const sessions = await listUserSessions(session.userId);
  res.json({
    currentSessionId: session.sessionId,
    sessions,
  });
});

router.post("/auth/sessions/:sessionId/revoke", async (req: Request, res: Response): Promise<void> => {
  const token = readCookie(req, SESSION_COOKIE_NAME);
  const session = await resolveSessionFromToken(token);
  if (!session) {
    res.status(401).json({ error: "First-party session authentication required." });
    return;
  }
  const revoked = await revokeUserSessionById(session.userId, String(req.params.sessionId ?? ""));
  if (!revoked) {
    res.status(404).json({ error: "Session not found." });
    return;
  }
  res.json({ revoked: true });
});

router.post("/auth/change-password", async (req: Request, res: Response): Promise<void> => {
  const token = readCookie(req, SESSION_COOKIE_NAME);
  const session = await resolveSessionFromToken(token);
  if (!session) {
    res.status(401).json({ error: "First-party session authentication required." });
    return;
  }

  const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  const strength = validatePasswordStrength(newPassword);
  if (!strength.valid) {
    res.status(400).json({ error: strength.reason });
    return;
  }

  if (!process.env.DATABASE_URL) {
    const users = await ensureDemoAuthUsersSeeded();
    const user = users.find((u) => u.id === session.userId);
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      res.status(401).json({ error: "Current password is incorrect." });
      return;
    }
    user.passwordHash = await hashPassword(newPassword);
    user.passwordChangedAt = new Date();
    const revokedOthers = await revokeAllUserSessions(user.id, session.sessionId);
    await recordAuditEvent({
      organizationId: user.organizationId,
      actorUserId: user.id,
      actor: user.role,
      action: "AUTH_PASSWORD_CHANGED",
      targetType: "user",
      targetId: user.id,
      summary: `User changed password (${revokedOthers} other active sessions revoked).`,
      correlationId: req.correlationId,
      isDemo: true,
    });
    res.json({ changed: true, revokedOtherSessions: revokedOthers });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, session.userId))
    .limit(1);
  if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
    res.status(401).json({ error: "Current password is incorrect." });
    return;
  }
  const nextHash = await hashPassword(newPassword);
  await db
    .update(usersTable)
    .set({ passwordHash: nextHash, passwordChangedAt: new Date() })
    .where(eq(usersTable.id, user.id));
  const revokedOthers = await revokeAllUserSessions(user.id, session.sessionId);
  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    actor: user.role,
    action: "AUTH_PASSWORD_CHANGED",
    targetType: "user",
    targetId: user.id,
    summary: `User changed password (${revokedOthers} other active sessions revoked).`,
    correlationId: req.correlationId,
  });
  res.json({ changed: true, revokedOtherSessions: revokedOthers });
});

router.post("/auth/forgot-password", forgotPasswordLimiter, async (req: Request, res: Response): Promise<void> => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const orgId =
    typeof req.body?.organizationId === "string" && req.body.organizationId.trim()
      ? req.body.organizationId.trim()
      : process.env.PEOPLEOS_ORGANIZATION_ID || "rekker-demo";
  if (!email) {
    res.status(400).json({ error: "Email is required." });
    return;
  }

  const emailProvider = getEmailProviderStatus();
  const resetToken = crypto.randomBytes(24).toString("hex");
  const resetTokenHash = hashToken(resetToken);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  const appOrigin = (process.env.PEOPLEOS_ALLOWED_ORIGINS?.split(",")[0] || "http://localhost:5173").trim();
  const resetUrl = `${appOrigin}/reset-password?token=${encodeURIComponent(resetToken)}`;

  let accountMatched = false;

  if (!process.env.DATABASE_URL) {
    const users = await ensureDemoAuthUsersSeeded();
    const user = users.find((u) => u.organizationId === orgId && u.email.toLowerCase() === email && u.isActive);
    if (user) {
      accountMatched = true;
      user.passwordResetTokenHash = resetTokenHash;
      user.passwordResetExpiresAt = expiresAt;
    }
  } else {
    const [existing] = await db
      .select({ id: usersTable.id, isActive: usersTable.isActive })
      .from(usersTable)
      .where(and(eq(usersTable.organizationId, orgId), eq(usersTable.email, email)))
      .limit(1);
    if (existing && existing.isActive) {
      accountMatched = true;
      await db
        .update(usersTable)
        .set({ passwordResetTokenHash: resetTokenHash, passwordResetExpiresAt: expiresAt })
        .where(eq(usersTable.id, existing.id));
    }
  }

  let deliveryMode = emailProvider.mode;
  if (accountMatched) {
    const delivery = await sendTransactionalEmail({
      to: email,
      subject: "Rekker PeopleOS — Password Reset Request",
      text: `You requested a password reset for Rekker PeopleOS. Use this secure link within 30 minutes: ${resetUrl}`,
      category: "password_reset",
      correlationId: req.correlationId,
    });
    deliveryMode = delivery.mode;
    await recordAuditEvent({
      organizationId: orgId,
      actor: "system_auth",
      action: "AUTH_PASSWORD_RESET_REQUESTED",
      targetType: "user",
      targetId: email,
      summary: `Password reset requested for ${email} (email delivery: ${delivery.delivered ? delivery.provider : delivery.mode}).`,
      correlationId: req.correlationId,
    });
  }

  res.json({
    accepted: true,
    emailDeliveryConfigured: emailProvider.configured,
    deliveryMode,
    message: emailProvider.configured
      ? "If an active account exists for that email, password reset instructions have been sent."
      : "Reset token recorded, but no external email provider (RESEND_API_KEY / EMAIL_WEBHOOK_URL) is configured to transmit reset links.",
  });
});

router.post("/auth/reset-password", async (req: Request, res: Response): Promise<void> => {
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  if (!token) {
    res.status(400).json({ error: "Reset token is required." });
    return;
  }
  const strength = validatePasswordStrength(newPassword);
  if (!strength.valid) {
    res.status(400).json({ error: strength.reason });
    return;
  }
  const tokenHash = hashToken(token);
  const now = new Date();
  const nextHash = await hashPassword(newPassword);

  if (!process.env.DATABASE_URL) {
    const users = await ensureDemoAuthUsersSeeded();
    const user = users.find(
      (u) =>
        u.passwordResetTokenHash === tokenHash &&
        u.passwordResetExpiresAt &&
        u.passwordResetExpiresAt > now,
    );
    if (!user) {
      res.status(400).json({ error: "Invalid or expired reset token." });
      return;
    }
    user.passwordHash = nextHash;
    user.passwordResetTokenHash = null;
    user.passwordResetExpiresAt = null;
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    user.passwordChangedAt = now;
    const revokedSessions = await revokeAllUserSessions(user.id);
    await recordAuditEvent({
      organizationId: user.organizationId,
      actorUserId: user.id,
      actor: user.role,
      action: "AUTH_PASSWORD_RESET_COMPLETED",
      targetType: "user",
      targetId: user.id,
      summary: `Password reset completed; ${revokedSessions} active sessions revoked.`,
      correlationId: req.correlationId,
      isDemo: true,
    });
    res.json({ reset: true, revokedSessions });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.passwordResetTokenHash, tokenHash))
    .limit(1);
  if (!user || !user.passwordResetExpiresAt || user.passwordResetExpiresAt <= now) {
    res.status(400).json({ error: "Invalid or expired reset token." });
    return;
  }
  await db
    .update(usersTable)
    .set({
      passwordHash: nextHash,
      passwordResetTokenHash: null,
      passwordResetExpiresAt: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordChangedAt: now,
    })
    .where(eq(usersTable.id, user.id));
  const revokedSessions = await revokeAllUserSessions(user.id);
  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    actor: user.role,
    action: "AUTH_PASSWORD_RESET_COMPLETED",
    targetType: "user",
    targetId: user.id,
    summary: `Password reset completed; ${revokedSessions} active sessions revoked.`,
    correlationId: req.correlationId,
  });
  res.json({ reset: true, revokedSessions });
});

router.get("/auth/mfa/status", async (req: Request, res: Response): Promise<void> => {
  const token = readCookie(req, SESSION_COOKIE_NAME);
  const session = await resolveSessionFromToken(token);
  if (!session) {
    res.status(401).json({ error: "First-party session required for MFA status." });
    return;
  }
  res.json({
    totpEnabled: session.totpEnabled,
    sessionMfaVerified: session.mfaVerified,
  });
});

router.post("/auth/mfa/enroll", mfaLimiter, async (req: Request, res: Response): Promise<void> => {
  const token = readCookie(req, SESSION_COOKIE_NAME);
  const session = await resolveSessionFromToken(token);
  if (!session) {
    res.status(401).json({ error: "Sign in with a first-party account to enroll MFA." });
    return;
  }
  const secretBase32 = generateTotpBase32Secret();
  const encryptedPending = encryptSensitiveField(secretBase32);
  const otpauthUri = buildTotpOtpAuthUri({
    email: session.email,
    secretBase32,
  });

  if (!process.env.DATABASE_URL) {
    const users = await ensureDemoAuthUsersSeeded();
    const user = users.find((u) => u.id === session.userId);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    user.pendingTotpSecretEncrypted = encryptedPending;
  } else {
    await db
      .update(usersTable)
      .set({ pendingTotpSecretEncrypted: encryptedPending })
      .where(eq(usersTable.id, session.userId));
  }

  await recordAuditEvent({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    actor: session.role,
    action: "AUTH_MFA_ENROLL_INITIATED",
    targetType: "user",
    targetId: session.userId,
    summary: `Initiated TOTP MFA authenticator enrolment for ${session.email}.`,
    correlationId: req.correlationId,
  });

  res.json({
    secretBase32,
    otpauthUri,
    enrolled: false,
  });
});

router.post("/auth/mfa/verify-enroll", mfaLimiter, async (req: Request, res: Response): Promise<void> => {
  const token = readCookie(req, SESSION_COOKIE_NAME);
  const session = await resolveSessionFromToken(token);
  if (!session) {
    res.status(401).json({ error: "Sign in with a first-party account to complete MFA enrolment." });
    return;
  }
  const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
  if (!code) {
    res.status(400).json({ error: "6-digit authenticator verification code is required." });
    return;
  }

  let pendingEnc: string | null;
  if (!process.env.DATABASE_URL) {
    const users = await ensureDemoAuthUsersSeeded();
    const user = users.find((u) => u.id === session.userId);
    pendingEnc = user?.pendingTotpSecretEncrypted ?? null;
  } else {
    const [row] = await db
      .select({ pending: usersTable.pendingTotpSecretEncrypted })
      .from(usersTable)
      .where(eq(usersTable.id, session.userId))
      .limit(1);
    pendingEnc = row?.pending ?? null;
  }

  const secretPlain = decryptSensitiveField(pendingEnc);
  if (!secretPlain || secretPlain === "[ENCRYPTED_UNAVAILABLE]" || !verifyTotpCode(secretPlain, code)) {
    res.status(400).json({ error: "Invalid TOTP verification code. Confirm device clock and retry." });
    return;
  }

  const recoveryCodes = generateRecoveryCodes(8);
  const hashedCodesJson = JSON.stringify(hashRecoveryCodes(recoveryCodes));

  if (!process.env.DATABASE_URL) {
    const user = DEMO_USERS_CACHE.find((u) => u.id === session.userId)!;
    user.totpSecretEncrypted = pendingEnc;
    user.pendingTotpSecretEncrypted = null;
    user.totpEnabled = true;
    user.recoveryCodeHashesJson = hashedCodesJson;
  } else {
    await db
      .update(usersTable)
      .set({
        totpSecretEncrypted: pendingEnc,
        pendingTotpSecretEncrypted: null,
        totpEnabled: true,
        recoveryCodeHashesJson: hashedCodesJson,
      })
      .where(eq(usersTable.id, session.userId));
  }

  await markSessionMfaVerified(session.sessionId);

  await recordAuditEvent({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    actor: session.role,
    action: "AUTH_MFA_ENABLED",
    targetType: "user",
    targetId: session.userId,
    summary: `Enabled TOTP MFA and generated 8 single-use recovery codes for ${session.email}.`,
    correlationId: req.correlationId,
    critical: true,
  });

  res.json({
    totpEnabled: true,
    mfaVerified: true,
    recoveryCodes,
  });
});

router.post("/auth/mfa/challenge", mfaLimiter, async (req: Request, res: Response): Promise<void> => {
  const token = readCookie(req, SESSION_COOKIE_NAME);
  const session = await resolveSessionFromToken(token);
  if (!session) {
    res.status(401).json({ error: "Active login session required for MFA challenge." });
    return;
  }
  const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
  const recoveryCode = typeof req.body?.recoveryCode === "string" ? req.body.recoveryCode.trim() : "";
  if (!code && !recoveryCode) {
    res.status(400).json({ error: "Authenticator code or recovery code is required." });
    return;
  }

  let secretEnc: string | null;
  let recoveryJson: string | null;

  if (!process.env.DATABASE_URL) {
    const users = await ensureDemoAuthUsersSeeded();
    const user = users.find((u) => u.id === session.userId);
    secretEnc = user?.totpSecretEncrypted ?? null;
    recoveryJson = user?.recoveryCodeHashesJson ?? null;
  } else {
    const [row] = await db
      .select({
        secret: usersTable.totpSecretEncrypted,
        recovery: usersTable.recoveryCodeHashesJson,
      })
      .from(usersTable)
      .where(eq(usersTable.id, session.userId))
      .limit(1);
    secretEnc = row?.secret ?? null;
    recoveryJson = row?.recovery ?? null;
  }

  let verified = false;
  let method: "totp" | "recovery_code" = "totp";

  if (code) {
    const secretPlain = decryptSensitiveField(secretEnc);
    if (secretPlain && secretPlain !== "[ENCRYPTED_UNAVAILABLE]" && verifyTotpCode(secretPlain, code)) {
      verified = true;
    }
  } else if (recoveryCode) {
    const consumed = consumeRecoveryCodeHash(recoveryJson, recoveryCode);
    if (consumed.matched) {
      verified = true;
      method = "recovery_code";
      if (!process.env.DATABASE_URL) {
        const user = DEMO_USERS_CACHE.find((u) => u.id === session.userId);
        if (user) user.recoveryCodeHashesJson = consumed.remainingJson;
      } else {
        await db
          .update(usersTable)
          .set({ recoveryCodeHashesJson: consumed.remainingJson })
          .where(eq(usersTable.id, session.userId));
      }
    }
  }

  if (!verified) {
    res.status(401).json({ error: "Invalid MFA verification code.", code: "INVALID_MFA_CODE" });
    return;
  }

  await markSessionMfaVerified(session.sessionId);

  await recordAuditEvent({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    actor: session.role,
    action: "AUTH_MFA_VERIFIED",
    targetType: "user",
    targetId: session.userId,
    summary: `Session verified via ${method === "recovery_code" ? "single-use recovery code" : "TOTP authenticator"}.`,
    correlationId: req.correlationId,
  });

  res.json({ mfaVerified: true, method });
});

router.post("/auth/mfa/reset", async (req: Request, res: Response): Promise<void> => {
  const adminMembership = await requireRoles(req, res, [
    PEOPLEOS_ROLES.systemAdmin,
    PEOPLEOS_ROLES.hrDirector,
  ]);
  if (!adminMembership) return;

  const targetUserId = typeof req.body?.userId === "string" ? req.body.userId.trim() : "";
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!targetUserId || reason.length < 8) {
    res.status(400).json({ error: "target userId and detailed reason (min 8 chars) are required." });
    return;
  }
  if (targetUserId === adminMembership.userId) {
    res.status(403).json({
      error: "Administrators cannot reset their own MFA without dual-control peer authorization.",
      code: "MAKER_CHECKER_VIOLATION",
    });
    return;
  }

  if (!process.env.DATABASE_URL) {
    const users = await ensureDemoAuthUsersSeeded();
    const target = users.find(
      (u) => u.id === targetUserId && u.organizationId === adminMembership.organizationId,
    );
    if (!target) {
      res.status(404).json({ error: "User account not found in organization." });
      return;
    }
    target.totpEnabled = false;
    target.totpSecretEncrypted = null;
    target.pendingTotpSecretEncrypted = null;
    target.recoveryCodeHashesJson = null;
  } else {
    const [target] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(
        and(
          eq(usersTable.id, targetUserId),
          eq(usersTable.organizationId, adminMembership.organizationId),
        ),
      )
      .limit(1);
    if (!target) {
      res.status(404).json({ error: "User account not found in organization." });
      return;
    }
    await db
      .update(usersTable)
      .set({
        totpEnabled: false,
        totpSecretEncrypted: null,
        pendingTotpSecretEncrypted: null,
        recoveryCodeHashesJson: null,
      })
      .where(eq(usersTable.id, targetUserId));
  }

  const revoked = await revokeAllUserSessions(targetUserId);
  await recordAuditEvent({
    organizationId: adminMembership.organizationId,
    actorUserId: adminMembership.userId,
    actor: adminMembership.role,
    action: "AUTH_MFA_ADMIN_RESET",
    targetType: "user",
    targetId: targetUserId,
    summary: `Administrator reset MFA for user ${targetUserId}; revoked ${revoked} session(s). Reason: ${reason}`,
    correlationId: req.correlationId,
    critical: true,
  });

  res.json({ reset: true, revokedSessions: revoked });
});

router.post("/auth/invite", async (req: Request, res: Response): Promise<void> => {
  const membership = await requireRoles(req, res, [
    PEOPLEOS_ROLES.hrAdmin,
    PEOPLEOS_ROLES.hrDirector,
    PEOPLEOS_ROLES.hrManager,
    PEOPLEOS_ROLES.systemAdmin,
  ]);
  if (!membership) return;

  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const fullName = typeof req.body?.fullName === "string" ? req.body.fullName.trim() : "";
  const role = typeof req.body?.role === "string" ? req.body.role.trim() : PEOPLEOS_ROLES.employee;
  const employeeId = typeof req.body?.employeeId === "string" ? req.body.employeeId.trim() : null;

  if (!email || !fullName || !ALL_VALID_ROLES.has(role)) {
    res.status(400).json({ error: "Valid email, fullName, and organization role are required." });
    return;
  }

  const invitation = await issueUserAccountInvitation({
    organizationId: membership.organizationId,
    email,
    fullName,
    role,
    employeeId,
    actorUserId: membership.userId,
    actorRole: membership.role,
    correlationId: req.correlationId,
  });

  res.status(201).json(invitation);
});

router.post("/auth/accept-invite", async (req: Request, res: Response): Promise<void> => {
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!token) {
    res.status(400).json({ error: "Invitation token is required." });
    return;
  }
  const strength = validatePasswordStrength(password);
  if (!strength.valid) {
    res.status(400).json({ error: strength.reason });
    return;
  }
  const tokenHash = hashToken(token);
  const now = new Date();
  const nextHash = await hashPassword(password);

  if (!process.env.DATABASE_URL) {
    const users = await ensureDemoAuthUsersSeeded();
    const user = users.find(
      (u) => u.inviteTokenHash === tokenHash && u.inviteExpiresAt && u.inviteExpiresAt > now,
    );
    if (!user) {
      res.status(400).json({ error: "Invalid or expired invitation token." });
      return;
    }
    user.passwordHash = nextHash;
    user.isActive = true;
    user.inviteTokenHash = null;
    user.inviteExpiresAt = null;
    user.passwordChangedAt = now;
    await recordAuditEvent({
      organizationId: user.organizationId,
      actorUserId: user.id,
      actor: user.role,
      action: "AUTH_INVITE_ACCEPTED",
      targetType: "user",
      targetId: user.id,
      summary: `User ${user.email} accepted invitation and activated account.`,
      correlationId: req.correlationId,
      isDemo: true,
    });
    res.json({ activated: true, email: user.email });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.inviteTokenHash, tokenHash))
    .limit(1);
  if (!user || !user.inviteExpiresAt || user.inviteExpiresAt <= now) {
    res.status(400).json({ error: "Invalid or expired invitation token." });
    return;
  }
  await db
    .update(usersTable)
    .set({
      passwordHash: nextHash,
      isActive: true,
      inviteTokenHash: null,
      inviteExpiresAt: null,
      passwordChangedAt: now,
    })
    .where(eq(usersTable.id, user.id));
  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    actor: user.role,
    action: "AUTH_INVITE_ACCEPTED",
    targetType: "user",
    targetId: user.id,
    summary: `User ${user.email} accepted invitation and activated account.`,
    correlationId: req.correlationId,
  });
  res.json({ activated: true, email: user.email });
});

router.get("/auth/capabilities", async (req: Request, res: Response): Promise<void> => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;
  const email = getEmailProviderStatus();
  res.json({
    argon2id: true,
    totpMfaSupported: true,
    csrfProtectionEnforced: true,
    emailDeliveryConfigured: email.configured,
    emailProvider: email.provider,
    emailMode: email.mode,
  });
});

export default router;
