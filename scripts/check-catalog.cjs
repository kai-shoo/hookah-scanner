// From the scanner root: node scripts/preview.mjs /tmp/reader-build
// SCAN_DIST=/tmp/reader-build node scripts/check-catalog.cjs [project-root]
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const qrText = '4006381333931'

function prepare(root, temp) {
  const source = path.join(root, 'catalog')
  for (const file of ['config.ru', 'vendor/gems/bin/puma', 'tmp/test.sqlite3', 'app/assets/builds/tailwind.css']) {
    if (!fs.existsSync(path.join(source, file))) {
      throw Error('Missing catalog/' + file + '. Pass the project root with the local Rails catalog, installed gems, built CSS and an existing test database.')
    }
  }
  if (!process.env.SCAN_DIST) throw Error('Set SCAN_DIST to a standalone build from scripts/preview.mjs with the local #lookup integration')
  const dist = fs.realpathSync(process.env.SCAN_DIST)
  if (dist === root || !fs.existsSync(path.join(dist, 'index.html'))) throw Error('Expected a standalone SCAN_DIST')

  // ScansController reads Rails.root.parent. Keep the checkout and live storage outside it.
  const reader = path.join(temp, 'reader')
  fs.cpSync(dist, reader, { recursive: true, filter(file) {
    if (/^(\.git|catalog)$/i.test(path.basename(file)) || fs.lstatSync(file).isSymbolicLink()) {
      throw Error('Unsafe SCAN_DIST entry: ' + file)
    }
    return true
  } })
  const cwd = path.join(reader, 'catalog')
  fs.mkdirSync(path.join(cwd, 'tmp'), { recursive: true })
  for (const file of ['app', 'config', 'config.ru', 'Gemfile', 'Gemfile.lock', 'tmp/test.sqlite3', 'tmp/test.sqlite3-wal']) {
    const from = path.join(source, file)
    if (file.endsWith('-wal') && !fs.existsSync(from)) continue
    fs.cpSync(from, path.join(cwd, file), { recursive: true })
  }
  return { cwd, gems: path.join(source, 'vendor/gems') }
}

function start({ cwd, gems }) {
  // Skip config/puma.rb (Solid Queue) and bin/local (installs and db:prepare).
  const server = spawn('ruby', ['-rbundler/setup', '-S', 'puma', '--no-config',
    '--bind', 'tcp://127.0.0.1:0', '--pidfile', 'tmp/check.pid'], {
    cwd, stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      PATH: gems + '/bin:' + process.env.PATH, HOME: cwd, GEM_HOME: gems,
      BUNDLE_PATH_SYSTEM: 'true', BUNDLE_FROZEN: 'true', RAILS_ENV: 'test', RACK_ENV: 'test'
    }
  })
  const closed = new Promise(resolve => server.once('close', resolve))
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Puma startup timeout')), 30000)
    server.once('error', reject)
    server.once('close', code => {
      clearTimeout(timer)
      reject(Error('Puma exited: ' + code))
    })
    let output = ''
    server.stdout.on('data', chunk => {
      output += chunk
      const match = output.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)\s/)
      if (match) {
        clearTimeout(timer)
        resolve(match[1])
      }
    })
  })
  async function stop() {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    server.kill('SIGTERM')
    const timer = setTimeout(() => server.kill('SIGKILL'), 5000)
    await closed
    clearTimeout(timer)
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  return { ready, stop }
}

async function check(browser, origin, width, photo, expect) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(10000)
  const posts = [], errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.context().route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin && request.method() === 'GET') return route.continue()
    if (url.href === origin + '/scanner' && request.method() === 'POST') {
      posts.push(new URLSearchParams(request.postData()).getAll('raw_code'))
      return route.fulfill({ status: 204 })
    }
    errors.push(request.method() + ' ' + url.href)
    return route.abort()
  })
  const response = await page.goto(origin + '/scanner')
  assert.equal(response.status(), 200)
  await expect(page).toHaveURL(origin + '/scanner')
  await expect(page.locator('#reader')).toHaveAttribute('src', '/reader/index.html')
  const reader = page.frameLocator('#reader')
  const raw = page.locator('#raw_code')
  await expect(raw).toHaveValue('')
  await expect(reader.locator('#photo')).toBeVisible()
  assert.ok(page.frame({ url: origin + '/reader/index.html' }))
  await expect(reader.locator('script[src*="telegram" i]')).toHaveCount(0)
  assert.deepEqual(errors, [], 'Reader startup failed. Build SCAN_DIST with the local initTelegram and #lookup changes. ' + errors.join(', '))
  for (const selector of ['header', 'h1', '.history', '#series-tools']) {
    await expect(reader.locator(selector)).toBeHidden()
  }
  await page.evaluate(() => {
    window.lookups = []
    window.addEventListener('message', event => {
      if (event.origin === location.origin && event.source === document.querySelector('#reader').contentWindow &&
          event.data?.kind === 'catalog-lookup') window.lookups.push(event.data.text)
    })
  })

  const codes = []
  async function lookup(type, text) {
    const dialog = reader.getByRole('dialog', { name: type, exact: true })
    await expect(dialog.locator('pre')).toHaveText(text, { timeout: 15000 })
    await expect(reader.locator('#delete-record')).toBeHidden()
    await expect(reader.locator('#history-tools')).toBeHidden()
    assert.equal(posts.length, codes.length)
    await dialog.locator('#lookup').click()
    codes.push(text)
    await expect(raw).toHaveValue(text)
    await expect.poll(() => posts).toEqual(codes.map(code => [code]))
    assert.deepEqual(await page.evaluate(() => window.lookups), codes)
    await expect(dialog).toBeHidden()
  }

  await reader.locator('input[type=file]').setInputFiles(photo)
  await lookup('QR', qrText)
  const gtin = '04006381333931'
  await reader.getByLabel('Номер EAN-13 или GTIN-14').fill(gtin)
  await reader.getByRole('button', { name: 'Ввести' }).click()
  await expect(reader.locator('#details')).toContainText('Контрольная цифра 1 верна')
  await lookup('GTIN-14', gtin)
  assert.deepEqual(errors, [])
  await page.close()
  console.log(width + 'px OK: embedded reader, QR and GTIN-14, two POSTs intercepted')
}

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hookah-catalog-'))
  try {
    const app = prepare(fs.realpathSync(process.argv[2] || process.cwd()), temp)
    const { chromium, expect } = require('@playwright/test')
    const buffer = await require('qrcode').toBuffer(qrText, { width: 512 })
    const photo = { name: 'code.png', mimeType: 'image/png', buffer }
    const server = start(app)
    try {
      const origin = await server.ready
      console.log('Rails test ' + origin)
      const browser = await chromium.launch()
      try {
        for (const width of [320, 390, 1280]) await check(browser, origin, width, photo, expect)
      } finally {
        await browser.close()
      }
    } finally {
      await server.stop()
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
