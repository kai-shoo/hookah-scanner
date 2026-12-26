const { test, expect } = require('@playwright/test')
const QRCode = require('qrcode')

test.beforeEach(async ({ context, baseURL }) => {
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
})

async function photo(page, text) {
  const buffer = await QRCode.toBuffer(text, { width: 512 })
  await page.locator('input[type=file]').setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer })
}

const deadline = { timeout: 9000 }

for (const mode of ['Авто', 'Сравнить', 'Medium']) {
  test(mode + ' survives stalled Medium WASM and can retry', async ({ context, page, baseURL }) => {
    const blocked = []
    const pattern = '**/medium.wasm'
    await context.route(pattern, route => { blocked.push(route) })
    await page.goto(baseURL + '/scanner.html')
    await page.getByRole('button', { name: mode, exact: true }).click()
    await photo(page, 'first')
    await expect.poll(() => blocked.length).toBe(1)
    if (mode === 'Medium') {
      await expect(page.locator('#status')).toHaveText('Medium · недоступен', deadline)
      await expect(page.locator('#items button')).toHaveCount(0)
    } else {
      await expect(page.locator('dialog pre')).toHaveText('first', deadline)
      const lines = (await page.locator('#report').innerText()).split('\n')
      const readers = ['Medium · недоступен', 'ZXing · QR']
      if (mode === 'Сравнить') readers.push('Very High · QR', 'Turbo 8 · QR')
      expect(lines.slice(0, -1)).toEqual(readers.map(line => expect.stringContaining(line)))
      expect(lines.at(-1)).toMatch(/^От выбора фото до первого результата · \d+ мс$/)
      await page.locator('#close').click()
    }
    expect(blocked).toHaveLength(1)
    await context.unroute(pattern)
    await blocked[0].abort()
    await page.getByRole('button', { name: 'Medium', exact: true }).click()
    await photo(page, 'recovered')
    await expect(page.locator('dialog pre')).toHaveText('recovered')
  })
}

// Observe actual reader lifetimes and optionally hold Medium after warm-up.
async function watchReaders(page) {
  await page.addInitScript(() => {
    window.readers = []
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options)
        this.info = { name: options.name, reads: 0, stopped: false }
        window.readers.push(this.info)
      }
      postMessage(message, ...rest) {
        if (message.image?.width > 160) {
          this.info.reads++
          window.framesRead?.push({ name: this.info.name, image: message.image })
          if (window.hold && this.info.name === 'Medium') return
        }
        super.postMessage(message, ...rest)
      }
      terminate() {
        this.info.stopped = true
        super.terminate()
      }
    }
  })
}

test('a blocked ZXing decode is terminated and a fresh reader is reused', async ({ context, page, baseURL }) => {
  await watchReaders(page)
  const pattern = '**/vendor/zxing.js'
  await context.route(pattern, async route => {
    const response = await route.fetch()
    const body = await response.text() + `
      if (typeof document === 'undefined') {
        const read = ZXingWASM.readBarcodes
        ZXingWASM.readBarcodes = image => image.width > 160 ? new Promise(() => {}) : read(image)
      }`
    await route.fulfill({ response, body })
  })
  await page.goto(baseURL + '/scanner.html')
  await page.getByRole('button', { name: 'Сравнить' }).click()
  await photo(page, 'compared')
  await expect(page.locator('#report')).toContainText('ZXing · недоступен', deadline)
  await expect(page.locator('#report')).toContainText('Turbo 8 · QR')
  await page.locator('#close').click()
  await context.unroute(pattern)
  await page.getByRole('button', { name: 'ZXing' }).click()
  for (const text of ['retry', 'reuse']) {
    await photo(page, text)
    await expect(page.locator('dialog pre')).toHaveText(text)
    await page.locator('#close').click()
  }
  expect(await page.evaluate(() => readers.filter(r => r.name === 'ZXing'))).toEqual([
    { name: 'ZXing', reads: 1, stopped: true },
    { name: 'ZXing', reads: 2, stopped: false },
  ])
})

async function camera(page, blank = false) {
  const sources = await Promise.all(['old', 'new'].map(text => QRCode.toDataURL(text, { width: 512 })))
  await page.evaluate(({ sources, blank }) => {
    navigator.mediaDevices.enumerateDevices = async () =>
      ['a', 'b'].map(deviceId => ({ kind: 'videoinput', deviceId }))
    navigator.mediaDevices.getUserMedia = async ({ video }) => {
      const deviceId = video.deviceId?.exact || 'a'
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 512
      const image = new Image()
      image.src = sources[deviceId === 'a' ? 0 : 1]
      await image.decode()
      const stream = canvas.captureStream(10)
      const track = stream.getVideoTracks()[0]
      track.getSettings = () => ({ deviceId })
      function paint() {
        if (track.readyState !== 'live') return
        const ctx = canvas.getContext('2d')
        if (blank) ctx.fillRect(0, 0, 512, 512)
        else ctx.drawImage(image, 0, 0)
        requestAnimationFrame(paint)
      }
      paint()
      return stream
    }
  }, { sources, blank })
}

for (const series of [false, true]) {
  test('camera switch cancels a held frame in ' + (series ? 'series' : 'single scan'), async ({ page, baseURL }) => {
    await watchReaders(page)
    await page.goto(baseURL + '/scanner.html')
    await camera(page)
    if (series) await page.locator('.series-toggle').click()
    await page.evaluate(() => { window.hold = true })
    await page.locator('#start').click()
    await page.waitForFunction(() => readers.some(r => r.name === 'Medium' && r.reads))
    await page.evaluate(() => { window.hold = false })
    await page.getByRole('button', { name: 'Сменить камеру' }).click()
    await expect.poll(() => page.evaluate(() => readers.find(r => r.name === 'Medium').stopped),
      { timeout: 1500 }).toBe(true)
    await expect(page.locator(series ? '.series-code' : 'dialog pre')).toHaveText('new')
    await expect(page.locator('#items button span')).toHaveText(['new'])
    if (series) {
      await page.locator('#start').click()
      await expect(page.locator('video')).toHaveJSProperty('srcObject', null)
    }
  })
}

test('repeated camera misses give one stable hint without moving the controls', async ({ page, baseURL }) => {
  await watchReaders(page)
  await page.goto(baseURL + '/scanner.html')
  await page.setViewportSize({ width: 320, height: 640 })
  await camera(page, true)
  await page.evaluate(() => { window.hold = true })
  await page.locator('#start').click()
  const status = page.locator('#status')
  await expect(status).toHaveText('Наведите камеру на код')
  const top = async () => (await page.locator('#start').boundingBox()).y
  const initial = await top()
  await status.evaluate(el => {
    window.updates = []
    new MutationObserver(() => updates.push(el.textContent)).observe(el, { childList: true, subtree: true, characterData: true })
  })
  const hint = 'Поднесите код ближе и проверьте освещение'
  await expect(status).toHaveText(hint, { timeout: 15000 })
  await page.waitForFunction(() => readers.some(r => r.reads >= 12))
  expect(await page.evaluate(() => updates)).toEqual([hint])
  expect(await page.evaluate(() => readers.filter(r => r.name === 'Medium'))).toEqual([
    { name: 'Medium', reads: 1, stopped: true },
  ])
  expect(await top()).toBe(initial)
})

test('mode changes cancel a blocked photo and allow immediate retry without stale history', async ({ page, baseURL }) => {
  await watchReaders(page)
  await page.goto(baseURL + '/scanner.html')
  await page.evaluate(() => { window.hold = true })
  await photo(page, 'cancelled')
  await page.waitForFunction(() => readers.some(r => r.name === 'Medium' && r.reads))
  await page.getByRole('button', { name: 'Medium', exact: true }).click()
  expect(await page.evaluate(() => readers.find(r => r.name === 'Medium').stopped)).toBe(true)
  await page.evaluate(() => { window.hold = false })
  await photo(page, 'after cancel')
  await expect(page.locator('dialog pre')).toHaveText('after cancel')
  await expect(page.locator('#items button span')).toHaveText(['after cancel'])
  await expect(page.locator('#report')).toContainText('Medium · QR')
})

test('comparison gives each reader the same intact image in order', async ({ page, baseURL }) => {
  await watchReaders(page)
  await page.goto(baseURL + '/scanner.html')
  await page.evaluate(() => { window.framesRead = [] })
  await page.getByRole('button', { name: 'Сравнить' }).click()
  await photo(page, 'pixels')
  await expect(page.locator('dialog pre')).toHaveText('pixels')
  expect(await page.evaluate(() => framesRead.map(({ name, image }) => {
    if (image === framesRead[0].image && image.data.byteLength === 512 * 512 * 4) return name
  }))).toEqual(['Medium', 'ZXing', 'Very High', 'Turbo 8'])
})
