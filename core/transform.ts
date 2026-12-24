import type { CommonConfigOptions, ESBUILD } from "./types.ts";

import { LOGGER_ERROR, TRANSFORM_ERROR, dispatchEvent } from "./configs/events.ts";

import { createConfig } from "./configs/config.ts";

import type { Esbuild } from "./engine/esbuild/esbuild.ts";
import { createNotice } from "./engine/notice.ts";

export interface TransformConfig extends CommonConfigOptions {
  /* https://esbuild.github.io/api/#transform-api */
  esbuild?: ESBUILD.TransformOptions,
};

/**
 * Default transform config
 */
export const TRANSFORM_CONFIG: TransformConfig = {
  "esbuild": {
    "target": ["esnext"],
    "format": "esm",
    "minify": true,

    "treeShaking": true,
    "platform": "browser"
  }
};

/**
 * Transform one file with esbuild: remove types, change the format or minify.
 *
 * Returns `null` when the source is not valid. The reason goes to the log.
 *
 * @example
 * ```ts
 * const result = await transform("export const x: number = 1;", { esbuild: { loader: "ts" } }, engine);
 * ```
 */
export async function transform(input: string | Uint8Array, opts: TransformConfig, engine: Esbuild): Promise<ESBUILD.TransformResult | null> {
  const LocalConfig = createConfig("transform", opts);
  const { define = {}, ...esbuildOpts } = LocalConfig.esbuild ?? {};

  // Stores content from all external outputed files, this is for checking the gzip size when dealing with CSS and other external files
  let transform_result: ESBUILD.TransformResult;

  try {
    try {
      transform_result = await engine.transform(input, {
        define: {
          "__NODE__": "false",
          "process.env.NODE_ENV": "\"production\"",
          ...define
        },
        ...esbuildOpts,
      });
    } catch (e) {
      const fail = e as ESBUILD.TransformFailure;
      if (fail.errors) {
        // Log errors with added color info. to the virtual console
        const asciMsgs = [...await createNotice(engine, fail.errors, "error", false)];
        const htmlMsgs = [...await createNotice(engine, fail.errors, "error")];

        dispatchEvent(LOGGER_ERROR, new Error(JSON.stringify({ asciMsgs, htmlMsgs })));

        const message = (htmlMsgs.length > 1 ? `${htmlMsgs.length} error(s) ` : "") + "(if you are having trouble solving this issue, please create a new issue in the repo, https://github.com/okikio/bundlejs)";
        dispatchEvent(LOGGER_ERROR, new Error(message));
        return null;
      } else throw e;
    }

    return transform_result;
  } catch (e) {
    const err = e as Error;
    if (!("msgs" in err)) {
      dispatchEvent(TRANSFORM_ERROR, err);
    }

    throw e;
  }
}