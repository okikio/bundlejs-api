/** Files that browsers, crawlers and the ChatGPT plugin ask for. Not part of the API, so OpenAPI leaves them out. */
import * as gateway from "@okikio/server/gateway";
import * as service from "@okikio/server/service";
import { Favicon, TouchIcon, TouchIconPrecomposed } from "./icons.definition.ts";
import { Llms, Robots, Worker } from "./refuse.definition.ts";
import { WellKnown } from "./well-known.definition.ts";

const endpoints = [Favicon, TouchIcon, TouchIconPrecomposed, Worker, Robots, Llms, WellKnown] as const;

export const Definition = service.define({ id: "legacy.site", path: "/", endpoints });
export const Mount = gateway.mount(Definition, { origin: "https://legacy.internal", internal: endpoints });

export { Favicon, Icon, TouchIcon, TouchIconPrecomposed } from "./icons.definition.ts";
export { Llms, No, Robots, Worker } from "./refuse.definition.ts";
export { WellKnown } from "./well-known.definition.ts";
