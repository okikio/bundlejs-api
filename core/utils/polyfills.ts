/**
 * npm packages that replace the built-in modules of Node.
 *
 * These really work without Node. Each other module comes from unenv, which has the right exports, and says "not
 * implemented" for a function that a browser cannot have, such as `spawn`.
 *
 * A slash at the end means the npm package, because some have the name of a built-in module.
 */
const PACKAGES: Readonly<Record<string, string>> = {
  assert: "assert/",
  buffer: "buffer/",
  constants: "constants-browserify",
  crypto: "crypto-browserify",
  domain: "domain-browser",
  events: "events/",
  fs: "memfs",
  http: "stream-http",
  https: "https-browserify",
  os: "os-browserify",
  path: "path-browserify",
  "path/posix": "path-browserify",
  process: "process/browser.js",
  punycode: "punycode/",
  querystring: "querystring-es3",
  stream: "stream-browserify",
  string_decoder: "string_decoder/",
  sys: "util/",
  timers: "timers-browserify",
  tty: "tty-browserify",
  url: "url/",
  util: "util/",
  vm: "vm-browserify",
  zlib: "browserify-zlib",
};

/** Modules that are one property of another module. */
const PROPERTIES: Readonly<Record<string, readonly [module: string, property: string]>> = {
  "assert/strict": ["assert", "strict"],
  "fs/promises": ["fs", "promises"],
};

/** The 2.x versions have no stable release yet. Cloudflare uses them in Wrangler. */
const UNENV = "unenv@2.0.0-rc.25/node/";

/** Only a runtime can have these. */
const ABSENT = /^(?:test|sea)(?:\/|$)/u;

export const toPolyfill = (builtin: string): string | undefined => PACKAGES[builtin] ?? (ABSENT.test(builtin) ? undefined : UNENV + builtin);
export const toProperty = (builtin: string) => PROPERTIES[builtin];
