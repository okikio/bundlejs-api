import type { Language } from "./language.ts";
import { extensionOf } from "./language.ts";

/** The version of the compiler must be the version of Vue, so both come from one range. */
const toProgram = (version: string) => `
import { compileScript, compileStyle, compileTemplate, parse, rewriteDefault } from "@vue/compiler-sfc@${version}";

const hash = (text) => { let value = 5381; for (const char of text) value = (value * 33 ^ char.charCodeAt(0)) >>> 0; return value.toString(16); };
const check = (errors) => { if (errors.length) throw new Error(errors.map((error) => error.message ?? error).join("\\n")); };

export default ({ path, code, options: { ssr } }) => {
  const { descriptor, errors } = parse(code, { filename: path });
  check(errors);
  const { script, scriptSetup, template, styles, cssVars } = descriptor;
  const id = "data-v-" + hash(path + code);
  const scoped = styles.some((style) => style.scoped);
  const isTypeScript = /^tsx?$/.test(script?.lang ?? scriptSetup?.lang ?? "");
  const templateOptions = { ssr, ssrCssVars: cssVars, scoped, id, filename: path, slotted: descriptor.slotted, compilerOptions: { expressionPlugins: isTypeScript ? ["typescript"] : [], scopeId: scoped ? id : undefined } };

  const isInline = Boolean(scriptSetup);
  const compiled = script || scriptSetup ? compileScript(descriptor, { id, inlineTemplate: isInline, isProd: true, templateOptions }) : undefined;
  let output = compiled ? rewriteDefault(compiled.content, "component", isTypeScript ? ["typescript"] : []) : "const component = {};";
  if (template && !isInline) {
    const result = compileTemplate({ ...templateOptions, source: template.content, isProd: true });
    check(result.errors);
    output += "\\n" + result.code.replace(/export (function|const) (render|ssrRender)/, "$1 $2") + "\\ncomponent." + (ssr ? "ssrRender = ssrRender" : "render = render") + ";";
  }
  if (scoped) output += "\\ncomponent.__scopeId = " + JSON.stringify(id) + ";";

  const css = styles.map(({ content, scoped, lang, module }) => {
    if (lang && lang !== "css" && lang !== "postcss") throw new Error("bundlejs cannot compile <style lang=\\"" + lang + "\\"> yet.");
    if (module) throw new Error("bundlejs cannot compile <style module> yet. Import a .module.css file.");
    const result = compileStyle({ source: content, filename: path, id, scoped, isProd: true });
    check(result.errors);
    return result.code;
  }).join("\\n");
  return { code: output + "\\nexport default component;", css };
};`;

export const vue: Language = {
  name: "vue",
  match({ path }, { server, version }) {
    if (extensionOf(path) !== ".vue") return;
    return { program: toProgram(version("vue")), options: { ssr: server }, loader: "ts" };
  },
};
