import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

export type PeopleOsDb = ReturnType<typeof drizzle<typeof schema>>;

let _pool: pg.Pool | null = null;
let _pglite: PGlite | null = null;
let _db: PeopleOsDb | null = null;

function isPgliteDevUrl(url: string | undefined): url is string {
  return Boolean(
    url &&
      /^pglite:\/\//i.test(url.trim()) &&
      process.env.NODE_ENV !== "production",
  );
}

function findWorkspaceRoot(startDir: string): string {
  let cursor = path.resolve(startDir);
  for (let i = 0; i < 6; i += 1) {
    if (fs.existsSync(path.join(cursor, "pnpm-workspace.yaml"))) {
      return cursor;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return process.cwd();
}

function resolvePgliteDataDir(url: string): string | undefined {
  const rawPath = url.trim().slice("pglite://".length).trim();
  if (!rawPath || rawPath === "memory" || rawPath === ":memory:") {
    return undefined;
  }
  const absDir = path.isAbsolute(rawPath)
    ? rawPath
    : path.resolve(findWorkspaceRoot(process.cwd()), rawPath);
  fs.mkdirSync(absDir, { recursive: true });
  return absDir;
}

function ensurePool(): pg.Pool {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL must be set to execute database operations.");
  }
  if (/^pglite:\/\//i.test(url.trim())) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("pglite:// DATABASE_URL is forbidden in production.");
    }
    if (!_pglite) {
      const dir = resolvePgliteDataDir(url);
      _pglite = dir ? new PGlite(dir) : new PGlite();
    }
    const client = _pglite;
    const compatPool = {
      query: async (sql: string, params?: unknown[]) => client.query(sql, params),
      exec: async (sql: string) => client.exec(sql),
      end: async () => {
        await client.close();
      },
    };
    return compatPool as unknown as pg.Pool;
  }

  if (!_pool) {
    _pool = new Pool({
      connectionString: url,
      max: Number(process.env.PG_POOL_MAX ?? 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }
  return _pool;
}

function createDbInstance(): PeopleOsDb {
  const url = process.env.DATABASE_URL;
  if (isPgliteDevUrl(url)) {
    if (!_pglite) {
      const dir = resolvePgliteDataDir(url);
      _pglite = dir ? new PGlite(dir) : new PGlite();
    }
    return drizzlePglite(_pglite, { schema }) as unknown as PeopleOsDb;
  }
  return drizzle(ensurePool(), { schema });
}

export const pool: pg.Pool = process.env.DATABASE_URL
  ? ensurePool()
  : (new Proxy({} as pg.Pool, {
      get(_target, prop) {
        const instance = ensurePool();
        const value = (instance as unknown as Record<string | symbol, unknown>)[prop];
        return typeof value === "function" ? value.bind(instance) : value;
      },
    }));

export const db: PeopleOsDb = process.env.DATABASE_URL
  ? (_db ??= createDbInstance())
  : (new Proxy({} as PeopleOsDb, {
      get(_target, prop) {
        if (!_db) {
          _db = createDbInstance();
        }
        const value = (_db as unknown as Record<string | symbol, unknown>)[prop];
        return typeof value === "function" ? value.bind(_db) : value;
      },
    }));

export async function closeDbPool(): Promise<void> {
  if (_pglite) {
    const activeLite = _pglite;
    _pglite = null;
    _db = null;
    await activeLite.close();
  }
  if (_pool) {
    const active = _pool;
    _pool = null;
    _db = null;
    await active.end();
  }
}

export async function checkDbHealth(timeoutMs: number = 2000): Promise<{
  configured: boolean;
  connected: boolean;
  latencyMs?: number;
  error?: string;
}> {
  if (!process.env.DATABASE_URL) {
    return { configured: false, connected: false };
  }
  const started = Date.now();
  try {
    const activePool = ensurePool();
    await Promise.race([
      activePool.query("SELECT 1"),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Database health check timed out")), timeoutMs),
      ),
    ]);
    return { configured: true, connected: true, latencyMs: Date.now() - started };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : "Database unreachable",
    };
  }
}

export { PGlite } from "@electric-sql/pglite";
export * from "./schema";
