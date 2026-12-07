#!/bin/bash
# Compiles one preprocessed sketch (.ino.cpp from arduino-cli's build folder) with the native
# Arduino avr-gcc tools and with the wasm tools (node, NODERAWFS), step by step, and compares
# the outputs. Usage: compare.sh <arduino-cli build path> <sketch name> [mcu=atmega328p] [arch=avr5] [data=0x800100] [defs]
set -euo pipefail
BP=$1; N=$2; MCU=${3:-atmega328p}; ARCH=${4:-avr5}; DATA=${5:-0x800100}
DEFS=${6:-"-D__AVR_ATmega328P__ -D__AVR_DEVICE_NAME__=atmega328p -DF_CPU=16000000L -DARDUINO=10607 -DARDUINO_AVR_UNO -DARDUINO_ARCH_AVR"}
VAR=${VARIANT:-standard}
ROOT=$(cd "$(dirname "$0")/.." && pwd)/build/arduino/data/packages/arduino
T=$ROOT/tools/avr-gcc/7.3.0-atmel3.6.1-arduino7
H=$ROOT/hardware/avr/1.8.6
OUT=$(cd "$(dirname "$0")/../build/out" && pwd)
L=$T/lib/gcc/avr/7.3.0; A=$T/avr/lib
WORK=$(mktemp -d); cd $WORK
SRC=$BP/sketch/$N.ino.cpp

ccargs="-quiet -I $H/cores/arduino -I $H/variants/$VAR -imultilib $ARCH -iprefix $L/ $DEFS $SRC
 -mn-flash=1 -mno-skip-bug -dumpbase $N.ino.cpp -mmcu=$ARCH -auxbase-strip x.o -g -Os -Wno-error=narrowing -w
 -std=gnu++11 -fpermissive -fno-exceptions -ffunction-sections -fdata-sections -fno-threadsafe-statics
 -fno-rtti -fno-enforce-eh-specs"
ldargs="-mavr${ARCH#avr} -Tdata $DATA $A/$ARCH/crt$MCU.o -L$L/$ARCH -L$A/$ARCH -L$L -L$A --gc-sections"

t() { local s=$(date +%s.%N); "$@"; echo "    $(echo "$(date +%s.%N) - $s" | bc | cut -c1-5) s  ${1##*/} ${2##*/}" >&2; }
for side in native wasm; do
  echo "[$side]" >&2
  if [ $side = native ]; then CC1="$T/libexec/gcc/avr/7.3.0/cc1plus"; AS="$T/avr/bin/as"; LD="$T/avr/bin/ld"; OC="$T/avr/bin/objcopy"
  else CC1="node $OUT/cc1plus.js"; AS="node $OUT/as.js"; LD="node $OUT/ld.js -T $A/ldscripts/$ARCH.xn"; OC="node $OUT/objcopy.js"; fi
  t $CC1 $ccargs -o $side.s
  t $AS -mmcu=$ARCH -mno-skip-bug -o $side.o $side.s
  t $LD $ldargs -o $side.elf $side.o $BP/core/core.a -lm --start-group -lgcc -lm -lc -l$MCU --end-group
  t $OC -O ihex -R .eeprom $side.elf $side.hex
done
# wasm ld has no install dir to find its default script, so it gets -T (native uses the same file).
# The ELF section table order can differ (qsort tie order); contents and the HEX must not.
for e in s o elf hex; do cmp -s native.$e wasm.$e && echo "$e: identical" || echo "$e: DIFFERENT"; done
cmp -s native.hex $BP/$N.ino.hex && echo "hex == arduino-cli no-LTO hex" || echo "hex differs from arduino-cli's"
echo "flash bytes: $($T/bin/avr-size -A wasm.elf | awk '/^.text|^.data/{s+=$2} END{print s}')"
echo "work dir: $WORK"
