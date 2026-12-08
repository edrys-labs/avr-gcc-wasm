# avr-gcc-wasm

Arduino's AVR toolchain as WebAssembly: compiles Arduino sketches for the Uno, Nano, Mega 2560, Uno WiFi Rev2 and Adafruit Circuit Playground Classic in the browser,
with no server. The result is the same as the Arduino IDE's (arduino-cli's) without link-time optimisation:
the same compiler (avr-gcc 7.3.0 with Atmel's and Arduino's patches), the same preprocessing, core and libraries.

It is used by the edrys-Lite module [module-station-flasher](https://github.com/edrys-labs/module-station-flasher),
which compiles students' code at a station and flashes the board over Web Serial.

## Using it

The compiler is published at `https://edrys-labs.github.io/avr-gcc-wasm/v1/`. Run it in a Web Worker:

```js
// compile-worker.js, loaded with new Worker(url, { type: 'module' })
import { compile, preload, CompileError } from 'https://edrys-labs.github.io/avr-gcc-wasm/v1/compiler.js'

await preload()   // optional: fetches the tools and the core now instead of at the first compile
try {
  const { hex, log, times } = await compile('uno', {
    files: [{ name: 'sketch.ino', content: 'void setup() {}\nvoid loop() {}\n' }],
    main: 'sketch.ino',   // optional with a single .ino file
  })
  // hex: Intel HEX text, as arduino-cli writes it
} catch (error) {
  if (error instanceof CompileError) console.log(error.log)   // the compiler's messages
  else throw error
}
```

| | |
|---|---|
| Boards | `uno`, `nano` (both bootloaders: same program), `mega`, `circuitplay` (Adafruit Circuit Playground Classic, `adafruit:avr:circuitplay32u4cat` 1.4.15), `unowifi` (Uno WiFi Rev2, `arduino:megaavr:uno2018` 1.8.8, with the IDE's default ATmega328 emulation) |
| Files | `.ino` (several are merged as the IDE does), `.h`, `.hpp`, `.cpp`, `.c`; no folders, no `.S` |
| Libraries | the 40 in [arduino/libraries.txt](arduino/libraries.txt) and the core's own (EEPROM, HID, SPI, SoftwareSerial, Wire), found from the sketch's `#include` |
| Errors | as arduino-cli prints them; files are named `<main file without .ino>/<file>`, e.g. `sketch/sketch.ino:3:1` |
| Download | about 6 MB compressed (cc1plus, as, ld, objcopy, ctags, the core); each library on first use (most a few KB, FastLED 5 MB, U8g2 4 MB); `cc1` (3.7 MB) only for `.c` files |
| Speed | 0.1–0.3 s per sketch in Chrome once loaded; 2–3 s with FastLED or U8g2 |

A worker script must come from the page's own origin. A page elsewhere creates the worker from a small script
on its own origin, as above, which imports `compiler.js` from here (GitHub Pages allows that: it sends CORS
headers). `/v1/` keeps this interface; a change that breaks it gets `/v2/`.

### Differences from the Arduino IDE

Programs are about 16 % bigger (up to 35 % with FastLED; measured on edrys lab sketches): link-time
optimisation needs a compiler plugin that can't run in WebAssembly. Everything else is the same; see *Tests*.

## How it works

`compile()` does in the browser what arduino-cli does:

1. merges the `.ino` files and adds `#include <Arduino.h>` (arduino-cli's `sketchMergeSources`);
2. finds the libraries: runs the preprocessor, and when a header is missing adds the library that provides it
   and runs it again (arduino-cli's library discovery);
3. runs ctags on the result and adds the missing function prototypes ([web/preprocess.js](web/preprocess.js),
   a port of arduino-cli 1.1.1's preprocessor);
4. compiles the sketch and its `.cpp`/`.c` files with `cc1plus`/`cc1` and `as`, with the flags of
   arduino:avr 1.8.6 without `-flto`;
5. links with `ld` against the prebuilt core and library objects, in arduino-cli's order, and writes the HEX with
   `objcopy`.

Each tool runs in a fresh WebAssembly instance (gcc keeps global state between runs) with its files in memory;
the compiled modules and the downloaded files stay loaded between compiles.

The core (`core.a`) and the libraries are not compiled in the browser: they are built once by arduino-cli
without LTO and shipped as objects, one bundle per library and board. Only a sketch's own files are compiled.

## Building

Needs Linux with Docker, Python 3, curl and Node.js. One command builds everything from scratch (about 30
minutes on 8 cores):

```sh
./build-all.sh      # -> build/dist/ (what gets published) and build/web-test/cases.json
npm install --ignore-scripts && npx playwright install chromium
npm test            # every test case in Chromium against arduino-cli's results
```

The steps:

| Script | Does |
|--------|------|
| [fetch.sh](fetch.sh) | downloads the sources into `src/` and checks their SHA-256: GCC 7.3.0, GMP, MPFR, MPC, Atmel's binutils 2.26, Arduino's patches ([toolchain-avr](https://github.com/arduino/toolchain-avr) 7.3.0-atmel3.6.1-arduino7) and ctags 5.8-arduino11 |
| [arduino.sh](arduino.sh) | builds [arduino/Dockerfile](arduino/Dockerfile) (arduino-cli 1.1.1, arduino:avr 1.8.6, adafruit:avr 1.4.15, arduino:megaavr 1.8.8, the pinned libraries) and copies its `/opt/arduino` to `build/arduino` |
| [run.sh](run.sh) `all` | builds `cc1`, `cc1plus`, `as`, `ld`, `objcopy` and `ctags` with Emscripten 3.1.74 ([Dockerfile](Dockerfile), [build.sh](build.sh)) |
| [libs/jobs.py](libs/jobs.py), [libs/build-libs.sh](libs/build-libs.sh) | arduino-cli builds in the Arduino image: `core.a` per board, every library, the test sketches |
| [web/pack.py](web/pack.py) | `sysroot.bin.gz`: headers, avr-libc, libgcc, linker scripts, `core.a` |
| [libs/harvest.py](libs/harvest.py) | `libs/libs.json` (which header belongs to which library, include folders, link order) and the library bundles |
| [test/make-cases.py](test/make-cases.py) | test cases from arduino-cli's results |

To change the libraries, edit [arduino/libraries.txt](arduino/libraries.txt) (name@version, dependencies
included) and run `./build-all.sh` again.

What the build had to work around (Emscripten and GCC 7, finding the libraries) is commented in the scripts.

### Publishing

[.github/workflows/pages.yml](.github/workflows/pages.yml) runs `build-all.sh` and `npm test` on every push and
pull request, and on `main` publishes `build/dist` to GitHub Pages as `/v1/`. The wasm tools are cached until
one of the scripts that make them changes (`fetch.sh`, `Dockerfile`, `build.sh`, `run.sh`, `arduino.sh`,
`arduino/Dockerfile`); with the cache a run takes minutes, without it about an hour.
`SKIP_TOOLS=1 ./build-all.sh` does the same locally: it keeps the tools in `build/out-web`.

## Tests

`npm test` opens [web/test.html](web/test.html) in Chromium and compiles every case of
`build/web-test/cases.json` with the published files (`build/dist/`). A case passes when the browser makes the
same as arduino-cli: the same preprocessed `.ino.cpp` and the same HEX, or for a sketch that doesn't compile the
same error lines. The cases are the sketches in [test/sketches](test/sketches) (edrys lab sketches and edge
cases of the preprocessing: several `.ino` files, static functions, templates, default arguments, function
pointers, `extern "C"`, `.h`/`.cpp`/`.c` files, CRLF, sketches that must fail) and one sketch per library, each
for the Uno, Nano and Mega.

On the Mega only the source is compared: arduino-cli links with the LTO plugin loaded, which puts the unused
jump stubs (trampolines) in another order. [test/compare_build.py](test/compare_build.py) checks the Mega
step by step against the native tools instead.

## Licenses

This repository (scripts, `web/`, `libs/`, `test/`) is licensed under the GPL-3.0, see [LICENSE](LICENSE).
[web/preprocess.js](web/preprocess.js) is ported from [arduino-cli](https://github.com/arduino/arduino-cli)
(GPL-3.0).

The published files contain software under these licenses:

| Part | License |
|------|---------|
| avr-gcc 7.3.0 (`cc1`, `cc1plus`), GNU Binutils 2.26 (`as`, `ld`, `objcopy`) | GPL-3.0 |
| GMP, MPFR, MPC (inside `cc1` and `cc1plus`) | LGPL-3.0 |
| ctags 5.8-arduino11 (`ctags`) | GPL-2.0 |
| avr-libc, libgcc (in `sysroot.bin.gz`) | BSD-style (avr-libc), GPL-3.0 with the GCC Runtime Library Exception (libgcc) |
| Arduino AVR core 1.8.6, Arduino megaAVR core 1.8.8, Adafruit's circuitplay32u4 variant (in `sysroot.bin.gz`) | LGPL-2.1 |
| the libraries (in `libs/`) | their own licenses, as in each library's repository |

The sources they are built from are the ones [fetch.sh](fetch.sh) downloads, with the build scripts in this
repository.
