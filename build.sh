#!/bin/bash
# Builds Arduino's avr-gcc 7.3.0-atmel3.6.1-arduino7 programs (cc1, cc1plus, as, ld, objcopy) to wasm.
# Runs inside the image from ./Dockerfile with this folder mounted at /w.
# Usage: build.sh [unpack|deps|binutils|gcc|web|ctags|all]   (default all)
set -euo pipefail
W=/w; S=$W/src; B=$W/build; P=$S/toolchain-avr
D=$B/deps; OUT=$B/out
J=${JOBS:-8}
export EM_CACHE=$B/emcache
# reproducible: __DATE__/__TIME__ (ctags prints them) from a fixed date
export SOURCE_DATE_EPOCH=0
HOST=i686-pc-linux-gnu   # 32-bit like wasm32; build != host so configure skips run tests
# NODERAWFS: node-only variant that sees the real file system, for checking output against arduino-cli
EMLD="-sALLOW_MEMORY_GROWTH=1 -sEXIT_RUNTIME=1 -sNODERAWFS=1 -sSTACK_SIZE=4MB"
WEBLD="-sALLOW_MEMORY_GROWTH=1 -sEXIT_RUNTIME=1 -sSTACK_SIZE=4MB -sMODULARIZE=1 -sEXPORT_ES6=1 \
  -sENVIRONMENT=worker,web -sINVOKE_RUN=0 -sFORCE_FILESYSTEM=1 -sEXPORTED_RUNTIME_METHODS=FS,callMain"
# emscripten's libc has these; libiberty's own copies clash with its declarations
export ac_cv_func_psignal=yes ac_cv_func_strsignal=yes
# Arduino's native avr toolchain, mounted read-only: gcc's configure probes its assembler features
AVR_NATIVE=${AVR_NATIVE:-/arduino-avr}
mkdir -p $B $D $OUT
# NODERAWFS gives stderr a tty without ops; gcc asks for the terminal width
fix_tty() { sed -i -E 's/if ?\(stream\.tty\.ops\.ioctl_tiocgwinsz\)/if(stream.tty.ops\&\&stream.tty.ops.ioctl_tiocgwinsz)/' "$@"; }

unpack() {
  cd $B
  rm -rf gcc binutils gmp mpfr mpc
  tar xf $S/gcc-7.3.0.tar.xz && mv gcc-7.3.0 gcc
  (cd gcc && patch -p1 < $P/avr-gcc-patches/atmel-patches-gcc.7.3.0-arduino2.patch)
  tar xf $S/avr-binutils.tar.bz2
  (cd binutils && for p in $P/binutils-patches/*.patch; do patch -p1 < $p; done)
  tar xf $S/gmp-6.1.0.tar.bz2 && mv gmp-6.1.0 gmp
  tar xf $S/mpfr-3.1.4.tar.bz2 && mv mpfr-3.1.4 mpfr
  tar xf $S/mpc-1.0.3.tar.gz && mv mpc-1.0.3 mpc
}

deps() {
  # gmp: no x86 asm under emcc
  rm -rf $B/gmp-b && mkdir $B/gmp-b && cd $B/gmp-b
  emconfigure ../gmp/configure --host=none --build=x86_64-pc-linux-gnu --disable-assembly --disable-shared --prefix=$D CC_FOR_BUILD=gcc
  emmake make -j$J && emmake make install
  rm -rf $B/mpfr-b && mkdir $B/mpfr-b && cd $B/mpfr-b
  emconfigure ../mpfr/configure --host=$HOST --build=x86_64-pc-linux-gnu --disable-shared --with-gmp=$D --prefix=$D
  emmake make -j$J && emmake make install
  rm -rf $B/mpc-b && mkdir $B/mpc-b && cd $B/mpc-b
  emconfigure ../mpc/configure --host=$HOST --build=x86_64-pc-linux-gnu --disable-shared --with-gmp=$D --with-mpfr=$D --prefix=$D
  emmake make -j$J && emmake make install
}

binutils() {
  rm -rf $B/binutils-b && mkdir $B/binutils-b && cd $B/binutils-b
  # binutils calls functions through pointers of a different type (fine natively, traps in wasm)
  CFLAGS="-w -O2" CXXFLAGS="-w -O2" LDFLAGS="$EMLD -sEMULATE_FUNCTION_POINTER_CASTS=1" CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++ \
  emconfigure ../binutils/configure --host=$HOST --build=x86_64-pc-linux-gnu --target=avr \
    --disable-nls --disable-doc --disable-werror --disable-libdecnumber --disable-gdb \
    --disable-readline --disable-sim --disable-plugins --disable-shared
  emmake make -j$J all-gas all-ld all-binutils
  cp gas/as-new $OUT/as.js; cp gas/as-new.wasm $OUT/
  cp ld/ld-new $OUT/ld.js; cp ld/ld-new.wasm $OUT/
  cp binutils/objcopy $OUT/objcopy.js; cp binutils/objcopy.wasm $OUT/
  fix_tty $OUT/as.js $OUT/ld.js $OUT/objcopy.js
}

gcc_() {
  # avr-objdump/avr-readelf on PATH: configure needs them to check the .loc/.cfi probes
  export PATH="$PATH:$AVR_NATIVE/bin"
  rm -rf $B/gcc-b && mkdir $B/gcc-b && cd $B/gcc-b
  CFLAGS="-w -O2" CXXFLAGS="-w -O2 -std=gnu++98" LDFLAGS="$EMLD" CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++ \
  CFLAGS_FOR_BUILD="-O2" CXXFLAGS_FOR_BUILD="-O2 -std=gnu++98" \
  emconfigure ../gcc/configure --host=$HOST --build=x86_64-pc-linux-gnu --target=avr \
    --enable-fixed-point --enable-languages=c,c++ --disable-nls --disable-libssp --disable-libada \
    --disable-shared --with-avrlibc=yes --with-dwarf2 --disable-doc --disable-plugin --disable-lto \
    --with-gmp=$D --with-mpfr=$D --with-mpc=$D \
    --with-as=$AVR_NATIVE/avr/bin/as --with-ld=$AVR_NATIVE/avr/bin/ld
  # -k: all-gcc also links gcov-tool, which needs ftw (not in emscripten); we only need cc1/cc1plus.
  # Must go through the top level: it passes the native build compiler on to the generator programs.
  emmake make -k -j$J all-gcc || true
  test -f gcc/cc1.wasm && test -f gcc/cc1plus.wasm
  cp gcc/cc1 $OUT/cc1.js; cp gcc/cc1.wasm $OUT/
  cp gcc/cc1plus $OUT/cc1plus.js; cp gcc/cc1plus.wasm $OUT/
  fix_tty $OUT/cc1.js $OUT/cc1plus.js
}

# Arduino's ctags fork (what arduino-cli uses to find the sketch's functions for prototypes).
# Builds a node variant (build/out, NODERAWFS) and a browser variant (build/out-web).
ctags() {
  rm -rf $B/ctags-b && cp -r $S/ctags-5.8-arduino11 $B/ctags-b && cd $B/ctags-b
  CFLAGS="-w -O2" emconfigure ./configure --host=$HOST --build=x86_64-pc-linux-gnu --disable-external-sort
  emmake make -j$J ctags LDFLAGS="$EMLD"
  cp ctags $OUT/ctags.js; cp ctags.wasm $OUT/ctags.wasm; fix_tty $OUT/ctags.js
  rm -f ctags ctags.wasm
  emmake make ctags LDFLAGS="$WEBLD"
  mkdir -p $B/out-web; cp ctags $B/out-web/ctags.mjs; cp ctags.wasm $B/out-web/ctags.wasm
}

# Browser variant: relinks the already compiled programs as ES module factories for a Web Worker.
# One instance per run (gcc keeps global state between runs); files live in MEMFS.
# Overwrites the node binaries in the build dirs (copies stay in build/out).
web() {
  local WEB=$B/out-web; mkdir -p $WEB
  local L="$WEBLD"
  local FPC="-sEMULATE_FUNCTION_POINTER_CASTS=1"
  cd $B/binutils-b
  rm -f gas/as-new* ld/ld-new* binutils/objcopy binutils/objcopy.wasm
  emmake make -C gas as-new LDFLAGS="$L $FPC"
  emmake make -C ld ld-new LDFLAGS="$L $FPC"
  emmake make -C binutils objcopy LDFLAGS="$L $FPC"
  cp gas/as-new $WEB/as.mjs; cp gas/as-new.wasm $WEB/as.wasm
  cp ld/ld-new $WEB/ld.mjs; cp ld/ld-new.wasm $WEB/ld.wasm
  cp binutils/objcopy $WEB/objcopy.mjs; cp binutils/objcopy.wasm $WEB/objcopy.wasm
  cd $B/gcc-b
  rm -f gcc/cc1 gcc/cc1.wasm gcc/cc1plus gcc/cc1plus.wasm
  # generators are already built natively; this only relinks
  emmake make -C gcc cc1 cc1plus LDFLAGS="$L" CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++
  cp gcc/cc1 $WEB/cc1.mjs; cp gcc/cc1.wasm $WEB/cc1.wasm
  cp gcc/cc1plus $WEB/cc1plus.mjs; cp gcc/cc1plus.wasm $WEB/cc1plus.wasm
}

case "${1:-all}" in
  unpack) unpack;; deps) deps;; binutils) binutils;; gcc) gcc_;; web) web;; ctags) ctags;;
  all) unpack; deps; binutils; gcc_; web; ctags;;
esac
