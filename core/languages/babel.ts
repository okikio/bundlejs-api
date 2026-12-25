/**
 * Write the program of a compiler that is a plugin of Babel.
 *
 * It keeps JSX and the syntax of TypeScript, because the engine reads both.
 *
 * @param from What to import: a package such as `babel-plugin-react-compiler@1`, or a file of the project.
 * @param kind Whether the import is a plugin or a preset.
 */
export const toBabel = (from: string, kind: "plugins" | "presets" = "plugins"): string => `
import { transform } from "@babel/standalone@7";
import * as given from ${JSON.stringify(from)};
const unwrap = (value) => typeof value === "object" && value !== null && "default" in value ? unwrap(value.default) : value;
export default ({ path, code, options }) => {
  const result = transform(code, {
    filename: path, babelrc: false, configFile: false, ${kind}: [[unwrap(given), options]], parserOpts: { plugins: ["jsx", "typescript"] },
  });
  // Solid can put a style with a scope in a \`.tsrx\` file
  return { code: result.code, css: result.metadata?.css };
};`;
