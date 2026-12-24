import type * as ESBUILD_WASM from "esbuild-wasm";
import type * as ESBUILD from "esbuild";
import type { Platform } from "../configs/platform.ts";
import { resolveVersion } from "@bundle/utils/npm-search";

import { PLATFORM_AUTO } from "../configs/platform.ts";
import * as ESBUILD_DENO_WASM from "esbuild-wasm"

/**
 * Version of the esbuild JavaScript host that this package imports.
 *
 * esbuild refuses to start when its host and its WASM binary have different
 * versions. Read it from the host, because a copied number can go stale.
 */
export const defaultVersion: string = ESBUILD_DENO_WASM.version;

/**
 * Determines which esbuild skew to use depending on the platform option supplied, 
 * by default it will choose the most performant esbuild skew, 
 * so on deno and node it will choose the native while on browsers it will choose WASM.
 * 
 * You can specifiy which platform skew you would like, 
 * for example you can choose "deno-wasm" as a skew, where you can run the esbuild but in WASM
 * 
 * @param platform Which platform skew of esbuild should be used
 * @param version Which esbuild version to load
 * @returns esbuild module
 */
export async function getEsbuild(platform: Platform = PLATFORM_AUTO, version?: string | null): Promise<typeof ESBUILD | typeof ESBUILD_WASM> {
  version ??= defaultVersion;

  console.log({
    platform,
    version
  })
  try {

    return ESBUILD_DENO_WASM;
    // switch (platform) {
    //   case "deno-wasm":
    //     return ESBUILD_DENO_WASM;
    //     // return await import(
    //     //   /* @vite-ignore */
    //     //   `https://deno.land/x/esbuild@v${version}/wasm.js`
    //     // );
    // // case "deno":
    // //   return await import(
    // //     /* @vite-ignore */
    // //     `https://deno.land/x/esbuild@v${version}/mod.js`
    // //   );
    //   case "node":
    //     return await import("esbuild");
    //   case "browser":
    //   case "edge":
    //   default:
    //     return await import("esbuild-wasm");
    // }
  } catch (e) {
    throw e;
  }
}

export async function getEsbuildVersion(_version = defaultVersion) {
  return _version !== defaultVersion ?
    // Resolve semver version, e.g. `~0.19`, `latest`, etc...
    await resolveVersion(`esbuild@${_version.replace(/^(v|@)/, "")}`) :
    _version;
}