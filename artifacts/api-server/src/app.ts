import crypto from "node:crypto";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import { pinoHttp } from "pino-http";
import router from "./routes";
import { validateRuntimeEnvironment } from "./config/env";
import { logger } from "./lib/logger";
import { applySecurityHeaders, createRateLimiter } from "./lib/security";
import { resolveSessionFromToken } from "./lib/authService";
import { CSRF_COOKIE_NAME, readCookie, SESSION_COOKIE_NAME } from "./routes/auth";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";
import { isDemoAuthPermitted } from "./middlewares/peopleosAccess";

const CSRF_SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const CSRF_EXEMPT_API_PATHS = new Set([
  "/auth/login",
  "/auth/logout",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/auth/accept-invite",
  "/demo-access",
  "/payroll/mpesa/callback",
  "/payroll/mpesa/timeout",
]);

export async function verifyCsrfProtection(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (CSRF_SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }
  if (CSRF_EXEMPT_API_PATHS.has(req.path)) {
    next();
    return;
  }
  const sidCookie = readCookie(req, SESSION_COOKIE_NAME);
  if (!sidCookie || req.headers.authorization?.startsWith("Bearer ")) {
    next();
    return;
  }

  const session = await resolveSessionFromToken(sidCookie);
  if (!session) {
    next();
    return;
  }

  const headerToken = req.headers["x-csrf-token"];
  const submittedToken = Array.isArray(headerToken) ? headerToken[0] : headerToken;
  const csrfCookie = readCookie(req, CSRF_COOKIE_NAME);

  if (
    typeof submittedToken !== "string" ||
    typeof csrfCookie !== "string" ||
    submittedToken.length !== session.csrfSecret.length
  ) {
    res.status(403).json({
      error: "CSRF token missing or invalid for cookie-authenticated mutation.",
      code: "CSRF_VALIDATION_FAILED",
      correlationId: req.correlationId,
    });
    return;
  }

  const submittedBuf = Buffer.from(submittedToken, "utf8");
  const cookieBuf = Buffer.from(csrfCookie, "utf8");
  const expectedBuf = Buffer.from(session.csrfSecret, "utf8");

  const valid =
    submittedBuf.length === expectedBuf.length &&
    cookieBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(submittedBuf, expectedBuf) &&
    crypto.timingSafeEqual(cookieBuf, expectedBuf);

  if (!valid) {
    res.status(403).json({
      error: "CSRF token mismatch for cookie-authenticated mutation.",
      code: "CSRF_VALIDATION_FAILED",
      correlationId: req.correlationId,
    });
    return;
  }
  next();
}

declare global {
  namespace Express {
    interface Request {
      correlationId?: string;
    }
  }
}

const CORRELATION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export function resolveAllowedOrigin(
  origin: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!origin) return true;
  const runtime = validateRuntimeEnvironment(env, { throwOnFatal: false });
  return runtime.allowedOrigins.includes(origin);
}

const app: Express = express();

const runtimeConfig = validateRuntimeEnvironment(process.env, { throwOnFatal: false });

app.disable("x-powered-by");
app.set("trust proxy", runtimeConfig.trustProxy);
app.use(applySecurityHeaders);

// Validate/assign correlation ID across every request & response
app.use((req: Request, res: Response, next: NextFunction) => {
  const incoming = req.headers["x-correlation-id"] ?? req.headers["x-request-id"];
  const candidate = Array.isArray(incoming) ? incoming[0] : incoming;
  const cid =
    typeof candidate === "string" && CORRELATION_ID_RE.test(candidate.trim())
      ? candidate.trim()
      : crypto.randomUUID();
  req.correlationId = cid;
  res.setHeader("X-Correlation-Id", cid);
  next();
});

app.use(
  pinoHttp({
    logger,
    genReqId: (req) => (req as Request).correlationId ?? crypto.randomUUID(),
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());

// Top-level liveness probe for cloud load balancers, container orchestrators & deployment platforms
app.get(["/health", "/healthz"], (_req: Request, res: Response) => {
  res.status(200).json({ status: "ok" });
});

// Reject unapproved cross-origin requests explicitly; never reflect arbitrary origins with credentials
function isSameHostOrigin(origin: string, req: Request): boolean {
  const host = req.get("x-forwarded-host") || req.get("host");
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === host;
  } catch {
    return false;
  }
}

app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && !resolveAllowedOrigin(origin, process.env) && !isSameHostOrigin(origin, req)) {
    res.status(403).json({
      error: "Cross-origin request rejected by PeopleOS CORS allowlist.",
      code: "CORS_ORIGIN_DENIED",
      correlationId: req.correlationId,
    });
    return;
  }
  next();
});

app.use(
  cors({
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Correlation-Id",
      "X-Request-Id",
      "X-CSRF-Token",
      "X-Demo-Passcode",
      "X-PeopleOS-Org-Id",
      "X-PeopleOS-User-Id",
      "X-PeopleOS-Role",
      "X-PeopleOS-Auth",
    ],
    origin(origin, callback) {
      callback(null, resolveAllowedOrigin(origin, process.env));
    },
  }),
);

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Optional Demo Passcode gate when DEMO_PASSCODE is configured on public/staging environments
app.post("/api/demo-access", (req: Request, res: Response) => {
  const required = process.env.DEMO_PASSCODE;
  if (!required) {
    res.json({ required: false, unlocked: true });
    return;
  }
  const supplied = typeof req.body?.passcode === "string" ? req.body.passcode : "";
  const a = Buffer.from(supplied);
  const b = Buffer.from(required);
  const match = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!match) {
    res.status(401).json({ error: "Invalid demo access passcode.", code: "INVALID_DEMO_PASSCODE" });
    return;
  }
  const token = crypto.createHmac("sha256", required).update("rekker-demo-unlocked").digest("hex");
  res.cookie("demoPk", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 24 * 60 * 60 * 1000,
    path: "/",
  });
  res.json({ required: true, unlocked: true });
});

app.use("/api", (req: Request, res: Response, next: NextFunction) => {
  const required = process.env.DEMO_PASSCODE;
  if (!required || req.path === "/health" || req.path === "/healthz" || req.path === "/demo-access") {
    next();
    return;
  }
  const expectedToken = crypto.createHmac("sha256", required).update("rekker-demo-unlocked").digest("hex");
  const headerPass = req.headers["x-demo-passcode"];
  const cookieHeader = typeof req.headers.cookie === "string" ? req.headers.cookie : "";
  const cookieMatch = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("demoPk="))
    ?.slice("demoPk=".length);
  const headerOk = typeof headerPass === "string" && headerPass === required;
  const cookieOk = cookieMatch === expectedToken;
  if (!headerOk && !cookieOk) {
    res.status(401).json({
      error: "Demo access passcode required.",
      code: "DEMO_PASSCODE_REQUIRED",
    });
    return;
  }
  next();
});

if (process.env.CLERK_SECRET_KEY) {
  app.use(
    clerkMiddleware((req) => ({
      publishableKey: publishableKeyFromHost(
        getClerkProxyHost(req) ?? "",
        process.env.CLERK_PUBLISHABLE_KEY,
      ),
    })),
  );
} else {
  app.use((req, _res, next) => {
    if (isDemoAuthPermitted()) {
      (req as { auth?: { userId: string | null } }).auth = {
        userId:
          req.headers["x-peopleos-auth"] === "signed-out"
            ? null
            : ((req.headers["x-peopleos-user-id"] as string) || "user_demo_admin_01"),
      };
    } else {
      (req as { auth?: { userId: string | null } }).auth = { userId: null };
    }
    next();
  });
}

app.use(
  "/api/ai",
  createRateLimiter({
    windowMs: 60_000,
    maxRequests: 40,
    keyPrefix: "ai",
  }),
);
app.use(
  "/api",
  createRateLimiter({
    windowMs: 60_000,
    maxRequests: 300,
    keyPrefix: "api",
  }),
);

app.use("/api", verifyCsrfProtection);
app.use("/api", router);

// Global standardized & sanitized error handler
app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  logger.error({ err, correlationId: req.correlationId }, "Unhandled Express route error");
  if (res.headersSent) return;
  const status =
    typeof (err as { status?: number })?.status === "number"
      ? (err as { status: number }).status
      : 500;
  const code =
    typeof (err as { code?: string })?.code === "string"
      ? (err as { code: string }).code
      : status >= 500
        ? "INTERNAL_SERVER_ERROR"
        : "REQUEST_ERROR";
  const message =
    process.env.NODE_ENV === "production" && status >= 500
      ? "An internal server error occurred."
      : err instanceof Error
        ? err.message
        : "Unexpected error.";
  res.status(status).json({
    error: message,
    code,
    correlationId: req.correlationId,
  });
});

export default app;
