// Runs web/test.html in Chromium: every case in build/web-test/cases.json must give what arduino-cli
// gives (preprocessed source and HEX, or the same error lines). Exit code 1 on any difference.
//   node test/browser.mjs            headless
//   HEADED=1 node test/browser.mjs   visible
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.wasm': 'application/wasm', '.gz': 'application/gzip' }

const server = createServer(async (req, res) => {
  const path = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)))
  if (!path.startsWith(ROOT)) return res.writeHead(403).end()
  try {
    const body = await readFile(path)
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream' }).end(body)
  } catch {
    res.writeHead(404).end()
  }
}).listen(0, '127.0.0.1')
await new Promise((resolve) => server.once('listening', resolve))

const browser = await chromium.launch({ headless: !process.env.HEADED })
const page = await browser.newPage()
page.on('pageerror', (e) => console.log('page error:', e.message))
await page.goto(`http://127.0.0.1:${server.address().port}/web/test.html`)
await page.waitForFunction(() => window.__results?.done || window.__results?.error, null, { timeout: 30 * 60_000 })
const r = await page.evaluate(() => window.__results)
await browser.close()
server.close()

const bad = r.cases.filter((c) => !c.ok)
for (const c of bad) {
  const what = c.error ? c.error.slice(0, 600) : `source ${c.sameSource ? 'same' : 'differs'}, hex ${c.sameHex ? 'same' : 'differs'}`
  console.log(`FAIL ${c.name} ${c.board}: ${what}`)
}
const ms = r.cases.filter((c) => c.ms).map((c) => c.ms).sort((a, b) => a - b)
console.log(`${r.cases.length - bad.length} of ${r.cases.length} cases match arduino-cli` +
  (r.error ? ` (worker error: ${r.error})` : '') + `; load ${r.preloadMs} ms, median build ${ms[ms.length >> 1]} ms`)
process.exit(bad.length || r.error ? 1 : 0)
