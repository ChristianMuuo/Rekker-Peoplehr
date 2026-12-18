import crypto from "node:crypto";
import { promisify } from "node:util";
import { hash as argon2Hash, parseOptions, verify as argon2Verify } from "@node-rs/argon2";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db, userSessionsTable, usersTable } from "@workspace/db";
import { recordAuditEvent } from "./auditService";
import { sendTransactionalEmail } from "./emailService";

/**
 * Argon2id password hashing using @node-rs/argon2 (Rust-backed).
 * Compatible with Node.js 18+ and all CI environments (ubuntu-latest + Node 22).
 *
 * Parameters follow OWASP recommendations for Argon2id (default algorithm in @node-rs/argon2):
 *   memoryCost: 19 MiB, timeCost: 2, parallelism: 1, outputLen: 32 bytes.
 */
export const ARGON2_MEMORY_KIB = 19456;
export const ARGON2_PASSES = 2;
export const ARGON2_PARALLELISM = 1;
export const ARGON2_TAG_LENGTH = 32;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const scryptAsync = promisify(crypto.scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options?: crypto.ScryptOptions,
) => Promise<Buffer>;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export async function hashPassword(plaintext: string): Promise<string> {
  return argon2Hash(plaintext, {
    memoryCost: ARGON2_MEMORY_KIB,
    timeCost: ARGON2_PASSES,
    parallelism: ARGON2_PARALLELISM,
    outputLen: ARGON2_TAG_LENGTH,
  });
}

export async function verifyPassword(plaintext: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;
  if (storedHash.startsWith("$argon2")) {
    try {
      return await argon2Verify(storedHash, plaintext);
    } catch {
      return false;
    }
  }
  if (storedHash.startsWith("$scrypt$")) {
    const parts = storedHash.split("$");
    if (parts.length !== 5) return false;
    const params = Object.fromEntries(
      (parts[2] ?? "").split(",").map((kv) => {
        const [k, v] = kv.split("=");
        return [k, Number(v)];
      }),
    );
    const nonce = Buffer.from(parts[3] ?? "", "base64");
    const expected = Buffer.from(parts[4] ?? "", "base64");
    if (!nonce.length || !expected.length) return false;
    const derived = await scryptAsync(plaintext, nonce, expected.length, {
      N: params.N || SCRYPT_N,
      r: params.r || SCRYPT_R,
      p: params.p || SCRYPT_P,
    });
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  }
  return false;
}

/**
 * Checks whether a stored Argon2 PHC string uses weaker/outdated parameters
 * than the active OWASP policy and should be transparently rehashed on login.
 */
export function needsPasswordRehash(storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith("$argon2id$")) return true;
  try {
    const parsed = parseOptions(storedHash);
    return (
      parsed.memoryCost < ARGON2_MEMORY_KIB ||
      parsed.timeCost < ARGON2_PASSES ||
      parsed.parallelism < ARGON2_PARALLELISM
    );
  } catch {
    return true;
  }
}

export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== "string" || password.length < 10) {
    return { valid: false, reason: "Password must be at least 10 characters long." };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, reason: "Password must include at least one uppercase letter." };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, reason: "Password must include at least one lowercase letter." };
  }
  if (!/\d/.test(password)) {
    return { valid: false, reason: "Password must include at least one digit." };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { valid: false, reason: "Password must include at least one special character." };
  }
  return { valid: true };
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateCsrfSecret(): string {
  return crypto.randomBytes(16).toString("hex");
}

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error("Invalid Base32 character in TOTP secret.");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpBase32Secret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildTotpOtpAuthUri(params: {
  email: string;
  secretBase32: string;
  issuer?: string;
}): string {
  const issuer = params.issuer ?? "Rekker PeopleOS";
  const label = `${issuer}:${params.email}`;
  return `otpauth://totp/${encodeURIComponent(label)}?secret=${params.secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function computeTotpCode(secretBase32: string, timeMs: number = Date.now()): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(timeMs / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(
  secretBase32: string,
  submittedCode: string,
  timeMs: number = Date.now(),
  windowSteps: number = 1,
): boolean {
  const clean = submittedCode.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  const submittedBuf = Buffer.from(clean, "utf8");
  for (let offset = -windowSteps; offset <= windowSteps; offset += 1) {
    const candidate = computeTotpCode(secretBase32, timeMs + offset * 30_000);
    const candBuf = Buffer.from(candidate, "utf8");
    if (crypto.timingSafeEqual(submittedBuf, candBuf)) {
      return true;
    }
  }
  return false;
}

export function generateRecoveryCodes(count: number = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const raw = crypto.randomBytes(5).toString("hex").toUpperCase();
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5, 10)}`);
  }
  return codes;
}

export function hashRecoveryCodes(codes: readonly string[]): string[] {
  return codes.map((c) => hashToken(c.trim().toUpperCase()));
}

export function consumeRecoveryCodeHash(
  storedHashesJson: string | null | undefined,
  submittedCode: string,
): { matched: boolean; remainingJson: string } {
  if (!storedHashesJson) return { matched: false, remainingJson: "[]" };
  let hashes: string[];
  try {
    hashes = JSON.parse(storedHashesJson) as string[];
  } catch {
    return { matched: false, remainingJson: "[]" };
  }
  const normalizedHash = hashToken(submittedCode.trim().toUpperCase());
  const idx = hashes.findIndex((h) => h === normalizedHash);
  if (idx === -1) {
    return { matched: false, remainingJson: JSON.stringify(hashes) };
  }
  const next = [...hashes.slice(0, idx), ...hashes.slice(idx + 1)];
  return { matched: true, remainingJson: JSON.stringify(next) };
}

export interface DemoAuthUser {
  id: string;
  organizationId: string;
  email: string;
  passwordHash: string;
  fullName: string;
  role: string;
  employeeId: string | null;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  totpEnabled: boolean;
  totpSecretEncrypted: string | null;
  pendingTotpSecretEncrypted: string | null;
  recoveryCodeHashesJson: string | null;
  passwordResetTokenHash: string | null;
  passwordResetExpiresAt: Date | null;
  inviteTokenHash: string | null;
  inviteExpiresAt: Date | null;
  lastLoginAt: Date | null;
  passwordChangedAt: Date | null;
}

export interface DemoSession {
  id: string;
  userId: string;
  organizationId: string;
  tokenHash: string;
  csrfSecret: string;
  mfaVerified: boolean;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

export const DEMO_USERS_CACHE: DemoAuthUser[] = [];
export const DEMO_SESSIONS_CACHE: DemoSession[] = [];
let demoUsersInitialized = false;

export async function ensureDemoAuthUsersSeeded(): Promise<DemoAuthUser[]> {
  if (!demoUsersInitialized) {
    demoUsersInitialized = true;
    const defaultPass = process.env.DEMO_USER_PASSWORD || "RekkerDemo!2026";
    const defaultHash = await hashPassword(defaultPass);
    DEMO_USERS_CACHE.push(
      {
        id: "user_demo_admin_01",
        organizationId: "rekker-demo",
        email: "demo.hradmin@rekker-demo.invalid",
        passwordHash: defaultHash,
        fullName: "David Kibet",
        role: "hr_admin",
        employeeId: "10000000-0000-4000-8000-000000000007",
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        totpEnabled: false,
        totpSecretEncrypted: null,
        pendingTotpSecretEncrypted: null,
        recoveryCodeHashesJson: null,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        inviteTokenHash: null,
        inviteExpiresAt: null,
        lastLoginAt: null,
        passwordChangedAt: null,
      },
      {
        id: "user_demo_manager_01",
        organizationId: "rekker-demo",
        email: "demo.manager@rekker-demo.invalid",
        passwordHash: defaultHash,
        fullName: "Achieng Odhiambo",
        role: "department_manager",
        employeeId: "10000000-0000-4000-8000-000000000001",
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        totpEnabled: false,
        totpSecretEncrypted: null,
        pendingTotpSecretEncrypted: null,
        recoveryCodeHashesJson: null,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        inviteTokenHash: null,
        inviteExpiresAt: null,
        lastLoginAt: null,
        passwordChangedAt: null,
      },
      {
        id: "user_demo_payroll_01",
        organizationId: "rekker-demo",
        email: "demo.payroll@rekker-demo.invalid",
        passwordHash: defaultHash,
        fullName: "Dennis Otieno",
        role: "payroll_officer",
        employeeId: "10000000-0000-4000-8000-000000000009",
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        totpEnabled: false,
        totpSecretEncrypted: null,
        pendingTotpSecretEncrypted: null,
        recoveryCodeHashesJson: null,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        inviteTokenHash: null,
        inviteExpiresAt: null,
        lastLoginAt: null,
        passwordChangedAt: null,
      },
      {
        id: "user_demo_employee_01",
        organizationId: "rekker-demo",
        email: "demo.employee@rekker-demo.invalid",
        passwordHash: defaultHash,
        fullName: "Mwangi Kariuki",
        role: "employee",
        employeeId: "10000000-0000-4000-8000-000000000002",
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        totpEnabled: false,
        totpSecretEncrypted: null,
        pendingTotpSecretEncrypted: null,
        recoveryCodeHashesJson: null,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        inviteTokenHash: null,
        inviteExpiresAt: null,
        lastLoginAt: null,
        passwordChangedAt: null,
      },
    );
  }
  return DEMO_USERS_CACHE;
}

export interface ResolvedSessionContext {
  sessionId: string;
  userId: string;
  organizationId: string;
  role: string;
  employeeId: string | null;
  fullName: string;
  email: string;
  totpEnabled: boolean;
  mfaVerified: boolean;
  csrfSecret: string;
}

export async function resolveSessionFromToken(
  rawToken: string | undefined,
): Promise<ResolvedSessionContext | null> {
  if (!rawToken || rawToken.length < 32) return null;
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  if (!process.env.DATABASE_URL) {
    await ensureDemoAuthUsersSeeded();
    const sess = DEMO_SESSIONS_CACHE.find(
      (s) => s.tokenHash === tokenHash && !s.revokedAt && s.expiresAt > now,
    );
    if (!sess) return null;
    const user = DEMO_USERS_CACHE.find((u) => u.id === sess.userId && u.isActive);
    if (!user) return null;
    return {
      sessionId: sess.id,
      userId: user.id,
      organizationId: sess.organizationId,
      role: user.role,
      employeeId: user.employeeId,
      fullName: user.fullName,
      email: user.email,
      totpEnabled: user.totpEnabled,
      mfaVerified: sess.mfaVerified,
      csrfSecret: sess.csrfSecret,
    };
  }

  const [row] = await db
    .select({
      sessionId: userSessionsTable.id,
      userId: usersTable.id,
      organizationId: userSessionsTable.organizationId,
      role: usersTable.role,
      employeeId: usersTable.employeeId,
      fullName: usersTable.fullName,
      email: usersTable.email,
      totpEnabled: usersTable.totpEnabled,
      mfaVerified: userSessionsTable.mfaVerified,
      csrfSecret: userSessionsTable.csrfSecret,
    })
    .from(userSessionsTable)
    .innerJoin(usersTable, eq(userSessionsTable.userId, usersTable.id))
    .where(
      and(
        eq(userSessionsTable.tokenHash, tokenHash),
        isNull(userSessionsTable.revokedAt),
        gt(userSessionsTable.expiresAt, now),
        eq(usersTable.isActive, true),
        isNull(usersTable.deletedAt),
      ),
    )
    .limit(1);

  return row ?? null;
}

export async function createAuthSession(params: {
  userId: string;
  organizationId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  mfaVerified?: boolean;
}): Promise<{ sessionId: string; rawToken: string; csrfSecret: string; expiresAt: Date }> {
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const csrfSecret = generateCsrfSecret();
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);

  if (!process.env.DATABASE_URL) {
    const id = crypto.randomUUID();
    DEMO_SESSIONS_CACHE.push({
      id,
      userId: params.userId,
      organizationId: params.organizationId,
      tokenHash,
      csrfSecret,
      mfaVerified: Boolean(params.mfaVerified),
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      createdAt: new Date(),
      expiresAt,
      revokedAt: null,
    });
    return { sessionId: id, rawToken, csrfSecret, expiresAt };
  }

  const [inserted] = await db
    .insert(userSessionsTable)
    .values({
      userId: params.userId,
      organizationId: params.organizationId,
      tokenHash,
      csrfSecret,
      mfaVerified: Boolean(params.mfaVerified),
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      expiresAt,
    })
    .returning({ id: userSessionsTable.id });

  return { sessionId: inserted!.id, rawToken, csrfSecret, expiresAt };
}

export async function markSessionMfaVerified(sessionId: string): Promise<void> {
  if (!process.env.DATABASE_URL) {
    const sess = DEMO_SESSIONS_CACHE.find((s) => s.id === sessionId);
    if (sess) sess.mfaVerified = true;
    return;
  }
  await db
    .update(userSessionsTable)
    .set({ mfaVerified: true })
    .where(eq(userSessionsTable.id, sessionId));
}

export async function revokeAuthSession(
  rawToken: string | undefined,
): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);

  if (!process.env.DATABASE_URL) {
    const sess = DEMO_SESSIONS_CACHE.find((s) => s.tokenHash === tokenHash);
    if (sess) sess.revokedAt = new Date();
    return;
  }

  await db
    .update(userSessionsTable)
    .set({ revokedAt: new Date() })
    .where(eq(userSessionsTable.tokenHash, tokenHash));
}

export async function revokeAllUserSessions(
  userId: string,
  exceptSessionId?: string,
): Promise<number> {
  const now = new Date();
  if (!process.env.DATABASE_URL) {
    let count = 0;
    for (const s of DEMO_SESSIONS_CACHE) {
      if (s.userId === userId && !s.revokedAt && s.id !== exceptSessionId) {
        s.revokedAt = now;
        count += 1;
      }
    }
    return count;
  }
  const rows = await db
    .select({ id: userSessionsTable.id })
    .from(userSessionsTable)
    .where(and(eq(userSessionsTable.userId, userId), isNull(userSessionsTable.revokedAt)));
  let count = 0;
  for (const row of rows) {
    if (row.id !== exceptSessionId) {
      await db
        .update(userSessionsTable)
        .set({ revokedAt: now })
        .where(eq(userSessionsTable.id, row.id));
      count += 1;
    }
  }
  return count;
}

export async function listUserSessions(userId: string) {
  const now = new Date();
  if (!process.env.DATABASE_URL) {
    return DEMO_SESSIONS_CACHE
      .filter((s) => s.userId === userId && !s.revokedAt && s.expiresAt > now)
      .map((s) => ({
        id: s.id,
        mfaVerified: s.mfaVerified,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      }));
  }
  const rows = await db
    .select()
    .from(userSessionsTable)
    .where(
      and(
        eq(userSessionsTable.userId, userId),
        isNull(userSessionsTable.revokedAt),
        gt(userSessionsTable.expiresAt, now),
      ),
    )
    .orderBy(desc(userSessionsTable.createdAt));

  return rows.map((r) => ({
    id: r.id,
    mfaVerified: r.mfaVerified,
    ipAddress: r.ipAddress,
    userAgent: r.userAgent,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
  }));
}

export async function revokeUserSessionById(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const now = new Date();
  if (!process.env.DATABASE_URL) {
    const sess = DEMO_SESSIONS_CACHE.find(
      (s) => s.id === sessionId && s.userId === userId && !s.revokedAt,
    );
    if (!sess) return false;
    sess.revokedAt = now;
    return true;
  }
  const [updated] = await db
    .update(userSessionsTable)
    .set({ revokedAt: now })
    .where(and(eq(userSessionsTable.id, sessionId), eq(userSessionsTable.userId, userId)))
    .returning({ id: userSessionsTable.id });
  return Boolean(updated);
}

export async function issueUserAccountInvitation(params: {
  organizationId: string;
  email: string;
  fullName: string;
  role: string;
  employeeId: string | null;
  actorUserId: string;
  actorRole: string;
  correlationId?: string;
}) {
  const email = params.email.trim().toLowerCase();
  const fullName = params.fullName.trim();
  const inviteToken = crypto.randomBytes(24).toString("hex");
  const inviteTokenHash = hashToken(inviteToken);
  const inviteExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
  const placeholderHash = await hashPassword(crypto.randomBytes(32).toString("hex"));
  let resolvedUserId = `usr_${crypto.randomUUID().slice(0, 12)}`;

  if (!process.env.DATABASE_URL) {
    const users = await ensureDemoAuthUsersSeeded();
    const existing = users.find(
      (u) => u.organizationId === params.organizationId && u.email.toLowerCase() === email,
    );
    if (existing) {
      resolvedUserId = existing.id;
      existing.inviteTokenHash = inviteTokenHash;
      existing.inviteExpiresAt = inviteExpiresAt;
      existing.role = params.role;
      existing.employeeId = params.employeeId ?? existing.employeeId;
    } else {
      users.push({
        id: resolvedUserId,
        organizationId: params.organizationId,
        email,
        passwordHash: placeholderHash,
        fullName,
        role: params.role,
        employeeId: params.employeeId,
        isActive: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        totpEnabled: false,
        totpSecretEncrypted: null,
        pendingTotpSecretEncrypted: null,
        recoveryCodeHashesJson: null,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        inviteTokenHash,
        inviteExpiresAt,
        lastLoginAt: null,
        passwordChangedAt: null,
      });
    }
  } else {
    const [existing] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(and(eq(usersTable.organizationId, params.organizationId), eq(usersTable.email, email)))
      .limit(1);
    if (existing) {
      resolvedUserId = existing.id;
      await db
        .update(usersTable)
        .set({ inviteTokenHash, inviteExpiresAt, role: params.role, employeeId: params.employeeId })
        .where(eq(usersTable.id, existing.id));
    } else {
      await db.insert(usersTable).values({
        id: resolvedUserId,
        organizationId: params.organizationId,
        email,
        passwordHash: placeholderHash,
        fullName,
        role: params.role,
        employeeId: params.employeeId,
        isActive: false,
        inviteTokenHash,
        inviteExpiresAt,
      });
    }
  }

  const appOrigin = (
    process.env.PEOPLEOS_ALLOWED_ORIGINS?.split(",")[0] || "http://localhost:5173"
  ).trim();
  const activationUrl = `${appOrigin}/accept-invite?token=${encodeURIComponent(inviteToken)}`;
  const delivery = await sendTransactionalEmail({
    to: email,
    subject: "Welcome to Rekker PeopleOS — Activate Your Account",
    text: `Hello ${fullName},\n\nActivate your Rekker PeopleOS account using this link (expires in 72 hours): ${activationUrl}`,
    category: "user_invitation",
    correlationId: params.correlationId,
  });

  await recordAuditEvent({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actor: params.actorRole,
    action: "AUTH_USER_INVITED",
    targetType: "user",
    targetId: email,
    summary: `Invited ${email} with role ${params.role} (delivery: ${delivery.delivered ? delivery.provider : delivery.mode}).`,
    correlationId: params.correlationId,
    critical: true,
  });

  return {
    invited: true as const,
    userId: resolvedUserId,
    email,
    role: params.role,
    employeeId: params.employeeId,
    emailDelivered: delivery.delivered,
    deliveryMode: delivery.mode,
    expiresAt: inviteExpiresAt.toISOString(),
    activationPreviewToken:
      process.env.NODE_ENV !== "production" && !delivery.delivered ? inviteToken : undefined,
  };
}
