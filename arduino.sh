#!/bin/sh
# Builds the Arduino image (arduino/Dockerfile) and copies its /opt/arduino to build/arduino,
# where the toolchain build, pack.py and harvest.py read the core, avr-libc and native tools.
set -eu
cd "$(dirname "$0")"
IMAGE=${ARDUINO_IMAGE:-avr-gcc-wasm-arduino}
docker build -q -t "$IMAGE" arduino >/dev/null
rm -rf build/arduino && mkdir -p build
id=$(docker create "$IMAGE")
docker cp -q "$id:/opt/arduino" build/arduino
docker rm "$id" >/dev/null
docker run --rm --entrypoint sh "$IMAGE" -c 'arduino-cli lib list --all --fqbn arduino:avr:uno --format json' > build/libs-installed.json
echo "arduino: $(ls build/arduino/data/packages/arduino/tools/avr-gcc) / avr $(ls build/arduino/data/packages/arduino/hardware/avr), $(ls build/arduino/user/libraries | wc -l) libraries"
