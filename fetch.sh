#!/bin/sh
# Downloads the sources into src/ and checks them. Safe to run again: what is there and right stays.
set -eu
cd "$(dirname "$0")"
mkdir -p src && cd src

get() { # url sha256
  f=$(basename "$1")
  if [ -f "$f" ] && echo "$2  $f" | sha256sum -c --quiet 2>/dev/null; then return; fi
  echo "downloading $f"
  curl -fsSLo "$f" "$1"
  echo "$2  $f" | sha256sum -c --quiet
}
clone() { # url commit dir
  if [ "$(git -C "$3" rev-parse HEAD 2>/dev/null)" = "$2" ]; then return; fi
  rm -rf "$3"
  git clone -q "$1" "$3"
  git -C "$3" -c advice.detachedHead=false checkout -q "$2"
}

get https://ftp.gnu.org/gnu/gcc/gcc-7.3.0/gcc-7.3.0.tar.xz 832ca6ae04636adbb430e865a1451adf6979ab44ca1c8374f61fba65645ce15c
get https://ftp.gnu.org/gnu/gmp/gmp-6.1.0.tar.bz2 498449a994efeba527885c10405993427995d3f86b8768d8cdf8d9dd7c6b73e8
get https://ftp.gnu.org/gnu/mpfr/mpfr-3.1.4.tar.bz2 d3103a80cdad2407ed581f3618c4bed04e0c92d1cf771a65ead662cc397f7775
get https://ftp.gnu.org/gnu/mpc/mpc-1.0.3.tar.gz 617decc6ea09889fb08ede330917a00b16809b8db88c29c31bfbb49cbf88ecc3
# Atmel's binutils 2.26 with AVR changes, as Arduino builds its toolchain from it
get http://downloads.arduino.cc/tools/opensource/Atmel-AVR-GNU-Toolchain/3.6.1/avr-binutils.tar.bz2 7f2ee50c3867ca13be47aee7925c4c9182b15cb5fe6ace23849ee9005081a340
# Arduino's patches and build settings, tag 7.3.0-atmel3.6.1-arduino7
clone https://github.com/arduino/toolchain-avr.git 368b87a73e3677071fa44f2182c1ea4cc6a90557 toolchain-avr
# Arduino's ctags fork, tag 5.8-arduino11 (what arduino-cli uses for prototypes)
clone https://github.com/arduino/ctags.git abc8fca7499f44c725122881cd380a88c37abe0e ctags-5.8-arduino11
echo "sources ok"
