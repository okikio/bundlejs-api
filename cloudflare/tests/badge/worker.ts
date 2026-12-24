import { createPng } from "../../../services/badges/resources/png.ts";
import wasm from "../../../services/badges/node_modules/@resvg/resvg-wasm/index_bg.wasm";
import font from "../../../services/badges/node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf";

/** Draw the SVG in the body as PNG, with the WASM and the font that Wrangler puts in the Worker. */
const png = createPng({ wasm, font: new Uint8Array(font) });
export default {
  fetch: async (request: Request): Promise<Response> => new Response(await (await png)(await request.text(), 2), { headers: { "content-type": "image/png" } }),
};
