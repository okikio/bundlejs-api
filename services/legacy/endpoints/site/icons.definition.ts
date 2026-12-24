import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";

export const Icon = response.redirect(302, { id: "legacy.icon", description: "The icon on bundlejs.com." });
const icon = { responses: [Icon], internal: true } as const;

export const Favicon = endpoint.get({ id: "legacy.favicon", path: "/favicon.ico", ...icon });
export const TouchIcon = endpoint.get({ id: "legacy.touch-icon", path: "/apple-touch-icon.png", ...icon });
export const TouchIconPrecomposed = endpoint.get({
  id: "legacy.touch-icon-precomposed",
  path: "/apple-touch-icon-precomposed.png",
  ...icon,
});
