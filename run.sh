#!/bin/bash
# Runs build.sh in the build image: ./run.sh [unpack|deps|binutils|gcc|web|ctags|all]
# Needs ./fetch.sh and ./arduino.sh first (sources in src/, Arduino's toolchain in build/arduino).
cd "$(dirname "$0")"
docker build -q -t avr-gcc-wasm-build . >/dev/null
exec docker run --rm -u $(id -u):$(id -g) -v "$PWD":/w \
  -v "$PWD"/build/arduino/data/packages/arduino/tools/avr-gcc/7.3.0-atmel3.6.1-arduino7:/arduino-avr:ro \
  avr-gcc-wasm-build /w/build.sh "$@"
