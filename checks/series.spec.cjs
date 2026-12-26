const { test, expect } = require('@playwright/test')
const QRCode = require('qrcode')
const fs = require('node:fs/promises')

const first = 'series-A'
const second = 'series-B'

async function showCode(page, text) {
  const src = await QRCode.toDataURL(text, { width: 512 })
  await page.evaluate(async src => {
    const image = new Image()
    image.src = src
    await image.decode()
    window.cameraImage = image
  }, src)
}

test.beforeEach(async ({ context, page, baseURL }) => {
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === baseURL) return route.continue()
    return route.abort()
  })
  await page.goto(baseURL + '/scanner.html')
  await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(10)
      const track = window.cameraTrack = stream.getVideoTracks()[0]
      function paint() {
        if (track.readyState !== 'live') return
        canvas.getContext('2d').drawImage(window.cameraImage, 0, 0)
        requestAnimationFrame(paint)
      }
      requestAnimationFrame(paint)
      return stream
    }
    // Count actual scanner reads, even when the visible QR doesn't change.
    window.videoReads = 0
    const drawImage = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
      drawImage.call(this, source, ...args)
      if (source instanceof HTMLVideoElement) window.videoReads++
    }
  })
  await page.locator('.series-toggle').click()
  await showCode(page, first)
  await page.locator('#start').click()
  await expect(page.locator('.series-code')).toHaveText([first])
})

async function expectStopped(page) {
  await expect.poll(() => page.evaluate(() => window.cameraTrack.readyState)).toBe('ended')
  await expect(page.locator('video')).toHaveJSProperty('srcObject', null)
  await expect(page.locator('#start')).toContainText('Включить камеру')
}

test('series ignores a held QR, accepts the next code and returns to single scans', async ({ page }) => {
  const summary = page.locator('.series-summary')
  const reads = await page.evaluate(() => window.videoReads)
  await page.waitForFunction(count => window.videoReads >= count + 3, reads)
  await expect(page.locator('.series-status')).toContainText('Добавлено')
  await expect(summary).toHaveText('Кодов 1 · 1 шт.')

  await showCode(page, second)
  await expect(page.locator('.series-code')).toHaveText([second, first])
  await showCode(page, first)
  await expect(page.locator('.series-status')).toContainText('Повтор')
  await expect(summary).toHaveText('Кодов 2 · 2 шт.')
  await expect(page.locator('#items button')).toHaveCount(2)
  await expect(page.locator('dialog')).toBeHidden()

  await page.locator('.series-toggle').click()
  await expectStopped(page)
  await expect(page.locator('.series-toggle')).toHaveAttribute('aria-pressed', 'false')
  await showCode(page, 'single-C')
  await page.locator('#start').click()
  await expect(page.locator('dialog pre')).toBeVisible()
  await expect(page.locator('dialog pre')).toHaveText('single-C')
  await expect(page.locator('#report')).toContainText('От первого кадра')
  await expectStopped(page)
  await expect(summary).toHaveText('Кодов 2 · 2 шт.')
})

test('stopped series supports quantities, removal, clear, undo and JSON export', async ({ page }) => {
  await showCode(page, second)
  const summary = page.locator('.series-summary')
  await expect(summary).toHaveText('Кодов 2 · 2 шт.')
  await page.locator('#start').click()
  await expectStopped(page)
  await summary.click()
  const panel = page.locator('.series-panel')
  const undo = panel.getByRole('button', { name: 'Отменить' })
  const download = panel.getByRole('button', { name: 'Скачать JSON' })
  await panel.getByRole('button', { name: 'Увеличить количество QR ' + first }).click()
  await expect(summary).toHaveText('Кодов 2 · 3 шт.')
  await panel.getByRole('button', { name: 'Уменьшить количество QR ' + second }).click()
  await expect(panel.locator('.series-code')).toHaveText([first])
  await expect(summary).toHaveText('Кодов 1 · 2 шт.')
  await undo.click()
  await expect(summary).toHaveText('Кодов 2 · 3 шт.')

  await panel.getByRole('button', { name: 'Очистить серию' }).click()
  await expect(panel.locator('.series-row')).toHaveCount(0)
  await expect(download).toBeHidden()
  await expect(undo).toBeFocused()
  await undo.click()
  await expect(panel.locator('.series-code')).toHaveText([second, first])
  await expect(panel.locator('.series-quantity')).toHaveText(['1', '2'])
  const pending = page.waitForEvent('download')
  await download.click()
  const file = await pending
  expect(file.suggestedFilename()).toBe('hookah-series.json')
  expect(JSON.parse(await fs.readFile(await file.path(), 'utf8'))).toEqual([
    { type: 'QR', text: second, quantity: 1 },
    { type: 'QR', text: first, quantity: 2 },
  ])
  await panel.locator('.series-open').filter({ hasText: first }).click()
  await expect(page.locator('dialog pre')).toBeVisible()
  await expect(page.locator('dialog pre')).toHaveText(first)
})
