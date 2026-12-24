/**
 * Turn packages or source code into one file, and measure it.
 *
 * ```text
 * POST /v1/builds              create   start a build
 * GET  /v1/builds?q=react      link     the same, as a link
 * GET  /v1/builds/:id          inspect  its state and sizes
 * GET  /v1/builds/:id/output   output   the JavaScript
 * GET  /v1/builds/:id/modules  modules  what the JavaScript consists of
 * ```
 */
import * as gateway from "@okikio/server/gateway";
import * as service from "@okikio/server/service";
import { Create } from "./create.definition.ts";
import { Inspect } from "./inspect.definition.ts";
import { Link } from "./link.definition.ts";
import { List } from "./modules.definition.ts";
import { Download } from "./output.definition.ts";

export const Definition = service.define({
  id: "builds",
  path: "/v1/builds",
  endpoints: [Create, Link, Inspect, Download, List],
});

/** `.internal` never resolves in DNS, so a request cannot leave by accident. The host decides what answers. */
export const Mount = gateway.mount(Definition, { origin: "https://builds.internal" });

/** Room for one million characters of source, also when JSON escapes many of them. */
export const Policy = gateway.policy({ id: "builds-body-limit", endpoints: [Create], bodyLimit: 4 * 1024 * 1024 });

export * from "./contracts.ts";
export { Create, RequestSchema } from "./create.definition.ts";
export { Inspect, Status, StatusSchema } from "./inspect.definition.ts";
export { Link, link, LinkSchema } from "./link.definition.ts";
export { List, Modules, ModulesSchema } from "./modules.definition.ts";
export { Download, Output } from "./output.definition.ts";
