// Test harness worker: compiles the reference cases and compares with arduino-cli's HEX.
// the published layout (build-all.sh): compiler.js finds its files next to itself
import { compile, preload } from '../build/dist/compiler.js'

onmessage = async ({ data: cases }) => {
  const t0 = performance.now()
  await preload()
  postMessage({ type: 'preload', ms: Math.round(performance.now() - t0) })
  for (const c of cases) {
    const t = performance.now()
    try {
      const r = await compile(c.board, { files: c.files, main: c.main })
      if (c.errors) throw Object.assign(new Error('unexpected success'), { log: undefined })
      // hex null: Mega, where arduino-cli's (LTO-plugin) link orders the unused trampoline stubs differently
      const sameSource = r.source === c.source, sameHex = c.hex === null || r.hex === c.hex
      postMessage({ type: 'case', name: c.name, board: c.board, ok: sameSource && sameHex, sameSource, sameHex,
        ms: Math.round(performance.now() - t), times: r.times,
        source: sameSource ? undefined : r.source, hex: sameHex ? undefined : r.hex })
    } catch (e) {
      // expected failure: same sketch error lines as arduino-cli (link errors: failing is enough)
      const lines = (e.log || '').split('\n').filter(l => / error: /.test(l) && !l.startsWith('/'))
      const ok = !!c.errors && e.log !== undefined && JSON.stringify(lines) === JSON.stringify(c.errors)
      postMessage({ type: 'case', name: c.name, board: c.board, ok, expectedFailure: !!c.errors,
        ms: Math.round(performance.now() - t), error: ok ? undefined : (e.log || String(e.stack || e)) })
    }
  }
  postMessage({ type: 'done' })
}
