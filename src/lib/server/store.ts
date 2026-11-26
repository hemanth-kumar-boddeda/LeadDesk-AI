import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Where the demo's data lives. Three backends behind one tiny interface:
 *  - Upstash/Vercel Redis over its REST API, when KV_REST_API_URL / UPSTASH_REDIS_REST_URL is set
 *    (hosted deploys: serverless disks are read-only and not shared between requests),
 *  - a JSON file in .data/ on a laptop,
 *  - a JSON file in the OS temp dir on Vercel with no database (works for one instance only).
 */

export interface RawStore {
  read(): Promise<string | null>;
  write(json: string): Promise<void>;
  /** Exclusive access across server instances. Returns the release function. */
  lock(): Promise<() => Promise<void>>;
  readonly kind: "redis" | "file";
}

const KEY = process.env.LEADDESK_DB_KEY ?? "leaddesk:db";
const LOCK_KEY = `${KEY}:lock`;

export function redisConfig(env: Record<string, string | undefined> = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

async function redis<T>(
  cfg: { url: string; token: string },
  args: (string | number)[],
): Promise<T> {
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(8_000),
  });
  const json = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
  if (!res.ok || json.error)
    throw new Error(`Redis ${args[0]} failed: ${json.error ?? res.status}`);
  return json.result as T;
}

export function redisStore(cfg: { url: string; token: string }): RawStore {
  return {
    kind: "redis",
    read: async () => (await redis<string | null>(cfg, ["GET", KEY])) ?? null,
    write: async (json) => void (await redis(cfg, ["SET", KEY, json])),
    async lock() {
      const id = randomUUID();
      const until = Date.now() + 12_000;
      // SET NX with an expiry: a crashed instance can never hold the lock for long.
      while (
        (await redis<string | null>(cfg, ["SET", LOCK_KEY, id, "NX", "PX", 10_000])) !== "OK"
      ) {
        if (Date.now() > until) throw new Error("The database is busy. Please try again.");
        await new Promise((r) => setTimeout(r, 100 + Math.random() * 80));
      }
      return async () => {
        await redis(cfg, [
          "EVAL",
          "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end",
          1,
          LOCK_KEY,
          id,
        ]).catch(() => undefined);
      };
    },
  };
}

export function fileStore(file: string): RawStore {
  return {
    kind: "file",
    async read() {
      try {
        return await readFile(file, "utf8");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
      }
    },
    async write(json) {
      await mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
      await writeFile(tmp, json);
      await rename(tmp, file); // atomic replace
    },
    // one process, and db.ts already serialises writes in-process
    lock: async () => async () => undefined,
  };
}

export function currentStore(): RawStore {
  const cfg = redisConfig();
  if (cfg) return redisStore(cfg);
  const file =
    process.env.LEADDESK_DATA_FILE ??
    (process.env.VERCEL
      ? path.join(os.tmpdir(), "leaddesk.json")
      : path.join(process.cwd(), ".data", "leaddesk.json"));
  return fileStore(file);
}
