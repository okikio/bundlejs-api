/**
 * Requests that existing bundlejs clients send today.
 *
 * Badges in READMEs, blog posts and other sites use these paths and query
 * parameters, so each one is part of the public contract. The order matters:
 * a request that clears the store runs after the requests that fill it.
 *
 * Packages are pinned and small to keep the saved network files reviewable.
 */
const EASING = "q=spring-easing@2.3.3";
const CLSX = "q=clsx@2.1.1";

/** Encode a `config` query value the same way that bundlejs.com does. */
const config = (value: unknown) => `config=${encodeURIComponent(JSON.stringify(value))}`;

export const CASES: readonly string[] = [
  // Bundle summary, then the same request answered from the store.
  `/?${EASING}`,
  `/?${EASING}`,
  `/?query=clsx@2.1.1`,
  `/no-cache?${EASING}`,
  `/clear-cache?${EASING}`,
  `/raw?${EASING}`,
  `/?${EASING}&raw`,

  // Module selection.
  `/?q=clsx@2.1.1,spring-easing@2.3.3`,
  `/?q=(import)clsx@2.1.1&treeshake=[{clsx}]`,
  // Fails today: without `treeshake` the entry file becomes `import * from "..."`, which is not valid.
  `/?q=(import)clsx@2.1.1`,
  `/?${EASING}&treeshake=[{SpringEasing}]`,
  `/?q=clsx@2.1.1,spring-easing@2.3.3&treeshake=[{clsx}],[*]`,
  `/?text=${encodeURIComponent(JSON.stringify("export const answer = 42;"))}`,
  `/?text=${encodeURIComponent(JSON.stringify("export const App = () => <div>hi</div>"))}&jsx`,
  `/?text=${encodeURIComponent(JSON.stringify("export const App = () => <div>hi</div>"))}&tsx`,

  // Output options.
  `/?${CLSX}&format=cjs`,
  `/?${CLSX}&minify=false`,
  `/?${CLSX}&pretty`,
  `/?${CLSX}&sourcemap`,
  `/?${CLSX}&polyfill`,
  `/?${CLSX}&${config({ esbuild: { format: "iife", target: ["es2018"] } })}`,
  `/?${CLSX}&${config({ compression: "brotli" })}`,
  `/?${CLSX}&${config({ compression: "zstd" })}`,
  `/?${CLSX}&${config({ compression: "lz4" })}`,

  // Package sources.
  `/?${CLSX}&cdn=npm.registry`,
  `/?${CLSX}&cdn=esm.sh`,

  // Other views of a build.
  `/file?${CLSX}`,
  `/?${CLSX}&file`,
  `/metafile?${CLSX}`,
  `/?${CLSX}&metafile`,
  `/analysis?${CLSX}`,
  `/analyze?${CLSX}`,
  `/?${CLSX}&analysis`,
  `/?${CLSX}&analyze=verbose`,
  `/warnings?${CLSX}`,
  `/?${CLSX}&warnings`,

  // Badges. Shields.io draws them, so the saved network includes its replies.
  `/badge?${CLSX}`,
  `/?${CLSX}&badge`,
  `/?${CLSX}&badge=detailed`,
  `/?${CLSX}&badge=minified`,
  `/?${CLSX}&badge=uncompressed&badge-style=flat-square`,
  `/badge/raster?${CLSX}`,
  `/badge-raster?${CLSX}`,
  `/?${CLSX}&badge&png`,

  // Requests that do not build.
  `/?docs`,
  `/favicon.ico`,
  `/apple-touch-icon.png`,
  `/robots.txt`,
  `/sw.js`,
  `/llms.txt`,
  `/.well-known/ai-plugin.json`,

  // Failures.
  `/?q=bundlejs-package-that-does-not-exist`,
  `/?text=${encodeURIComponent(JSON.stringify("export const = 1;"))}`,

  // Store maintenance.
  `/delete-cache?${EASING}`,
  `/clear-all-cache-123`,
];
