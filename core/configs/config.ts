import type { BuildConfig } from "../types.ts";
import type { TransformConfig } from "../transform.ts";

import { BUILD_CONFIG } from "../build.ts";
import { TRANSFORM_CONFIG } from "../transform.ts";

import { RUNTIMES } from "../utils/runtimes.ts";
import { deepMerge } from "@bundle/utils/deep-object";

/**
 * Creates the config needed for the transform, build, and context functions
 * @param type The type of config needed
 * @param opts The option(s) to use to create the config
 * @returns An object representing the configuration for that type of function
 */
export function createConfig<T extends "build", O extends BuildConfig>(type: T, opts?: O): BuildConfig;
export function createConfig<T extends "transform", O extends TransformConfig>(type: T, opts?: O): TransformConfig;
export function createConfig<T extends "context", O extends BuildConfig>(type: T, opts?: O): BuildConfig;
export function createConfig<T extends "transform" | "build" | "context", O extends TransformConfig | BuildConfig>(type: T, opts?: O) {
  if (type === "transform") {
    return deepMerge<TransformConfig>(structuredClone(TRANSFORM_CONFIG), opts as TransformConfig, { arrays: "replace" });
  } else {
    const config = withoutUndefined(opts as BuildConfig);
    return deepMerge<BuildConfig>(deepMerge(structuredClone(BUILD_CONFIG), toRuntime(config)), config, { arrays: "replace" });
  }
}

/** What the runtime decides. The caller can still replace each part. */
function toRuntime({ runtime }: BuildConfig): BuildConfig {
  if (!runtime) return {};
  const { platform, ...resolve } = RUNTIMES[runtime].resolve;
  const { cdn, ...defaults } = RUNTIMES[runtime].defaults ?? {};
  return { ...cdn ? { cdn } : {}, resolve, esbuild: { platform, ...defaults } };
}

/** An option that is `undefined` means the default, so it must not replace one. */
function withoutUndefined({ esbuild, ...options }: BuildConfig = {}): BuildConfig {
  const defined = <Value extends object>(value: Value) =>
    Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as Value;
  return { ...defined(options), ...esbuild ? { esbuild: defined(esbuild) } : {} };
}
