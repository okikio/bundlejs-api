#!/usr/bin/env bash
# Build the compiler of Hermes as WebAssembly, in packages/hermes/dist. The first time takes about 30 minutes on 2 cores.
# It needs git, cmake, ninja, a C++ compiler and Emscripten. On Ubuntu: apt install emscripten
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# The branch of the newest React Native, and the commit of hermes-compiler 260318099.0.9. Change both together.
branch="260318099.0.0-stable"
commit="2862d57edd3a045d20ff3c34d02cd4d80f59e568"
work="${HERMES_WORK:-$here/.build}"
toolchain="${EMSCRIPTEN:-/usr/share/emscripten}/cmake/Modules/Platform/Emscripten.cmake"

mkdir -p "$work" "$here/dist"
[ -d "$work/hermes/.git" ] || git clone --quiet --depth 1 --branch "$branch" https://github.com/facebook/hermes "$work/hermes"
git -C "$work/hermes" fetch --quiet --depth 1 origin "$commit"
git -C "$work/hermes" checkout --quiet --force "$commit"

cp "$here/driver.cpp" "$work/hermes/tools/emhermesc/emhermesc.cpp"
cat > "$work/hermes/tools/emhermesc/CMakeLists.txt" <<'CMAKE'
add_hermes_tool(emhermesc emhermesc.cpp ${ALL_HEADER_FILES} LINK_OBJLIBS hermesHBCBackend)
target_link_options(emhermesc PRIVATE
  "SHELL:-s MODULARIZE=1 -s EXPORT_ES6=1 -s ENVIRONMENT=web -s SINGLE_FILE=1 -s WASM_ASYNC_COMPILATION=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1 -s FILESYSTEM=0 -s EXPORTED_RUNTIME_METHODS=[UTF8ToString] -s EXPORTED_FUNCTIONS=[_malloc,_free]")
CMAKE

# Hermes compiles a part of itself, so the first compiler runs here
cmake -G Ninja -S "$work/hermes" -B "$work/host" -DCMAKE_BUILD_TYPE=Release -DHERMES_UNICODE_LITE=ON
cmake --build "$work/host" --target hermesc shermes
cmake -G Ninja -S "$work/hermes" -B "$work/wasm" -DCMAKE_TOOLCHAIN_FILE="$toolchain" -DCMAKE_BUILD_TYPE=MinSizeRel \
  -DIMPORT_HOST_COMPILERS="$work/host/ImportHostCompilers.cmake" -DHAVE_SYS_IOCTL_H=0
cmake --build "$work/wasm" --target emhermesc
cp "$work/wasm/bin/emhermesc.js" "$here/dist/hermesc.js"
ls -l "$here/dist/hermesc.js"
