/** Origin of the fake Upstash server. `.invalid` never resolves, so a missed route cannot reach a real host. */
export const REDIS_ORIGIN = "https://redis.invalid";

type CommandType = [name: string, ...args: string[]];

/**
 * In-memory Upstash server with only the commands that `edge/mod.ts` sends.
 *
 * It keeps values between requests, so the baseline also covers replies that
 * come from the store. An unknown command throws instead of returning `null`,
 * because `null` means "not cached" and would hide the missing command.
 */
export class RedisServer {
  readonly #values = new Map<string, string>();
  readonly #hashes = new Map<string, Map<string, string>>();

  /** Answer one Upstash REST request. The client sends a command, or a list of them, as JSON. */
  async fetch(request: Request): Promise<Response> {
    const body = await request.json() as CommandType | CommandType[];
    const batch = Array.isArray(body[0]);
    const results = (batch ? body as CommandType[] : [body as CommandType]).map((command) => ({ result: this.#run(command) }));
    return Response.json(batch ? results : results[0]);
  }

  #run([name, key, ...args]: CommandType): string | number | null {
    switch (name.toLowerCase()) {
      case "get":
        return this.#values.get(key) ?? null;
      case "set":
        this.#values.set(key, args[0]);
        return "OK";
      case "hget":
        return this.#hashes.get(key)?.get(args[0]) ?? null;
      case "hset": {
        const hash = this.#hashes.get(key) ?? new Map<string, string>();
        for (let i = 0; i < args.length; i += 2) hash.set(args[i], args[i + 1]);
        this.#hashes.set(key, hash);
        return args.length / 2;
      }
      case "del":
        return [key, ...args].filter((entry) => {
          const value = this.#values.delete(entry);
          const hash = this.#hashes.delete(entry);
          return value || hash;
        }).length;
      case "flushdb":
      case "flushall":
        this.#values.clear();
        this.#hashes.clear();
        return "OK";
      default:
        throw new Error(`The fake Redis server has no "${name}" command.`);
    }
  }
}
