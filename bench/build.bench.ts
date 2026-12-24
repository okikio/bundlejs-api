/**
 * How long does a build take, and what does each engine download?
 *
 * Decision: which engine and which package source should `/v1` use by default.
 *
 * - **Timed:** one complete build with an empty package cache, as the first
 *   request for a package. The engine has already started. Files come from
 *   memory, so there is no network delay.
 * - **Engines:** esbuild is the WASM build that production uses. rolldown is
 *   the native build, so its time is not the time that a Worker would need.
 *   Requests and sizes are the same for both builds of rolldown.
 */
import { configureSync } from "@logtape/logtape";
import { bench, do_not_optimize, group, run } from "mitata";
import * as rolldown from "rolldown";

import { build, type Engine, Esbuild, setFile, useFileSystem } from "@bundle/core";
import { Rolldown } from "@bundle/core/engine/rolldown";
import { clearCache } from "@bundle/utils/fetch-and-cache";
import { compress } from "@bundle/compress";
import { Replay } from "./replay.ts";

/** A package, and a check that its bundle works. The check does not use the other engine. */
interface WorkloadType {
  name: string;
  source: string;
  // deno-lint-ignore no-explicit-any
  works: (exports: any) => boolean;
}

const WORKLOADS: WorkloadType[] = [
  { name: "clsx, one small file", source: `export * from "clsx@2.1.1";`, works: ({ clsx }) => clsx("a", { b: 1, c: 0 }) === "a b" },
  { name: "lodash-es, one export of 644 files", source: `export { chunk } from "lodash-es@4.17.21";`, works: ({ chunk }) => JSON.stringify(chunk([1, 2, 3], 2)) === "[[1,2],[3]]" },
  { name: "date-fns, all of 300 files", source: `export * from "date-fns@4.1.0";`, works: ({ addDays, formatISO }) => formatISO(addDays(new Date(2024, 1, 28), 2), { representation: "date" }) === "2024-03-01" },
  { name: "react, CommonJS", source: `export { createElement } from "react@19.2.0";`, works: ({ createElement }) => createElement("b", { id: "x" }).props.id === "x" },
  { name: "three, one large file", source: `export * from "three@0.180.0";`, works: ({ Vector3 }) => new Vector3(3, 4, 0).length() === 5 },
];
const SOURCES = ["unpkg", "npm.registry"];

// Records from the packages would go to the console inside the timed code.
configureSync({ sinks: {}, loggers: [{ category: ["logtape", "meta"], sinks: [] }] });
const { log } = console;
for (const method of ["log", "info", "warn", "debug", "time"] as const) console[method] = () => {};

using network = new Replay();
await using esbuild = new Esbuild();
const engines: Engine[] = [esbuild, new Rolldown(rolldown)];

/** Build a workload from an empty cache. */
async function measure(engine: Engine, { source }: WorkloadType, cdn: string): Promise<Uint8Array> {
  await clearCache();
  const files = await useFileSystem();
  await setFile(files, "/index.ts", source);
  await using result = await build({ entryPoints: ["/index.ts"], cdn, esbuild: { logLevel: "silent" } }, { engine, files });
  return result.contents[0].contents;
}

interface RowType {
  workload: WorkloadType;
  cdn: string;
  engine: Engine;
  requests: number;
  gzip: number;
}

/** Benchmarks to run. Each one passed its check, so no time belongs to a wrong bundle. */
const rows: RowType[] = [];
for (const workload of WORKLOADS) {
  for (const cdn of SOURCES) {
    for (const engine of engines) {
      network.reset();
      const output = await measure(engine, workload, cdn);
      const { requests } = network;

      const code = `data:text/javascript;base64,${output.toBase64()}`;
      if (!workload.works(await import(code))) throw new Error(`${engine.name} made a bundle of ${workload.name} that does not work`);
      const { rawCompressedSize } = await compress([output], { type: "gzip" });
      rows.push({ workload, cdn, engine, requests, gzip: rawCompressedSize });
    }
  }
}

log("| Workload | Source | Engine | Requests | gzip bytes |\n|---|---|---|---|---|");
for (const { workload, cdn, engine, requests, gzip } of rows) log(`| ${workload.name} | ${cdn} | ${engine.name} ${engine.version} | ${requests} | ${gzip} |`);

console.log = log;
for (const workload of WORKLOADS) {
  group(workload.name, () => {
    for (const { cdn, engine } of rows.filter((row) => row.workload === workload)) {
      bench(`${engine.name}, ${cdn}`, async () => do_not_optimize(await measure(engine, workload, cdn)));
    }
  });
}
await run();
Deno.exit(0);
