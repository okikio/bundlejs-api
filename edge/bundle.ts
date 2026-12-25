import { flow } from "@bundle/core/languages/flow";
import type { Engine, ESBUILD } from "@bundle/core";
import type { Config } from "./types.ts";
import { headers } from "./constants.ts";


import { compress, type CompressionModules } from "@bundle/compress";
import { build, setFile, useFileSystem, createConfig, createNotice } from "@bundle/core";
import { debounce, resolveVersion } from "@bundle/utils";

export const timeFormatter = new Intl.RelativeTimeFormat("en", {
  style: "narrow",
  numeric: "auto",
});

export type BundleResult = {
  query: string,
  rawQuery: string,
  config: Config
  input: string,
  version?: string,
  versions?: string[],
  modules?: [string, "import" | "export" | (string & {})][],
  size: Omit<Awaited<ReturnType<typeof compress>>, "content">,
  time: string,
  rawTime: number,
  fileId?: string,
  fileUrl?: string,
  fileHTMLUrl?: string,
  warnings?: string[],
  metafile?: ESBUILD.Metafile
}

export const inputModelResetValue = [
  'export * from "spring-easing";',
  'export { default } from "spring-easing";'
].join("\n");

/**
 * Bundle prepared input and measure the configured compressed output size.
 *
 * `compressionModules` is runtime state. It stays separate from the serializable
 * bundle config so URLs and cache keys never contain `WebAssembly.Module` values.
 */
export async function bundle(
  url: URL,
  initialValue: string,
  configObj: Config,
  versions: string[],
  modules: [string, "import" | "export" | (string & {})][],
  query: string,
  engine: Engine,
  compressionModules: CompressionModules = {}
) {
  // Requests run at the same time in one process. Each needs its own files, or
  // one request would overwrite or delete the files of another.
  const fs = await useFileSystem();
  const start = performance.now();
  const versionsArr = Array.from(new Set(versions))
  const modulesArr = Array.from(new Set(modules))

  const { entryPoints = ["/index.ts"] } = configObj;

  if (Array.isArray(entryPoints)) {
    await setFile(fs, (entryPoints as string[])[0], initialValue);
  } else if (typeof entryPoints === "string") {
    await setFile(fs, entryPoints as string, initialValue);
  } else {
    await setFile(fs, entryPoints.in, initialValue);
  }

  console.log({
    configObj
  })

  const metafileQuery = url.searchParams.has("metafile");
  const analysisQuery = url.searchParams.has("analysis") ||
    url.searchParams.has("analyze");

  const enableMetafile = analysisQuery ||
    metafileQuery ||
    Boolean(configObj?.esbuild?.metafile);
  
  const result = await build(configObj, { engine, files: fs, languages: [flow] });
  const end = performance.now();

  let resultValue: string = result.contents[0].text;
  const entryPointInputFile = Array.isArray(entryPoints) ? entryPoints[0]
    : "in" in entryPoints ? entryPoints.in
      : entryPoints
  const { content: _content, ...size } = await compress(
    result.contents.map((x: { contents: Uint8Array; path: string; text: string }) => { 
      if (x.path === entryPointInputFile) resultValue = x.text;
      return x.contents
    }),
    configObj.compression,
    compressionModules
  );

  const { init: _init, ...printableConfig } = createConfig("build", configObj);
  const duration = (end - start);

  const [
    gistDetails, 
    warnings
  ] = (await Promise.allSettled([
    null, // setGist(url.href, result.outputs),
    createNotice(engine, result.warnings, "warning", false),
  ])).map(res => {
    if (res?.status === "fulfilled") {
      return res?.value;
    }

    return null;
  });

  // const { fileId, fileUrl, fileHTMLUrl } = gistDetails ?? {};

  const searchQueries = url.search || `?q=${query}`;
  const finalResult: BundleResult = Object.assign({
      query: decodeURIComponent(searchQueries),
      rawQuery: encodeURIComponent(searchQueries),
    },
    (versionsArr.length === 1 ? { version: versionsArr[0] } : { versions: versionsArr }),
    {
      modules: modulesArr,
      config: printableConfig,
      input: initialValue,
      size,
      installSize: {
        total: result?.totalInstallSize,
        packages: result?.packageSizeArr,
      },
      time: timeFormatter.format(duration / 1000, "seconds"),
      rawTime: duration
    },
    // (gistDetails && fileId ? { fileId } : null),
    // (gistDetails && fileUrl ? { fileUrl } : null), 
    // (gistDetails && fileHTMLUrl ? { fileHTMLUrl } : null),
    (result?.warnings?.length > 0 ? { warnings } : null),
    (enableMetafile && result?.metafile ? { metafile: result?.metafile } : null)
  );

  return [
    new Response(JSON.stringify(finalResult), {
      status: 200,
      headers: [
        ...headers,
        ['Cache-Control', 'max-age=30, s-maxage=30, public'],
        ['Content-Type', 'application/json']
      ],
    }),
    resultValue
  ] as const
}