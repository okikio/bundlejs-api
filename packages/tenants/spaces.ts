import { getLogger } from "@logtape/logtape";

/** Everything that works for one tenant. */
export interface Space extends AsyncDisposable {
  fetch(request: Request): Response | Promise<Response>;
}

export interface Spaces extends AsyncDisposable {
  /** Use the space of a tenant. It opens on first use, and it cannot close before `run` ends. */
  use<Result>(tenant: string, run: (space: Space) => Result | Promise<Result>): Promise<Result>;
  /**
   * Close the space of a tenant, after its last request. The next request opens a new one.
   *
   * For a tenant that changed its registries, so that an old token stops at once.
   */
  close(tenant: string): Promise<void>;
}

export interface SpacesOptions {
  /** Open the space of one tenant. Give it nothing that another space can change. */
  readonly open: (tenant: string) => Space | Promise<Space>;
  /** Spaces that stay open without a request. The one that was not used for the longest time closes first. */
  readonly idle?: number;
}

interface EntryType {
  readonly space: Promise<Space>;
  users: number;
  /** Settles when the last user leaves. Present after somebody asked to close it. */
  empty?: PromiseWithResolvers<void>;
}

/**
 * Keep one {@link Space} for each tenant.
 *
 * The rule of this product is that tenants share nothing. A check in each handler can be forgotten. Here a handler gets the
 * cache and the builds of one tenant, and has no way to ask for others.
 *
 * @example
 * ```ts
 * await using spaces = createSpaces({ open: (tenant) => openBuilds(tenant) });
 * const response = await spaces.use("team_1", (space) => space.fetch(request));
 * ```
 */
export function createSpaces({ open, idle = 100 }: SpacesOptions): Spaces {
  // A Map keeps its order, so the first one is the one that waited the longest
  const entries = new Map<string, EntryType>();
  let closed = false;

  async function close(tenant: string): Promise<void> {
    const entry = entries.get(tenant);
    if (!entry) return;
    // First, so that a new request opens a new space and does not join this one
    entries.delete(tenant);
    if (entry.users > 0) await (entry.empty ??= Promise.withResolvers()).promise;
    // A space that never opened has nothing to close
    const space = await entry.space.catch(() => undefined);
    await space?.[Symbol.asyncDispose]();
  }

  async function trim(): Promise<void> {
    const unused = [...entries].filter(([, { users }]) => users === 0).map(([tenant]) => tenant);
    const results = await Promise.allSettled(unused.slice(0, Math.max(0, unused.length - idle)).map(close));
    // The caller is another tenant, and its answer is good
    for (const result of results) if (result.status === "rejected") getLogger(["bundlejs", "tenants"]).error("A space did not close: {error}", { error: result.reason });
  }

  return {
    async use(tenant, run) {
      if (closed) throw new Error("The spaces are closed.");
      let entry = entries.get(tenant);
      if (!entry) entry = { space: Promise.resolve().then(() => open(tenant)), users: 0 };
      // Again, to move it to the end
      entries.delete(tenant);
      entries.set(tenant, entry);
      entry.users++;
      try {
        return await run(await entry.space);
      } catch (error) {
        // The next request tries again, for example after the database is back
        const failed = await entry.space.then(() => false, () => true);
        if (failed && entries.get(tenant) === entry) entries.delete(tenant);
        throw error;
      } finally {
        entry.users--;
        if (entry.users === 0) entry.empty?.resolve();
        await trim();
      }
    },
    close,
    async [Symbol.asyncDispose]() {
      closed = true;
      await Promise.all([...entries.keys()].map(close));
    },
  };
}
