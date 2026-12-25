import type { ESBUILD, LocalState } from "../types.ts";
import type { Plugin, PluginBuild } from "../engine/engine.ts";

import { Context, fromContext, withContext } from "../context/context.ts";

import { EXTERNALS_NAMESPACE } from "./external.ts";
import { HttpResolution } from "./http.ts";

import { parsePackageName } from "@bundle/utils/parse-package-name";
import { looksLikeJSRSpec } from "@bundle/utils/jsr-spec";
import { isBareImport } from "@bundle/utils/path";

import { getCDNUrl } from "../utils/cdn-format.ts";

/** Alias Plugin Namespace */
export const ALIAS_NAMESPACE = "alias-globals";

export interface AliasResolutionState<T> extends LocalState<T> {
  build: PluginBuild
}

/**
 * Checks if a package has an alias
 * 
 * @param id The package to find an alias for 
 * @param aliases An object with package as the key and the package alias as the value, e.g. { "fs": "memfs" }
 */
export function isAlias(id: string, aliases = {}) {
  if (
    !isBareImport(id) &&
    !/^#/.test(id) &&
    !looksLikeJSRSpec(id)
  ) return false;

  const aliasKeys = Object.keys(aliases);
  const path = id.replace(/^node\:/, "");
  const pkgDetails = parsePackageName(path);

  return aliasKeys.find((it: string): boolean => {
    return pkgDetails.name === it; // import 'foo' & alias: { 'foo': 'bar@5.0' }
  });
};

/**
 * Resolution algorithm for the esbuild ALIAS plugin 
 * 
 * @param aliases An object with package as the key and the package alias as the value, e.g. { "fs": "memfs" }
 * @param host The default host origin to use if an import doesn't already have one
 * @param logger Console log
 */
export function AliasResolution<T>(StateContext: Context<AliasResolutionState<T>>) {
  const LocalConfig = fromContext("config", StateContext)!;
  const { alias: aliases = {} } = LocalConfig;

  return async function (args: ESBUILD.OnResolveArgs): Promise<ESBUILD.OnResolveResult | undefined> {
    const path = args.path.replace(/^node\:/, "");
    const { path: argPath } = getCDNUrl(path);

    if (isAlias(argPath, aliases)) {
      const pkgDetails = parsePackageName(argPath);
      const aliasPath = aliases[pkgDetails.name];

      // `{ "react": "react@18" }` names its own package. The answer comes back here, and must not start again.
      const isOwn = aliasPath && path !== pkgDetails.name + pkgDetails.path &&
        parsePackageName(getCDNUrl(aliasPath).path, { ignoreError: true }).name === pkgDetails.name;
      if (aliasPath && !isOwn) {
        // `react/jsx-runtime` with `{ "react": "preact/compat" }` is `preact/compat/jsx-runtime`
        return HttpResolution(StateContext)(Object.assign({}, args, {
          path: aliasPath + (/^https?:/u.test(aliasPath) ? "" : pkgDetails.path)
        }));
      }
    }
  };
};

/**
 * Esbuild ALIAS plugin 
 * 
 * @param aliases An object with package as the key and the package alias as the value, e.g. { "fs": "memfs" }
 * @param host The default host origin to use if an import doesn't already have one
 * @param logger Console log
 */
export function AliasPlugin<T>(StateContext: Context<LocalState<T>>): Plugin {
  // Convert CDN values to URL origins
  const LocalConfig = fromContext("config", StateContext)!;

  return {
    name: ALIAS_NAMESPACE,
    setup(build) {
      const ctx = withContext({ build: Context.opaque(build) }, StateContext);
      
      // We want to intercept all import paths inside downloaded
      // files and resolve them against the original URL. All of these
      // files will be in the "http-url" namespace. Make sure to keep
      // the newly resolved URL in the "http-url" namespace so imports
      // inside it will also be resolved as URLs recursively.
      build.onResolve({ filter: /.*/ }, AliasResolution(ctx));
      build.onResolve({ filter: /.*/, namespace: ALIAS_NAMESPACE }, AliasResolution(ctx));
    },
  };
};