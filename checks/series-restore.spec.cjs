const { test, expect } = require('@playwright/test')
const QRCode = require('qrcode')
const fs = require('node:fs/promises')

test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true })

async function openSeries(page, baseURL) {
  await page.goto(baseURL + '/scanner.html')
  await page.locator('.series-toggle').tap()
  await page.locator('.series-summary').tap()
  await expect(page.locator('.series-panel')).toContainText('полные коды')
  await expect(page.locator('input[type=file]')).toHaveCount(1)
}

async function select(page, path) {
  const chooser = page.waitForEvent('filechooser')
  await page.locator('.series-import').tap()
  await (await chooser).setFiles(path)
}

test('a downloaded JSON restores locally after closing the camera tab', async ({ context, page, baseURL }, testInfo) => {
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
  await openSeries(page, baseURL)
  const text = '<img src=x onerror=alert(1)>'
  await page.evaluate(async src => {
    const image = new Image()
    image.src = src
    await image.decode()
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 512
      canvas.getContext('2d').drawImage(image, 0, 0)
      return canvas.captureStream(10)
    }
  }, await QRCode.toDataURL(text, { width: 512 }))
  await page.locator('#start').tap()
  await expect(page.locator('.series-code')).toHaveText(text)
  await page.locator('#start').tap()
  await page.locator('.series-plus').tap()
  const pending = page.waitForEvent('download')
  await page.locator('.series-export').tap()
  const file = await pending
  const path = testInfo.outputPath(file.suggestedFilename())
  await file.saveAs(path)
  expect(JSON.parse(await fs.readFile(path, 'utf8'))).toEqual([{ type: 'QR', text, quantity: 2 }])
  await page.close()

  const next = await context.newPage()
  await openSeries(next, baseURL)
  await next.waitForLoadState('networkidle')
  const storage = () => next.evaluate(() => JSON.stringify(localStorage))
  const before = await storage()
  const requests = []
  next.on('request', request => requests.push(request.url()))
  await select(next, path)
  await expect(next.locator('.series-preview')).toContainText('1 код · 2 шт.')
  await expect(next.locator('.series-row')).toHaveCount(0)
  await next.locator('.series-cancel').tap()
  await expect(next.locator('.series-row')).toHaveCount(0)
  await select(next, path)
  await next.locator('.series-confirm').tap()
  await expect(next.locator('.series-code')).toHaveText(text)
  await expect(next.locator('.series-row img')).toHaveCount(0)
  await expect(next.locator('.series-quantity')).toHaveText('2')
  expect(await next.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await next.locator('.series-undo').tap()
  await expect(next.locator('.series-row')).toHaveCount(0)
  expect(await storage()).toBe(before)
  expect(requests).toEqual([])
})
