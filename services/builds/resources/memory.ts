import type { Builds, JobType, ModuleType, OutcomeType, PlanType } from "./builds.ts";
import { getLogger } from "@logtape/logtape";
import { delay } from "@std/async/delay";
import { LruCache } from "@std/cache/lru-cache";

interface EntryType {
  job: JobType;
  /** Present when the build has succeeded. */
  files?: { readonly output: string; readonly modules: readonly ModuleType[] };
  /** Settles when the build ends. It never rejects. */
  ended: Promise<void>;
}

/**
 * {@link Builds} in the memory of one process, for a server or a test.
 *
 * A restart forgets everything, and the next request starts its build again. With several processes, each one runs
 * its own copy of a build.
 */
export class MemoryBuilds implements Builds {
  readonly #execute: (plan: PlanType) => Promise<OutcomeType>;
  readonly #finished: LruCache<string, EntryType>;
  /** Apart from the finished ones, so that a full cache cannot drop a build that still runs. */
  readonly #running = new Map<string, EntryType>();

  constructor(execute: (plan: PlanType) => Promise<OutcomeType>, { capacity = 200 }: { capacity?: number } = {}) {
    this.#execute = execute;
    this.#finished = new LruCache(capacity);
  }

  async run(plan: PlanType, wait: number): Promise<JobType> {
    const saved = this.#find(plan.id);
    const entry = saved && saved.job.state !== "failed" ? saved : this.#start(plan);
    if (entry.job.state !== "running") return entry.job;

    const timer = new AbortController();
    await Promise.race([entry.ended, delay(wait, { signal: timer.signal }).catch(() => {})]);
    timer.abort();
    return entry.job;
  }

  get(id: string): Promise<JobType | undefined> {
    return Promise.resolve(this.#find(id)?.job);
  }

  output(id: string): Promise<string | undefined> {
    return Promise.resolve(this.#find(id)?.files?.output);
  }

  modules(id: string): Promise<readonly ModuleType[] | undefined> {
    return Promise.resolve(this.#find(id)?.files?.modules);
  }

  #find(id: string): EntryType | undefined {
    return this.#running.get(id) ?? this.#finished.get(id);
  }

  #start(plan: PlanType): EntryType {
    const entry: EntryType = { job: { plan, state: "running" }, ended: Promise.resolve() };
    this.#running.set(plan.id, entry);
    entry.ended = this.#finish(entry, plan);
    return entry;
  }

  async #finish(entry: EntryType, plan: PlanType): Promise<void> {
    try {
      const outcome = await this.#execute(plan);
      if (outcome.state === "done") {
        entry.files = outcome;
        entry.job = { plan, state: "done", result: outcome.result };
      } else entry.job = { plan, ...outcome };
    } catch (error) {
      getLogger(["bundlejs", "builds"]).error("Build {id} stopped: {error}", { id: plan.id, error });
      entry.job = { plan, state: "failed", messages: ["The build stopped with an unexpected error."] };
    }
    this.#finished.set(plan.id, entry);
    this.#running.delete(plan.id);
  }
}
