const { defineConfig } = require('@playwright/test')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

if (!process.env.SCAN_DIST) throw new Error('Set SCAN_DIST to the built scanner directory')
const dist = fs.realpathSync(process.env.SCAN_DIST)
if (dist === fs.realpathSync(path.join(__dirname, '..')) || /^(\.git|catalog)$/i.test(path.basename(dist))) {
  throw new Error('SCAN_DIST must point to a standalone preview build')
}

// Reject private directories before descending. Python's static server also follows links.
function checkDirectory(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  if (entries.some(entry => /^(\.git|catalog)$/i.test(entry.name))) {
    throw new Error('SCAN_DIST must not contain .git or catalog')
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) throw new Error('SCAN_DIST must not contain symbolic links')
    if (entry.isDirectory()) checkDirectory(path.join(dir, entry.name))
  }
}

checkDirectory(dist)
if (!fs.statSync(path.join(dist, 'index.html')).isFile()) throw new Error('Missing SCAN_DIST/index.html')

const port = process.env.SCAN_PORT ?? '14173'
if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('Invalid SCAN_PORT: expected 1..65535')
const workers = process.env.SCAN_WORKERS ?? '2'
if (!/^[1-4]$/.test(workers)) throw new Error('Invalid SCAN_WORKERS: expected 1..4')
const baseURL = 'http://127.0.0.1:' + Number(port)

module.exports = defineConfig({
  testMatch: '*.spec.cjs',
  workers: Number(workers),
  outputDir: path.join(os.tmpdir(), 'hookah-playwright-' + randomUUID()),
  use: {
    baseURL,
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
    launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] },
  },
  webServer: {
    cwd: dist,
    command: 'python3 -I -m http.server ' + Number(port) + ' --bind 127.0.0.1',
    url: baseURL,
    reuseExistingServer: false,
    stderr: 'ignore',
  },
})
