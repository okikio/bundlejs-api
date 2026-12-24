import { createPng } from "@bundle/badges/resources/png";

const read = (specifier: string) => Deno.readFile(new URL(import.meta.resolve(specifier)));

/** The real drawing of PNG files. Shared, because resvg starts once per process. */
export const png = await createPng({
  wasm: await read("@resvg/resvg-wasm/index_bg.wasm"),
  font: await read("dejavu-fonts-ttf/ttf/DejaVuSans.ttf"),
});
