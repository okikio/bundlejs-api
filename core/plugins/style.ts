import type { Context } from "../context/context.ts";
import type { Plugin } from "../engine/engine.ts";
import type { LocalState } from "../types.ts";
import { fromContext } from "../context/context.ts";
import { getFile } from "../utils/filesystem.ts";
import { determineExtension, HTTP_NAMESPACE } from "./http.ts";

/** Files that CSS uses as a URL. They are apart from other files, because the same SVG is text for JavaScript. */
export const URL_NAMESPACE = "css-url";

/** A scheme such as `data:`, or a reference inside the same document. */
const ABSOLUTE = /^(?:[a-z][\w+.-]*:|#)/iu;

/**
 * Resolve `url()` and `@import` with the rules of CSS.
 *
 * `url(fonts/a.woff2)` is a file beside the CSS file. JavaScript would read it as the package `fonts`, and the other
 * plugins do so too. A name that is not a file can still be a package, as in every bundler: `@import "normalize.css"`.
 */
export function StylePlugin<T>(StateContext: Context<LocalState<T>>): Plugin {
  return {
    name: "style",
    setup(build) {
      build.onResolve({ filter: /.*/ }, async ({ path, kind, importer, namespace, resolveDir, pluginData }) => {
        const isUrl = kind === "url-token";
        if (!isUrl && kind !== "import-rule") return;
        if (path.startsWith("//")) path = `https:${path}`;
        const isWeb = /^https?:/iu.test(path);
        // The browser reads these itself, so they stay as they are
        if (!isWeb && ABSOLUTE.test(path)) return { path, external: true };
        // `a.eot?#iefix` and `a.woff?v=4.7.0` name a file, and tell the browser something about it
        if (!isWeb) path = path.replace(/[?#].*$/u, "");

        // Another kind, so that this plugin does not get its own question back
        const resolve = (name: string) => build.resolve(name, { kind: "import-statement", importer, namespace, resolveDir, pluginData });
        // `~package/file` is an old way of webpack to write a package
        let found = path.startsWith("~") ? await resolve(path.slice(1)) : undefined;
        if (!found && !isWeb && !/^[./]/u.test(path)) {
          const beside = await resolve(`./${path}`);
          if (!beside.errors.length) found = beside;
        }
        found ??= await resolve(path);
        if (!isUrl || found.external || found.errors.length) return found;
        return { path: found.path, namespace: URL_NAMESPACE, pluginData: { from: found.namespace }, sideEffects: found.sideEffects };
      });

      build.onLoad({ filter: /.*/, namespace: URL_NAMESPACE }, async ({ path, pluginData }) => {
        const contents = pluginData.from === HTTP_NAMESPACE
          ? (await determineExtension(path, { headersOnly: false, StateContext })).content
          : await getFile(fromContext("filesystem", StateContext)!, path, "buffer") as Uint8Array | null;
        return contents ? { contents, loader: "dataurl" } : undefined;
      });
    },
  };
}
