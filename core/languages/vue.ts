import type { Language } from "./language.ts";
import { extensionOf } from "./language.ts";

/** The version of the compiler must be the version of Vue, so both come from one range. */
const toProgram = (version: string, hasModule: boolean) => `
${hasModule ? 'import toModule from "postcss-modules@6";' : ""}
import { compileScript, compileStyleAsync, compileTemplate, parse, rewriteDefault } from "@vue/compiler-sfc@${version}";

const hash = (text) => { let value = 5381; for (const char of text) value = (value * 33 ^ char.charCodeAt(0)) >>> 0; return value.toString(16); };
const check = (errors) => { if (errors.length) throw new Error(errors.map((error) => error.message ?? error).join("\\n")); };

export default async ({ path, code, options: { ssr } }) => {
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

  // By name: \`$style\`, or the one in \`<style module="name">\`
  const modules = {};
  const css = await Promise.all(styles.map(async ({ content, scoped, lang, module }) => {
    if (lang && lang !== "css" && lang !== "postcss") throw new Error("bundlejs cannot compile <style lang=\\"" + lang + "\\"> yet.");
    const result = await compileStyleAsync({
      source: content, filename: path, id, scoped, isProd: true,
      // The compiler has an option for modules, but not in its build for browsers
      postcssPlugins: module ? [toModule({ generateScopedName: (name) => name + "_" + id.slice(7), getJSON: (_, names) => void Object.assign(modules[module === true ? "$style" : module] ??= {}, names) })] : [],
    });
    check(result.errors);
    return result.code;
  }));
  if (Object.keys(modules).length) output += "\\ncomponent.__cssModules = " + JSON.stringify(modules) + ";";
  return { code: output + "\\nexport default component;", css: css.join("\\n") };
};`;

export const vue: Language = {
  name: "vue",
  match({ path, code }, { server, version }) {
    if (extensionOf(path) !== ".vue") return;
    return { program: toProgram(version("vue"), /<style[^>]*\smodule\b/u.test(code)), options: { ssr: server }, loader: "ts" };
  },
};
