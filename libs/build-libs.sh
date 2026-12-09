#!/bin/sh
# Runs in the Arduino image (arduino/Dockerfile): verbose no-LTO builds of the jobs from jobs.py.
# /jobs = jobs dir (sketches + jobs.txt), /out = build folders and logs. Expected failures
# (test sketches that don't compile) are part of the references.
# The four flag lines are arduino:avr 1.8.6's platform.txt without -flto and its companions; arduino:megaavr's
# are the same but for the .text start of the link. megaavr would build with avr-gcc arduino5; it gets
# arduino7 (installed with arduino:avr), the browser's compiler, so its core.a and HEX references match.
W='{compiler.warning_flags}'
export HOME=/tmp
while read name boards folder; do
  for b in $(echo $boards | tr , ' '); do
    elf="$W -Os -g -Wl,--gc-sections" tc=
    case $b in
      circuitplay) fqbn=adafruit:avr:circuitplay32u4cat ;;
      unowifi) fqbn=arduino:megaavr:uno2018; elf="$elf -Wl,--section-start={build.text_section_start}"
        tc='--build-property compiler.path={runtime.tools.avr-gcc-7.3.0-atmel3.6.1-arduino7.path}/bin/' ;;
      *) fqbn=arduino:avr:$b ;;
    esac
    arduino-cli compile --clean -v -b $fqbn --build-path /out/${name}_$b $tc \
      --build-property "compiler.c.flags=-c -g -Os $W -std=gnu11 -ffunction-sections -fdata-sections -MMD" \
      --build-property "compiler.c.elf.flags=$elf" \
      --build-property "compiler.S.flags=-c -g -x assembler-with-cpp -MMD" \
      --build-property "compiler.cpp.flags=-c -g -Os $W -std=gnu++11 -fpermissive -fno-exceptions -ffunction-sections -fdata-sections -fno-threadsafe-statics -Wno-error=narrowing -MMD" \
      /jobs/$folder > /out/${name}_$b.log 2>&1 || echo "failed: ${name}_$b"
  done
done < /jobs/jobs.txt
