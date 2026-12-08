#!/bin/sh
# Everything from scratch to build/dist (what gets published), and the test cases.
# Needs Docker, Python 3 and curl. About 30 minutes on 8 cores; later runs redo every step.
#   build/dist/              compiler.js, preprocess.js, the tools (.mjs + .wasm),
#                            sysroot.bin.gz, libs/libs.json, libs/<library>.<board>.bin.gz,
#                            LICENSE, SOURCES.txt
#   build/web-test/cases.json  cases for web/test.html
# SKIP_TOOLS=1 keeps the wasm tools already in build/out-web (CI restores them from its cache)
# and skips fetch.sh and the toolchain build.
set -eu
cd "$(dirname "$0")"
TC=build/arduino/data/packages/arduino/tools/avr-gcc/7.3.0-atmel3.6.1-arduino7
HW=build/arduino/data/packages/arduino/hardware/avr/1.8.6
ADA=build/arduino/data/packages/adafruit/hardware/avr/1.4.15
MEGAAVR=build/arduino/data/packages/arduino/hardware/megaavr/1.8.8
IMAGE=${ARDUINO_IMAGE:-avr-gcc-wasm-arduino}
TOOLS="cc1 cc1plus as ld objcopy ctags"

if [ "${SKIP_TOOLS:-}" = 1 ]; then
  for t in $TOOLS; do
    [ -f build/out-web/$t.mjs ] && [ -f build/out-web/$t.wasm ] || { echo "SKIP_TOOLS=1 but build/out-web/$t is missing"; exit 1; }
  done
  ./arduino.sh
else
  ./fetch.sh
  ./arduino.sh
  ./run.sh all
fi

# reference builds with arduino-cli: core.a, library objects, test references
python3 libs/jobs.py build/libs-installed.json build/libjobs build/arduino test/sketches
rm -rf build/libref && mkdir -p build/libref
docker run --rm -u "$(id -u):$(id -g)" --entrypoint sh -v "$PWD/build/libjobs:/jobs:ro" \
  -v "$PWD/libs/build-libs.sh:/b.sh:ro" -v "$PWD/build/libref:/out" "$IMAGE" /b.sh

mkdir -p build/out-web
python3 web/pack.py build/out-web/sysroot.bin.gz $TC $HW $ADA $MEGAAVR \
  uno=build/libref/core_uno/core/core.a nano=build/libref/core_nano/core/core.a mega=build/libref/core_mega/core/core.a \
  circuitplay=build/libref/core_circuitplay/core/core.a unowifi=build/libref/core_unowifi/core/core.a \
  unowifi.o=build/libref/core_unowifi/core/variant.c.o
rm -rf build/out-web/libs
python3 libs/harvest.py build/libref build/libs-installed.json build/arduino build/out-web/libs $TC/bin/avr-objcopy build/libjobs
python3 test/make-cases.py build/libref build/libjobs build/web-test/cases.json

rm -rf build/dist && mkdir -p build/dist/libs
cp web/compiler.js web/preprocess.js build/dist/
for t in $TOOLS; do cp build/out-web/$t.mjs build/out-web/$t.wasm build/dist/; done
cp build/out-web/sysroot.bin.gz build/dist/
cp build/out-web/libs/* build/dist/libs/
# the published GPL/LGPL binaries and library objects say where their sources are
cp LICENSE build/dist/
cat > build/dist/SOURCES.txt <<EOF
Built by https://github.com/edrys-labs/avr-gcc-wasm at commit $(git rev-parse HEAD 2>/dev/null || echo unknown).
Sources: fetch.sh there (GCC, GMP, MPFR, MPC, binutils, Arduino's patches, ctags) and
arduino/Dockerfile + arduino/libraries.txt (arduino:avr, adafruit:avr and arduino:megaavr cores, the pinned libraries).
Licenses: see the Licenses section of that repository's README.md.
EOF
du -sh build/dist
