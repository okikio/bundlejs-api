import type { BundleCoordinator } from "./durable-objects/bundle-coordinator.ts";

export type Env = {
  /** Secret for administrator routes. Set it with `wrangler secret put ADMIN_TOKEN`. Without it they stay closed. */
  ADMIN_TOKEN?: string;
  /** How long a `/v1` request waits for its build, in milliseconds. */
  BUILD_WAIT_MS?: string;
  ASSETS: Fetcher;
  BUNDLE_ARTIFACTS?: R2Bucket;
  BUNDLE_CACHE: KVNamespace;
  BUNDLE_COORDINATOR: DurableObjectNamespace<BundleCoordinator>;
};