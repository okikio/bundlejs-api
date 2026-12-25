// The compiler of Hermes for JavaScript, as WebAssembly. `build.sh` puts it in place of tools/emhermesc/emhermesc.cpp.
//
// Hermes has its own driver for this, but that one does not optimize, and React Native does. This one gives the same bytes as
// `hermesc -O -output-source-map`, the command for a release of an app.

#include "hermes/BCGen/HBC/HBC.h"

#include "llvh/ADT/SmallVector.h"
#include "llvh/Support/SHA1.h"

#include <emscripten.h>

using namespace hermes;

namespace {
struct Result {
  std::string error;
  llvh::SmallVector<char, 0> bytes;
};
} // namespace

extern "C" {

/// Compile a script. `source` ends with a zero, and `size` does not count it. Free the result with hermes_free.
EMSCRIPTEN_KEEPALIVE Result *hermes_compile(const char *source, size_t size, const char *name) {
  auto result = std::make_unique<Result>();
  auto *text = reinterpret_cast<const uint8_t *>(source);
  auto compiled = hbc::createBCProviderFromSrc(
      std::make_unique<Buffer>(text, size), name, /* sourceMap */ {}, hbc::CompileFlags{}, "global",
      /* diagHandler */ {}, /* diagContext */ nullptr, hbc::fullOptimizationPipeline);
  if (!compiled.first) {
    result->error = compiled.second.empty() ? "Hermes gave no reason." : compiled.second;
    return result.release();
  }

  auto *module = compiled.first->getBytecodeModule();
  BytecodeGenerationOptions options(EmitBundle);
  options.optimizationEnabled = true;
  // React Native keeps this in the source map, which is another file
  options.stripDebugInfoSection = true;
  options.staticBuiltinsEnabled = module->getBytecodeOptions().getStaticBuiltins();
  llvh::raw_svector_ostream stream{result->bytes};
  hbc::serializeBytecodeModule(*module, llvh::SHA1::hash({text, size}), stream, options);
  return result.release();
}

/// The reason, or null when it worked.
EMSCRIPTEN_KEEPALIVE const char *hermes_error(const Result *result) {
  return result->error.empty() ? nullptr : result->error.c_str();
}
EMSCRIPTEN_KEEPALIVE const char *hermes_bytes(const Result *result) {
  return result->bytes.data();
}
EMSCRIPTEN_KEEPALIVE size_t hermes_size(const Result *result) {
  return result->bytes.size();
}
EMSCRIPTEN_KEEPALIVE void hermes_free(Result *result) {
  delete result;
}

/// An app starts only with bytecode of the version that its engine has.
EMSCRIPTEN_KEEPALIVE uint32_t hermes_version() {
  return hbc::BYTECODE_VERSION;
}
}

// The build of Hermes makes programs, and a program needs this
int main() {
  return 0;
}
