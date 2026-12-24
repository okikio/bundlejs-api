import { getLogger } from "@logtape/logtape";
import { delay } from "@std/async/delay";
import { LruCache } from "@std/cache/lru-cache";

import type { ModuleType } from "../contract/schemas.ts";
import type { Builds, JobType, PlanType } from "./builds.ts";
import type { OutcomeType } from "./run.ts";

/** Finished builds that stay in memory. */
const CAPACITY = 200;

interface EntryType {
  job: JobType;
  /** Present when the build has succeeded. */
  files?: { output: string; modules: readonly ModuleType[] };
  /** Settles when the build ends. It never rejects. */
  ended: Promise<void>;
}

/**
 * {@link Builds} in the memory of one process, for a server or a test.
 *
 * A restart forgets everything. The next request then starts its build again.
 * With several processes, each one runs its own copy of a build.
 */
export class MemoryBuilds implements Builds {
  readonly #execute: (plan: PlanType) => Promise<OutcomeType>;
  readonly #entries = new LruCache<string, EntryType>(CAPACITY);
  /** Apart from the finished ones, so that a full cache cannot drop a build that still runs. */
  readonly #running = new Map<string, EntryType>();

  constructor(execute: (plan: PlanType) => Promise<OutcomeType>) {
    this.#execute = execute;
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

  delete(id: string): Promise<void> {
    this.#entries.delete(id);
    return Promise.resolve();
  }

  #find(id: string): EntryType | undefined {
    return this.#running.get(id) ?? this.#entries.get(id);
  }

  #start(plan: PlanType): EntryType {
    const entry: EntryType = { job: { plan, state: "running" }, ended: Promise.resolve() };
    this.#running.set(plan.id, entry);
    entry.ended = this.#finish(entry);
    return entry;
  }

  async #finish(entry: EntryType): Promise<void> {
    const { plan } = entry.job;
    try {
      const outcome = await this.#execute(plan);
      if (outcome.state === "done") entry.files = outcome;
      entry.job = outcome.state === "done" ? { plan, state: "done", result: outcome.result } : { plan, ...outcome };
    } catch (error) {
      getLogger(["bundlejs", "builds"]).error("Build {id} stopped with an unexpected error: {error}", { id: plan.id, error });
      entry.job = { plan, state: "failed", messages: ["The build stopped with an unexpected error."] };
    }
    this.#entries.set(plan.id, entry);
    this.#running.delete(plan.id);
  }
}
