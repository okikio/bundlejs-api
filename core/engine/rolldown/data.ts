import type { ESBUILD } from "../../types.ts";
import { decodeBase64 } from "@std/encoding/base64";

export type DataType = Pick<ESBUILD.OnLoadResult, "contents" | "loader" | "errors">;

const DATA = /^data:(?<type>[^;,]*)(?:;(?!base64,)[^;,]*)*(?<base64>;base64)?,(?<body>.*)$/su;
const LOADERS: Record<string, ESBUILD.Loader> = { "text/javascript": "js", "application/json": "json", "text/css": "css" };

/** Read a module from its own specifier: `import "data:text/css,a{color:red}"`. esbuild accepts the same three types. */
export function readData(specifier: string): DataType | undefined {
  const { type, base64, body } = DATA.exec(specifier)?.groups ?? {};
  const loader = type && Object.hasOwn(LOADERS, type) ? LOADERS[type] : undefined;
  if (!loader) return;
  return { loader, contents: base64 ? decodeBase64(body!) : decodeURIComponent(body!) };
}
