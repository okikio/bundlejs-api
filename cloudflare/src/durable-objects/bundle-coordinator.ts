import type { JobType, ModuleType, PlanType } from "@bundle/api/builds";
import type { Env } from "../types.ts";

import { DurableObject } from "cloudflare:workers";
import { run } from "@bundle/api/builds/run";
import { compressionModules } from "../compression.ts";
import { engine } from "../engine.ts";

/** Time that a finished build stays saved, in milliseconds. */
const LIFETIME = 7 * 24 * 60 * 60 * 1000;

/** Largest part of a file in one storage entry, in bytes. An entry can have 2 MB. */
const PART = 1024 * 1024;

/** Files of a build. The name is the start of their storage keys. */
type FileType = "output" | "modules";

/**
 * Runs one build and saves it. The name of the object is the ID of the build.
 *
 * Cloudflare sends every request for an ID to the same object, so equal
 * requests anywhere in the world share one build. A request can end before the
 * build does, and Cloudflare then stops its work after 30 seconds. An alarm can
 * run for 15 minutes without any request, so the alarm owns the build and
 * requests only wait for it. When the object restarts, the alarm runs again.
 */
export class BundleCoordinator extends DurableObject<Env> {
  /** The build that runs in this object, for the alarm and for each request that waits. */
  #build?: Promise<JobType>;

  /** Start the build or join it. See `Builds.run`. */
  async run(plan: PlanType, wait: number): Promise<JobType> {
    const saved = await this.get();
    if (saved?.state === "done") return saved;

    const running: JobType = { plan, state: "running" };
    if (saved?.state !== "running") {
      await this.ctx.storage.put("job", running);
      await this.ctx.storage.setAlarm(Date.now());
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<JobType>((resolve) => timer = setTimeout(resolve, wait, running));
    try {
      return await Promise.race([this.#join(plan), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  get(): Promise<JobType | undefined> {
    return this.ctx.storage.get<JobType>("job");
  }

  output(): Promise<string | undefined> {
    return this.#read("output");
  }

  async modules(): Promise<ModuleType[] | undefined> {
    const text = await this.#read("modules");
    return text === undefined ? undefined : JSON.parse(text);
  }

  async delete(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  /** Keep the object alive until the build ends, or remove a build that is too old. */
  override async alarm(): Promise<void> {
    const saved = await this.get();
    if (saved?.state === "running") await this.#join(saved.plan);
    else await this.delete();
  }

  async #read(file: FileType): Promise<string | undefined> {
    if ((await this.get())?.state !== "done") return;
    const parts = await this.ctx.storage.list<Uint8Array<ArrayBuffer>>({ prefix: `${file}:` });
    return await new Blob([...parts.values()]).text();
  }

  #join(plan: PlanType): Promise<JobType> {
    return this.#build ??= this.#execute(plan).finally(() => this.#build = undefined);
  }

  async #execute(plan: PlanType): Promise<JobType> {
    let job: JobType;
    let files = {};
    try {
      const outcome = await run(plan, { engine, compressors: compressionModules });
      if (outcome.state === "done") files = { ...split("output", outcome.output), ...split("modules", JSON.stringify(outcome.modules)) };
      job = outcome.state === "done" ? { plan, state: "done", result: outcome.result } : { plan, ...outcome };
    } catch (error) {
      console.error("build-error:", plan.id, error);
      job = { plan, state: "failed", messages: ["The build stopped with an unexpected error."] };
    }

    // One `put` writes everything or nothing, so a finished job always has its files.
    await this.ctx.storage.put({ job, ...files });
    await this.ctx.storage.setAlarm(Date.now() + LIFETIME);
    return job;
  }
}

/** Cut a file into parts. Their names sort in the order of the file. */
function split(file: FileType, text: string): Record<string, Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  const count = Math.ceil(bytes.length / PART);
  return Object.fromEntries(Array.from({ length: count }, (_, i) => [`${file}:${String(i).padStart(4, "0")}`, bytes.slice(i * PART, (i + 1) * PART)]));
}
