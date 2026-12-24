import type * as schema from "@okikio/schema";
import type { StatusSchema } from "./inspect.definition.ts";
import type { JobType } from "#/resources/builds.ts";

/** What a client sees of a build. The source and the plan stay inside. */
export function status(job: JobType): schema.Output<typeof StatusSchema> {
  const { id, engine, packages } = job.plan;
  const self = `/v1/builds/${id}`;
  const about = {
    id,
    engine: { ...engine },
    packages: [...packages],
    links: {
      self,
      output: `${self}/output`,
      modules: `${self}/modules`,
      warnings: `${self}/warnings`,
      analysis: `${self}/analysis`,
      metafile: `${self}/metafile`,
      source: `${self}/source`,
    },
  };
  if (job.state === "running") return { ...about, state: "running" };
  if (job.state === "failed") return { ...about, state: "failed", messages: [...job.messages] };
  const { size, files, install, duration, warnings } = job.result;
  return { ...about, state: "done", size: { ...size }, files: [...files], install: { bytes: install.bytes, packages: [...install.packages] }, duration, warnings };
}
