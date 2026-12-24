import * as endpoint from "@okikio/server/endpoint";
import { now, view } from "./contracts.ts";

export const Analysis = endpoint.get({
  id: "legacy.analysis",
  path: "/analysis",
  summary: "What the bundle consists of",
  description: now.analysis,
  ...view,
});

export const Analyze = endpoint.get({
  id: "legacy.analyze",
  path: "/analyze",
  summary: "The same as `/analysis`",
  description: now.analysis,
  ...view,
});
