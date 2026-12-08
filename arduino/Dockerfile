# arduino-cli with the Arduino AVR core (and Adafruit's, for its board definitions on top of it), the megaAVR core
# (Uno WiFi Rev2; its own avr-gcc arduino5 is not used: libs/build-libs.sh) and the pinned libraries, as the edrys compile server's
# worker-avr image has them. Used to prebuild the core and libraries (no LTO) and as the source of
# the headers, avr-libc and the native tools the wasm build probes. Everything lives in /opt/arduino.
FROM debian:bookworm-slim

ARG ARDUINO_CLI_VERSION=1.1.1
ARG ARDUINO_CLI_SHA256=2b807add5c3a518861bfd4d3e78de9e02b0a2723df3d90386df2200a767349c4

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && curl -fsSLo /tmp/cli.tar.gz "https://downloads.arduino.cc/arduino-cli/arduino-cli_${ARDUINO_CLI_VERSION}_Linux_64bit.tar.gz" \
    && echo "${ARDUINO_CLI_SHA256}  /tmp/cli.tar.gz" | sha256sum -c \
    && tar -xzf /tmp/cli.tar.gz -C /usr/local/bin arduino-cli \
    && rm /tmp/cli.tar.gz && rm -rf /var/lib/apt/lists/*

ENV ARDUINO_DIRECTORIES_DATA=/opt/arduino/data \
    ARDUINO_DIRECTORIES_USER=/opt/arduino/user \
    ARDUINO_DIRECTORIES_DOWNLOADS=/tmp/arduino-downloads \
    ARDUINO_UPDATER_ENABLE_NOTIFICATION=false \
    ARDUINO_BOARD_MANAGER_ADDITIONAL_URLS=https://adafruit.github.io/arduino-board-index/package_adafruit_index.json

COPY libraries.txt /tmp/libraries.txt
# --no-deps: libraries.txt lists every dependency itself, with its version
RUN arduino-cli core update-index \
    && arduino-cli core install arduino:avr@1.8.6 \
    && arduino-cli core install adafruit:avr@1.4.15 \
    && arduino-cli core install arduino:megaavr@1.8.8 \
    && arduino-cli lib update-index \
    && grep -v -e '^#' -e '^\s*$' /tmp/libraries.txt | tr '\n' '\0' | xargs -0 arduino-cli lib install --no-deps \
    && rm -rf /tmp/arduino-downloads /tmp/libraries.txt \
    && chmod -R a+rX /opt/arduino
