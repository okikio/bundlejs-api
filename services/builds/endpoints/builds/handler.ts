import { bind as analysis } from "./analysis.handler.ts";
import { bind as create } from "./create.handler.ts";
import { bind as file } from "./file.handler.ts";
import { bind as inspect } from "./inspect.handler.ts";
import { bind as link } from "./link.handler.ts";
import { bind as metafile } from "./metafile.handler.ts";
import { bind as modules } from "./modules.handler.ts";
import { bind as output } from "./output.handler.ts";
import { bind as source } from "./source.handler.ts";
import { bind as warnings } from "./warnings.handler.ts";
import { type Host, startFor } from "./start.ts";

export type { Host } from "./start.ts";

/** Connect the operations to what they borrow. */
export function bind(host: Host) {
  const start = startFor(host);
  return [
    create(start),
    link(start),
    inspect(host.builds),
    output(host.builds),
    file(host.builds),
    modules(host.builds),
    analysis(host.builds),
    metafile(host.builds),
    warnings(host.builds),
    source(host.builds),
  ] as const;
}
