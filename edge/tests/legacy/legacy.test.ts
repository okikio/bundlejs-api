/**
 * Compares today's public URLs with a saved baseline.
 *
 * Run `deno task test:legacy` to compare. Run `deno task record:legacy` to
 * fetch the packages again and write a new baseline. Review the diff of
 * `expected.json` in that case: each changed line is a change that clients see.
 */
import { afterAll, beforeAll, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";

import { clearCache } from "@bundle/utils/fetch-and-cache";
import { unescape } from "@bundle/utils/html";
import { CASES } from "./cases.ts";
import { Network } from "./network.ts";
import { REDIS_ORIGIN, RedisServer } from "./redis.ts";

/** The parts of a response that a client can rely on. */
interface SummaryType {
  request: string;
  status: number;
  headers: Record<string, string>;
  /** Parsed JSON or short text. Long bodies are a digest, so the baseline stays readable. */
  body: unknown;
}

const HEADERS = ["access-control-allow-origin", "access-control-allow-methods", "cache-control", "content-type", "location"];

/** Longest text that the baseline stores as it is. */
const MAX_TEXT_LENGTH = 400;

const expectedFile = new URL("./expected.json", import.meta.url);
const networkFile = new URL("./network.json", import.meta.url);
const record = Deno.env.get("BASELINE") === "record";

describe("legacy URLs", () => {
  const actual: SummaryType[] = [];
  const originalFetch = globalThis.fetch;
  let expected: SummaryType[] = [];
  let handler: { fetch(request: Request): Promise<Response> };
  let network: Network;

  beforeAll(async () => {
    // The handler creates its Redis client from the environment on the first request.
    Deno.env.set("UPSTASH_URL", REDIS_ORIGIN);
    Deno.env.set("UPSTASH_TOKEN", "test");

    const redis = new RedisServer();
    network = await Network.open(networkFile, { record, origin: originalFetch });

    // The handler and its Redis client call the global `fetch`. There is no way to pass one in yet.
    globalThis.fetch = (input, init) => {
      const request = new Request(input, init);
      return request.url.startsWith(REDIS_ORIGIN) ? redis.fetch(request) : network.fetch(request);
    };

    // Deno keeps the Cache API on disk. An entry from an earlier run would hide a missing reply.
    await clearCache();
    if (!record) expected = JSON.parse(await Deno.readTextFile(expectedFile));
    handler = (await import("../../mod.ts")).default;
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    if (!record) return;
    await network.save();
    await Deno.writeTextFile(expectedFile, JSON.stringify(actual, null, 2) + "\n");
  });

  for (const [index, path] of CASES.entries()) {
    it(`${index + 1}. GET ${decodeURIComponent(path)}`, async () => {
      const response = await handler.fetch(new Request(`https://deno.bundlejs.com${path}`));
      const summary = await summarize(path, response);
      actual.push(summary);
      if (!record) expect(summary).toEqual(expected[index]);
    });
  }
});

/** Reduce a response to its stable parts. */
async function summarize(request: string, response: Response): Promise<SummaryType> {
  const headers = Object.fromEntries(HEADERS.flatMap((name) => {
    const value = response.headers.get(name);
    return value === null ? [] : [[name, value]];
  }));
  const bytes = new Uint8Array(await response.arrayBuffer());
  const type = headers["content-type"] ?? "";
  return { request, status: response.status, headers, body: await reduce(bytes, type) };
}

/** Choose the most readable form that still shows a change. */
async function reduce(bytes: Uint8Array<ArrayBuffer>, type: string): Promise<unknown> {
  if (type.includes("json")) return stable(JSON.parse(new TextDecoder().decode(bytes)));
  if (type.includes("html")) return visibleText(new TextDecoder().decode(bytes));
  return await digest(bytes, type);
}

/** Reduce an error or analysis page to the lines that a person reads. */
function visibleText(html: string): string[] {
  const text = html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, "");
  return unescape(text).split("\n").map((line) => line.trimEnd()).filter(Boolean);
}

/** Remove build times, which differ on each run. */
function stable(value: Record<string, unknown>): Record<string, unknown> {
  const { time: _time, rawTime: _rawTime, ...rest } = value;
  return rest;
}

/** Keep short text. Replace the rest with its size and hash. */
async function digest(bytes: Uint8Array<ArrayBuffer>, type: string): Promise<unknown> {
  if (!type.startsWith("image/png") && bytes.length <= MAX_TEXT_LENGTH) return new TextDecoder().decode(bytes);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return { bytes: bytes.length, sha256: hash.toHex() };
}
