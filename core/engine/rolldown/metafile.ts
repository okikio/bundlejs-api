import type { ModuleInfo, OutputAsset, OutputChunk } from "rolldown";
import type { ESBUILD } from "../../types.ts";
import { format } from "@std/fmt/bytes";

type InputsType = ESBUILD.Metafile["inputs"];
type OutputType = ESBUILD.Metafile["outputs"][string];

/** rolldown marks its own runtime with `\0`. esbuild has no such mark, so readers of a metafile do not expect it. */
const toPath = (id: string) => id.replace(/^\0/u, "");

/**
 * Describe a bundle in the format of esbuild, so that every tool for esbuild also works for rolldown.
 *
 * rolldown says how long a module is before it minifies the chunk. The bytes of a minified module are therefore a
 * share of the chunk, and not a count. The order of the modules and their sum are right.
 */
export function toMetafile(files: readonly (OutputAsset | OutputChunk)[], graph: ReadonlyMap<string, ModuleInfo>): ESBUILD.Metafile {
  const inputs: InputsType = {};
  for (const [id, { code, importedIds, dynamicallyImportedIds }] of graph) {
    const link = (kind: ESBUILD.ImportKind) => (imported: string) => ({
      path: toPath(imported),
      kind,
      ...graph.has(imported) ? {} : { external: true },
    });
    inputs[toPath(id)] = {
      bytes: bytesOf(code ?? ""),
      imports: [...importedIds.map(link("import-statement")), ...dynamicallyImportedIds.map(link("dynamic-import"))],
    };
  }

  const outputs: Record<string, OutputType> = {};
  for (const file of files) {
    outputs[file.fileName] = file.type === "chunk"
      ? toOutput(file)
      : { bytes: bytesOf(file.source), inputs: {}, imports: [], exports: [] };
  }
  return { inputs, outputs };
}

function toOutput(chunk: OutputChunk): OutputType {
  const bytes = bytesOf(chunk.code);
  const modules = Object.entries(chunk.modules).map(([id, { renderedLength }]) => [toPath(id), renderedLength] as const);
  const total = modules.reduce((sum, [, length]) => sum + length, 0);
  // Minified code is shorter than its modules. Other code is a little longer, because of the text between modules.
  const scale = total > bytes ? bytes / total : 1;

  return {
    bytes,
    inputs: Object.fromEntries(modules.map(([path, length]) => [path, { bytesInOutput: Math.round(length * scale) }])),
    imports: [
      ...chunk.imports.map((path) => ({ path, kind: "import-statement" as const, external: true })),
      ...chunk.dynamicImports.map((path) => ({ path, kind: "dynamic-import" as const, external: true })),
    ],
    exports: chunk.exports,
    ...chunk.facadeModuleId ? { entryPoint: toPath(chunk.facadeModuleId) } : {},
  };
}

/** Write a metafile as text, in the layout of esbuild: each output, and under it its modules, largest first. */
export function report({ outputs }: ESBUILD.Metafile): string {
  return Object.entries(outputs).map(([name, { bytes, inputs }]) => {
    const rows = Object.entries(inputs)
      .map(([path, { bytesInOutput }]) => [path, bytesInOutput] as const)
      .filter(([, size]) => size > 0)
      .sort(([, a], [, b]) => b - a);
    const width = Math.max(name.length, ...rows.map(([path]) => path.length + 3));
    const line = (label: string, size: number) =>
      `  ${label.padEnd(width)}  ${format(size).padStart(8)}  ${(bytes ? 100 * size / bytes : 0).toFixed(1).padStart(5)}%`;
    return [
      line(name, bytes),
      ...rows.map(([path, size], index) => line(`${index === rows.length - 1 ? "└" : "├"}─ ${path}`, size)),
    ].join("\n");
  }).join("\n\n") + "\n";
}

const bytesOf = (content: string | Uint8Array) =>
  typeof content === "string" ? new TextEncoder().encode(content).length : content.length;
