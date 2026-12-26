const { test, expect } = require('@playwright/test')
const fs = require('node:fs')
const path = require('node:path')

const clean = { name: 'ean13.png', mimeType: 'image/png',
  buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'ean13.png')) }
const correct = '4006381333931'
const wrong = '7006521333231'
const retry = 'EAN-13 не подтверждён. Переснимите крупнее или проверьте вручную.'

test.beforeEach(async ({ context, page, baseURL }) => {
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
  await page.goto(baseURL + '/scanner.html')
})

// Reproduce measure-scans.mjs ean13-128-crop-1 from the rasterized full frame.
async function crop(page) {
  const data = await page.evaluate(async png => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + png
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 2400
    canvas.height = 1600
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const w = 128, h = Math.round(image.height * w / image.width)
    ctx.translate(1200, 800)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, -64, -Math.floor(h / 2), w, h)
    const pixels = ctx.getImageData(1200 - 72, 800 - Math.floor(h / 2) - 8, w + 16, h + 16)
    canvas.width = pixels.width
    canvas.height = pixels.height
    ctx.putImageData(pixels, 0, 0)
    return canvas.toDataURL().split(',')[1]
  }, clean.buffer.toString('base64'))
  return { name: 'crop.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }
}

test('Auto rejects the conflicting crop while Compare exposes each reading', async ({ page }) => {
  const photo = await crop(page)
  const file = page.locator('input[type=file]')
  await file.setInputFiles(photo)
  await page.waitForFunction(() => document.querySelector('dialog').open ||
    document.querySelector('#status').textContent.includes('не подтверждён'))
  expect(await page.locator('dialog pre').textContent()).toBe('')
  await expect(page.locator('#status')).toContainText(retry)
  await expect(page.locator('#items button')).toHaveCount(0)
  await expect(page.locator('#retry-crop')).toBeVisible()

  await page.getByRole('button', { name: 'Сравнить' }).click()
  await file.setInputFiles(photo)
  await expect(page.locator('#report')).toHaveText(new RegExp(
    'Medium · EAN-13 .*\\n' + wrong + '\\nZXing · не найдено .*\\nVery High · EAN-13 .*\\n' + correct + '\\nTurbo 8 · '))
})

test('batch saves only the confirmed EAN and stops after two matches', async ({ page }) => {
  await page.locator('input[type=file]').setInputFiles([await crop(page), clean])
  const results = page.locator('#photo-results')
  // The queue runs three reads for the crop, then two for the clean photo.
  await expect(results.getByRole('status')).toHaveText('Обработано 2 из 2 · Успешно 1', { timeout: 20000 })
  await expect(results.locator('.photo-error')).toContainText(retry)
  await expect(results).not.toContainText(wrong)
  await expect(page.locator('#items button span')).toHaveText([correct])
  await results.getByRole('button', { name: /Открыть результат/ }).click()
  await expect(page.locator('dialog pre')).toHaveText(correct)
  await expect(page.locator('#report')).toContainText('Medium · EAN-13')
  await expect(page.locator('#report')).toContainText('ZXing · EAN-13')
  await expect(page.locator('#report')).not.toContainText('Very High')
})

test('Very High can confirm Medium when ZXing is unavailable', async ({ page }) => {
  await page.route('**/zxing_reader.wasm', route => route.abort())
  await page.reload()
  await page.locator('input[type=file]').setInputFiles(clean)
  await expect(page.locator('dialog pre')).toHaveText(correct)
  await expect(page.locator('#report')).toContainText('ZXing · недоступен')
  await expect(page.locator('#report')).toContainText('Very High · EAN-13')
})

for (const series of [false, true]) {
  test('camera rejects one EAN vote and recovers, series=' + series, async ({ page }) => {
    const pattern = /\/(zxing_reader|very-high)\.wasm$/
    await page.route(pattern, route => route.abort())
    await page.reload()
    await page.evaluate(async png => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + png
      await image.decode()
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const stream = canvas.captureStream(10)
        function paint() {
          if (stream.getVideoTracks()[0].readyState !== 'live') return
          canvas.getContext('2d').drawImage(image, 0, 0)
          requestAnimationFrame(paint)
        }
        paint()
        return stream
      }
    }, clean.buffer.toString('base64'))
    if (series) await page.locator('.series-toggle').click()
    const start = page.locator('#start')
    await start.click()
    await expect(page.locator('#status')).toHaveText(retry)
    await expect(page.locator('dialog')).toBeHidden()
    await expect(page.locator('#items button, .series-code')).toHaveCount(0)
    await start.click()
    await page.unroute(pattern)
    await start.click()
    await expect(page.locator(series ? '.series-code' : 'dialog pre')).toHaveText(correct)
    await expect(page.locator('#items button')).toHaveCount(1)
  })
}
