// AVR compiler in the browser: Arduino's avr-gcc 7.3.0 (cc1plus, as, ld, objcopy) as wasm.
// Use it inside a Web Worker. compile() takes the sketch files and returns the HEX.
// Compiled wasm modules and the file bundle stay in memory between builds; every tool run gets a
// fresh instance (gcc keeps global state between runs) with the files written into its MEMFS.

import { preprocessSketch, CTAGS_ARGS } from './preprocess.js'

export const BOARDS = {
  uno: { mcu: 'atmega328p', arch: 'avr5', nflash: 1, data: '0x800100', variant: 'standard', define: 'ARDUINO_AVR_UNO' },
  nano: { mcu: 'atmega328p', arch: 'avr5', nflash: 1, data: '0x800100', variant: 'eightanaloginputs', define: 'ARDUINO_AVR_NANO' },
  mega: { mcu: 'atmega2560', arch: 'avr6', nflash: 4, data: '0x800200', variant: 'mega', define: 'ARDUINO_AVR_MEGA2560' },
  // Adafruit Circuit Playground Classic (adafruit:avr:circuitplay32u4cat): 8 MHz, USB ids from its boards.txt
  circuitplay: { mcu: 'atmega32u4', arch: 'avr5', nflash: 1, data: '0x800100', variant: 'circuitplay32u4', define: 'ARDUINO_AVR_CIRCUITPLAY',
    fcpu: '8000000L', extra: ['-DUSB_VID=0x239A', '-DUSB_PID=0x8011', '-DUSB_MANUFACTURER="Adafruit"', '-DUSB_PRODUCT="Circuit Playground"'] },
  // Arduino UNO WiFi Rev2 (arduino:megaavr:uno2018, ATmega328 emulation on): its own core under /megaavr,
  // the program after the 512-byte boot section
  unowifi: { mcu: 'atmega4809', arch: 'avrxmega3', nflash: 1, data: '0x802800', variant: 'uno2018', define: 'ARDUINO_AVR_UNO_WIFI_REV2',
    hw: '/megaavr', variantObject: true, coreInc: ['/megaavr/cores/arduino/api/deprecated'], archDefine: 'ARDUINO_ARCH_MEGAAVR', devLib: 'm4809',
    extra: ['-DUNO_WIFI_REV2_328MODE', '-DMILLIS_USE_TIMERB3'], ld: ['--defsym=__RODATA_PM_OFFSET__=0x4000', '--section-start=.text=0x200'] },
}
const DEVICE_MACRO = { atmega328p: '__AVR_ATmega328P__', atmega2560: '__AVR_ATmega2560__', atmega32u4: '__AVR_ATmega32U4__',
  atmega4809: '__AVR_ATmega4809__' }
const GCCLIB = '/tc/lib/gcc/avr/7.3.0'

export class CompileError extends Error {
  constructor(log) { super('compile failed'); this.log = log }
}

const base = new URL('./', import.meta.url)
const loaded = {}             // file or tool name -> Promise of its contents

// a failed download is not kept, so the next compile tries again
const once = (key, load) => (loaded[key] ||= load().catch(e => { delete loaded[key]; throw e }))

async function fetchOk(name) {
  const r = await fetch(new URL(name, base))
  if (!r.ok) throw new Error(`${name}: ${r.status}`)
  return r
}

// file bundle: u32 index length, JSON {path: [offset, length]}, data (made by pack.py / harvest.py), gzipped.
// Unpacked here unless the server already did (Content-Encoding: gzip): then the gzip magic is gone.
function loadBundle(name) {
  return once(name, () => fetchOk(name).then(async r => {
    const raw = await r.arrayBuffer()
    const head = new Uint8Array(raw, 0, 2)
    if (head[0] !== 0x1f || head[1] !== 0x8b) return raw
    return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  }).then(buf => {
    const n = new DataView(buf).getUint32(0, true)
    const index = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)))
    const files = {}
    for (const [path, [off, len]] of Object.entries(index)) files[path] = new Uint8Array(buf, 4 + n + off, len)
    return files
  }))
}
const loadSysroot = () => loadBundle('sysroot.bin.gz')
const loadLibManifest = () => once('libs/libs.json', () => fetchOk('libs/libs.json').then(r => r.json()))

function loadTool(name) {
  return once(`${name}.wasm`, () => Promise.all([
    import(new URL(`${name}.mjs`, base).href),
    WebAssembly.compileStreaming(fetchOk(`${name}.wasm`)),
  ]).then(([m, module]) => ({ factory: m.default, module })))
}

/** Loads everything a build needs, so the first compile is not slower than the rest. */
export function preload() {
  return Promise.all([loadSysroot(), loadLibManifest(), ...['cc1plus', 'as', 'ld', 'objcopy', 'ctags'].map(loadTool)])
}

async function run(name, args, files, outputs) {
  const { factory, module } = await loadTool(name)
  let log = '', stdout = ''
  const m = await factory({
    instantiateWasm(imports, done) { WebAssembly.instantiate(module, imports).then(i => done(i)); return {} },
    print: s => { log += s + '\n'; stdout += s + '\n' },
    // Emscripten's own notes (unsupported prlimit/getrusage) are not compiler output
    printErr: s => { if (!s.startsWith('warning: unsupported syscall')) log += s + '\n' },
  })
  for (const [path, data] of Object.entries(files)) {
    m.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')) || '/')
    m.FS.writeFile(path, data)
  }
  let code
  try { code = m.callMain(args) } catch (e) {
    if (typeof e?.status !== 'number') throw e     // ExitStatus from exit(); anything else is a crash
    code = e.status
  }
  const out = {}
  for (const p of outputs) { try { out[p] = m.FS.readFile(p) } catch {} }
  return { code, log, stdout, out }
}

const toolArgs = (b, libInc = []) => ({
  // the native avr-gcc driver's sub-commands (avr-g++ -###) for arduino-cli's recipes, -flto removed
  inc: [...[...(b.coreInc ?? []), `${b.hw ?? '/hw'}/cores/arduino`, `${b.hw ?? '/hw'}/variants/${b.variant}`, ...libInc].flatMap(i => ['-I', i]),
    '-imultilib', b.arch, '-iprefix', `${GCCLIB}/`],
  defs: [`-D${DEVICE_MACRO[b.mcu]}`, `-D__AVR_DEVICE_NAME__=${b.mcu}`, ...(b.devLib ? [`-D__AVR_DEV_LIB_NAME__=${b.devLib}`] : []),
    `-DF_CPU=${b.fcpu ?? '16000000L'}`, '-DARDUINO=10607', `-D${b.define}`, `-D${b.archDefine ?? 'ARDUINO_ARCH_AVR'}`, ...(b.extra ?? [])],
  mcu: [`-mn-flash=${b.nflash}`, '-mno-skip-bug'],
})

const CPP_FLAGS = ['-g', '-Os', '-Wno-error=narrowing', '-w', '-std=gnu++11', '-fpermissive', '-fno-exceptions',
  '-ffunction-sections', '-fdata-sections', '-fno-threadsafe-statics', '-fno-rtti', '-fno-enforce-eh-specs']
const C_FLAGS = ['-g', '-Os', '-w', '-std=gnu11', '-ffunction-sections', '-fdata-sections']

const enc = s => new TextEncoder().encode(s)
const dec = b => new TextDecoder().decode(b)

/**
 * Compiles an Arduino sketch like arduino-cli (same preprocessing, same flags, no LTO).
 * @param {string} board  key of BOARDS
 * @param {{files: {name: string, content: string}[], main?: string}} sketch  as module-station-flasher sends it
 * @returns {Promise<{hex: string, log: string, times: object}>}  throws CompileError(log)
 */
export async function compile(board, { files, main }) {
  const b = BOARDS[board]
  if (!b) throw new Error(`unknown board ${board}`)
  const inos = files.filter(f => f.name.endsWith('.ino'))
  main ??= inos.length === 1 ? inos[0].name : undefined
  if (!main || !inos.some(f => f.name === main)) throw new Error('name the main .ino file')
  const bad = files.find(f => !/\.(ino|h|hpp|cpp|c)$/.test(f.name) || f.name.includes('/'))
  if (bad) throw new CompileError(`${bad.name}: only .ino, .h, .hpp, .cpp and .c files in the sketch folder are supported`)
  // the merged .ino files become <main>.cpp
  if (files.some(f => f.name === `${main}.cpp`)) throw new CompileError(`${main}.cpp: rename this file, the sketch's .ino files are compiled under that name`)

  // the compile server builds in a folder named after the main file and shows paths as sketch/x.ino
  const dir = main.slice(0, -'.ino'.length)
  const mainPath = `${dir}/${main}`
  const [sys, manifest] = await Promise.all([loadSysroot(), loadLibManifest()])
  const times = {}
  // libraries in arduino-cli's discovery order; their headers go into every compiler run
  const found = [], libFiles = {}
  const useLib = async f => {
    // the library's own files don't compile for this board: arduino-cli's errors from its reference build
    if (manifest.libs[f].errors?.[board]) throw new CompileError(manifest.libs[f].errors[board].join('\n') + '\n')
    found.push(f)
    for (const [p, data] of Object.entries(await loadBundle(`libs/${f}.${board}.bin.gz`))) libFiles[p] = data
  }
  // a library's include folders, or the ones of this board's own copy (a platform's Wire, SPI, …)
  const args = () => toolArgs(b, found.flatMap(f => manifest.libs[f].incs?.[board] ?? manifest.libs[f].inc))
  const headers = () => Object.fromEntries(Object.entries(libFiles).filter(([p]) => p.startsWith('/lib/')))
  let log = ''
  const step = async (key, name, args, inputs, outputs) => {
    const t = performance.now()
    const r = await run(name, args, inputs, outputs)
    times[key] = (times[key] || 0) + Math.round(performance.now() - t)
    log += r.log
    if (r.code !== 0) throw new CompileError(log)
    return r
  }
  // headers and extra sources next to the sketch, each tagged with where it came from (sketchCopyAdditionalFiles)
  const extra = files.filter(f => !f.name.endsWith('.ino'))
  const sketchDir = Object.fromEntries(extra.map(f => [`/s/${f.name}`, enc(`#line 1 "${dir}/${f.name}"\n` + f.content)]))

  // Library discovery like arduino-cli: preprocess (always as C++, -E -CC); when a header is missing,
  // add the library that provides it and try again.
  const discover = async (name, text) => {
    for (;;) {
      const a = args(), t = performance.now()
      const r = await run('cc1plus', ['-E', '-quiet', '-CC', ...a.inc, ...a.defs, `/s/${name}`, '-o', '/pre.cpp',
        ...a.mcu, `-mmcu=${b.arch}`, '-std=gnu++11', '-Wno-error=narrowing', '-w', '-w', '-fpermissive', '-fno-exceptions',
        '-ffunction-sections', '-fdata-sections', '-fno-threadsafe-statics', '-g', '-fworking-directory', '-Os',
        ...a.mcu, '-fno-rtti', '-fno-enforce-eh-specs', '-fno-exceptions'],
        { ...sys, ...headers(), ...sketchDir, [`/s/${name}`]: enc(text) }, ['/pre.cpp'])
      times.preprocess = (times.preprocess || 0) + Math.round(performance.now() - t)
      const missing = r.code !== 0 && /fatal error: (\S+): No such file or directory/.exec(r.log)?.[1]
      const lib = missing && manifest.headers[missing]
      // a library not there for this board (another platform's HID) stays a missing header, as in arduino-cli
      if (!lib || found.includes(lib) || manifest.libs[lib].missing?.includes(board)) return { code: r.code, log: r.log, out: r.out['/pre.cpp'] ? dec(r.out['/pre.cpp']) : '' }
      await useLib(lib)
    }
  }

  const pre = await preprocessSketch(Object.fromEntries(inos.map(f => [`${dir}/${f.name}`, f.content])), mainPath, {
    // the main file's last discovery run is exactly the preprocessor output ctags needs
    gccE: merged => discover(`${main}.cpp`, merged),
    ctags: async text => {
      const t = performance.now()
      // bare file name: ctags puts the input file's folder in front of relative #line names
      const r = await run('ctags', [...CTAGS_ARGS, 'sketch_merged.cpp'], { '/sketch_merged.cpp': enc(text) }, [])
      times.ctags = Math.round(performance.now() - t)
      return r.stdout
    },
  })
  if (pre.error !== undefined) throw new CompileError(pre.error)
  for (const f of extra.filter(f => /\.(cpp|c)$/.test(f.name)).sort((x, y) => (x.name < y.name ? -1 : 1))) {
    const r = await discover(f.name, `#line 1 "${dir}/${f.name}"\n` + f.content)
    if (r.code !== 0) throw new CompileError(r.log)
  }
  // then the libraries' own sources, in the order the libraries were found (precomputed per library)
  for (let i = 0; i < found.length; i++) {
    for (const dep of manifest.libs[found[i]].boardDeps?.[board] ?? manifest.libs[found[i]].deps) if (!found.includes(dep)) await useLib(dep)
  }
  const a = args()

  // arduino-cli compiles the build/sketch folder in name order and links the objects in that order
  const sources = [[`${main}.cpp`, pre.source], ...extra.filter(f => /\.(cpp|c)$/.test(f.name))
    .map(f => [f.name, `#line 1 "${dir}/${f.name}"\n` + f.content])].sort((x, y) => (x[0] < y[0] ? -1 : 1))
  const objects = {}
  for (const [name, text] of sources) {
    const c = name.endsWith('.c')
    const src = `/s/${name}`, asm = `/s/${name}.s`, obj = `/s/${name}.o`
    const cc = await step(c ? 'cc1' : 'cc1plus', c ? 'cc1' : 'cc1plus', ['-quiet', ...a.inc, ...a.defs, src, ...a.mcu,
      '-quiet', '-dumpbase', name, `-mmcu=${b.arch}`, '-auxbase-strip', obj, ...(c ? C_FLAGS : CPP_FLAGS), '-o', asm],
      { ...sys, ...headers(), ...sketchDir, [src]: enc(text) }, [asm])
    const as = await step('as', 'as', [`-mmcu=${b.arch}`, '-mno-skip-bug', '-o', obj, asm], { [asm]: cc.out[asm] }, [obj])
    objects[obj] = as.out[obj]
  }
  // link order: sketch objects, each library's objects (discovery order), the variant's object, core
  const libObjects = found.flatMap(f => manifest.libs[f].objects[board])
  const A = '/tc/avr/lib'
  // b.ld before the script: it reads __RODATA_PM_OFFSET__ with DEFINED(), which sees only earlier assignments
  const ld = await step('ld', 'ld', [...(b.ld ?? []),
    '-T', `${A}/ldscripts/${b.arch}.xn`, `-m${b.arch}`, '-Tdata', b.data, '-o', '/s/sketch.elf',
    `${A}/${b.arch}/crt${b.mcu}.o`, `-L${GCCLIB}/${b.arch}`, `-L${A}/${b.arch}`, `-L${GCCLIB}`, `-L${A}`,
    '--gc-sections', ...Object.keys(objects), ...libObjects, ...(b.variantObject ? [`/core/${board}.o`] : []), `/core/${board}.a`,
    '-lm', '--start-group', '-lgcc', '-lm', '-lc', `-l${b.mcu}`, '--end-group',
  ], { ...sys, ...libFiles, ...objects }, ['/s/sketch.elf'])
  const oc = await step('objcopy', 'objcopy', ['-O', 'ihex', '-R', '.eeprom', '/s/sketch.elf', '/s/sketch.hex'],
    { '/s/sketch.elf': ld.out['/s/sketch.elf'] }, ['/s/sketch.hex'])
  return { hex: dec(oc.out['/s/sketch.hex']), log, times, source: pre.source, libraries: found.map(f => manifest.libs[f].name) }
}
