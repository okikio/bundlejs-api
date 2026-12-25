# Hermes compiler

React Native compiles an app ahead of time: Hermes turns the JavaScript into bytecode, and the phone starts that without a parser. This is that compiler as WebAssembly, so a server without programs of its own can run it, such as a Worker of Cloudflare.

```ts
import { createHermes } from "@bundle/hermes";

const hermes = createHermes();
const bytecode = hermes.compile(bundle); // the same bytes as `hermesc -O -output-source-map`
```

## Build it

`mise run build --kind hermes` writes `dist/hermesc.js`. It is not in git. The first time takes about 30 minutes, and later ones a few.

`driver.cpp` is ours. Everything else is Hermes, at the commit in `build.sh`. For a new React Native, change the branch and the commit there, and run `mise run test --suite hermes`. That compares the bytes with the package `hermes-compiler`, which React Native uses.

## What to know

- **The version of the bytecode must be the one of the app.** Hermes 99 bytecode does not start in an app with version 98. `hermes.version` says which one this is.
- **Bytecode is larger than JavaScript.** A small app is 663 kB as JavaScript, and 950 kB as bytecode (195 kB and 431 kB with gzip). It starts faster, and that is the reason for it.
- **Hermes has no async generators.** `async function*` is an error, also in React Native. Set a target for the bundle that replaces them.
- **It is about three times slower than the native program:** 7.9 s and 2.7 s for that app.
- `shermes`, which makes native code and not bytecode, is not here. It needs a C compiler, and React Native does not use it.
