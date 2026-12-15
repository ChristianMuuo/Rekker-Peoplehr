import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import app from "./artifacts/api-server/src/app.ts";
import { getSafeEnvironmentSummary, validateRuntimeEnvironment } from "./artifacts/api-server/src/config/env.ts";
import { logger } from "./artifacts/api-server/src/lib/logger.ts";
import { closeDbPool } from "./lib/db/src/index.ts";

const PORT = Number(process.env.PEOPLEOS_PORT || 3000);
const HOST = "0.0.0.0";
const IS_PROD = process.env.NODE_ENV === "production";

const peopleosRoot = path.resolve(import.meta.dirname, "artifacts", "peopleos");
const peopleosDistDir = path.resolve(peopleosRoot, "dist", "public");

async function startServer() {
  const config = validateRuntimeEnvironment(process.env, {
    throwOnFatal: false,
  });

  for (const warning of config.warnings) {
    logger.warn({ warning }, "Runtime configuration warning");
  }

  logger.info(
    { config: getSafeEnvironmentSummary(config) },
    "PeopleOS runtime configuration initialized",
  );

  const rootApp = express();
  rootApp.disable("x-powered-by");

  // Route API, health, and Clerk proxy requests to the Express backend app
  rootApp.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.path === "/health" ||
      req.path === "/healthz" ||
      req.path.startsWith("/api")
    ) {
      return app(req, res, next);
    }
    return next();
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      configFile: path.resolve(peopleosRoot, "vite.config.ts"),
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
        watch: process.env.DISABLE_HMR === "true" ? null : {},
      },
      appType: "spa",
    });

    rootApp.use(vite.middlewares);

    rootApp.use(async (req: Request, res: Response, next: NextFunction) => {
      if (req.method !== "GET") return next();
      try {
        const indexPath = path.resolve(peopleosRoot, "index.html");
        let template = fs.readFileSync(indexPath, "utf-8");
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ "Content-Type": "text/html" }).end(template);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    rootApp.use(express.static(peopleosDistDir));
    rootApp.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== "GET") return next();
      const indexHtml = path.resolve(peopleosDistDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
        return;
      }
      next();
    });
  }

  const server = rootApp.listen(PORT, HOST, () => {
    logger.info({ port: PORT, host: HOST, authMode: config.authMode }, "Rekker PeopleOS server listening");
  });

  let shuttingDown = false;
  async function gracefulShutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Initiating graceful server shutdown");

    const forceTimer = setTimeout(() => {
      logger.error("Forced shutdown after graceful timeout");
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    server.close(async (closeErr) => {
      if (closeErr) {
        logger.error({ err: closeErr }, "HTTP server close error");
      }
      try {
        await closeDbPool();
        process.exit(closeErr ? 1 : 0);
      } catch {
        process.exit(1);
      }
    });
  }

  process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
}

startServer().catch((err) => {
  logger.fatal({ err }, "Failed to start Rekker PeopleOS server");
  process.exit(1);
});
