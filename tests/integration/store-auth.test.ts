import { afterEach, describe, expect, it, vi } from "vitest";
import { checkBasicAuth } from "@/lib/auth";
import { redisConfig, redisStore } from "@/lib/server/store";

const basic = (u: string, p: string) => `Basic ${btoa(`${u}:${p}`)}`;

describe("checkBasicAuth", () => {
  it("accepts the right password with any username", () => {
    expect(checkBasicAuth(basic("me", "s3cret"), "s3cret")).toBe(true);
    expect(checkBasicAuth(basic("", "s3cret"), "s3cret")).toBe(true);
  });
  it("rejects wrong, missing and malformed credentials", () => {
    expect(checkBasicAuth(basic("me", "nope"), "s3cret")).toBe(false);
    expect(checkBasicAuth(null, "s3cret")).toBe(false);
    expect(checkBasicAuth("Basic !!!", "s3cret")).toBe(false);
    expect(checkBasicAuth(basic("me", "s3cret"), "")).toBe(false);
  });
});

describe("redis store", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads Vercel KV or Upstash variable names", () => {
    expect(redisConfig({ KV_REST_API_URL: "u", KV_REST_API_TOKEN: "t" })).toEqual({
      url: "u",
      token: "t",
    });
    expect(redisConfig({ UPSTASH_REDIS_REST_URL: "u2", UPSTASH_REDIS_REST_TOKEN: "t2" })).toEqual({
      url: "u2",
      token: "t2",
    });
    expect(redisConfig({})).toBeNull();
  });

  it("round-trips data and takes then releases the lock", async () => {
    const sent: unknown[][] = [];
    const results: Record<string, unknown> = { GET: '{"a":1}', SET: "OK", EVAL: 1 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: { body: string }) => {
        const cmd = JSON.parse(init.body) as unknown[];
        sent.push(cmd);
        return new Response(JSON.stringify({ result: results[cmd[0] as string] }));
      }),
    );
    const s = redisStore({ url: "https://r.example", token: "t" });
    expect(await s.read()).toBe('{"a":1}');
    await s.write("{}");
    const release = await s.lock();
    await release();
    expect(sent.map((c) => c[0])).toEqual(["GET", "SET", "SET", "EVAL"]);
    expect(sent[2]).toContain("NX");
  });
});
