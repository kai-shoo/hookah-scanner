const { test, expect } = require('@playwright/test')
const QRCode = require('qrcode')

test.use({ viewport: { width: 320, height: 640 } })
test.beforeEach(async ({ page, baseURL }) => {
  await page.context().route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
  await page.goto(baseURL + '/scanner.html')
  await expect(page.locator('input[type=file]')).toHaveCount(1)
})

async function photo(page, codes = []) {
  const sources = await Promise.all(codes.map(code => QRCode.toDataURL(code, { width: 240 })))
  const data = await page.evaluate(async urls => {
    const canvas = document.createElement('canvas')
    canvas.width = 1000
    canvas.height = 500
    const context = canvas.getContext('2d')
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    for (const [index, url] of urls.entries()) {
      const qr = new Image()
      qr.src = url
      await qr.decode()
      context.drawImage(qr, 130 + index * 500, 130)
    }
    return canvas.toDataURL().split(',')[1]
  }, sources)
  return { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }
}

async function edit(page, source) {
  const chooser = page.waitForEvent('filechooser')
  await page.locator('#crop-photo').click()
  const picker = await chooser
  expect(picker.isMultiple()).toBe(false)
  await picker.setFiles(source)
  await expect(page.locator('.crop-frame')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
}

async function moveCorner(page, corner, dx) {
  const stage = await page.locator('.crop-stage').boundingBox()
  const handle = await page.locator('[data-corner=' + corner + ']').boundingBox()
  const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + stage.width * dx, y)
  await page.mouse.up()
}

test('isolate the right QR from a pair before recognition', async ({ page }) => {
  await page.getByRole('button', { name: 'ZXing' }).click()
  await edit(page, await photo(page, ['left', 'right']))
  await moveCorner(page, 'nw', .4)
  await page.locator('.crop-submit').click()
  await expect(page.locator('dialog pre')).toHaveText('right')
  await expect(page.locator('#report')).toHaveText(/^ZXing · QR · .*\nОт выбора фото .*/)
  await expect(page.locator('#items button span')).toHaveText(['right'])
  await expect(page.locator('#photo-results')).toBeHidden()
  await expect(page.locator('#retry-crop')).toBeHidden()
  await expect(page.locator('.crop-stage canvas')).toHaveAttribute('width', '0')
})

test('cancel restores the multiple picker and mode changes clear a failed photo', async ({ page }) => {
  const blank = await photo(page)
  await edit(page, blank)
  await page.locator('.crop-cancel').click()
  await expect(page.locator('#crop')).toBeHidden()
  await expect(page.locator('#crop-photo')).toBeFocused()
  await expect(page.locator('#items button')).toHaveCount(0)
  const input = page.locator('input[type=file]')
  await expect(input).toHaveJSProperty('multiple', true)
  await input.setInputFiles(blank)
  await expect(page.locator('#retry-crop')).toBeVisible()
  await page.locator('#retry-crop').click()
  await expect(page.locator('.crop-frame')).toBeVisible()
  await page.getByRole('button', { name: 'ZXing' }).click()
  await expect(page.locator('#crop')).toBeHidden()
  await expect(page.locator('#retry-crop')).toBeHidden()
  await expect(page.locator('.crop-stage canvas')).toHaveAttribute('width', '0')
})

test('retry a missed area using the full original', async ({ page }) => {
  await edit(page, await photo(page, ['left']))
  await moveCorner(page, 'nw', .4)
  await page.locator('.crop-submit').click()
  await page.locator('#retry-crop').click()
  await expect(page.locator('.crop-stage canvas')).toHaveAttribute('width', '1000')
  await page.locator('.crop-submit').click()
  await expect(page.locator('dialog pre')).toHaveText('left')
  await expect(page.locator('#retry-crop')).toBeHidden()
})

test('pasting a new photo cancels an outstanding crop export', async ({ page }) => {
  await edit(page, await photo(page, ['old']))
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (callback) {
      HTMLCanvasElement.prototype.toBlob = encode
      encode.call(this, blob => { window.completeExport = () => callback(blob) })
    }
  })
  await page.locator('.crop-submit').click()
  await page.waitForFunction(() => window.completeExport)
  await page.evaluate(data => {
    const clipboardData = new DataTransfer()
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
    clipboardData.items.add(new File([bytes], 'new.png', { type: 'image/png' }))
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData, cancelable: true }))
    window.completeExport()
  }, (await QRCode.toBuffer('new', { width: 512 })).toString('base64'))
  await expect(page.locator('dialog pre')).toHaveText('new')
  await expect(page.locator('#items button span')).toHaveText(['new'])
  await expect(page.locator('#crop')).toBeHidden()
})

test('repeated Enter cannot extend the stalled export deadline', async ({ page }) => {
  await edit(page, await photo(page, ['timeout']))
  await page.clock.install()
  await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = () => {} })
  await page.locator('.crop-submit').click()
  await page.clock.fastForward(14000)
  await expect(page.locator('.crop-submit')).toHaveAttribute('aria-disabled', 'true')
  await page.locator('.crop-submit').press('Enter')
  await page.clock.fastForward(1200)
  await expect(page.locator('#status')).toContainText('Не удалось обработать фото вовремя')
  await expect(page.locator('#crop')).toBeHidden()
  await expect(page.locator('.crop-stage canvas')).toHaveAttribute('width', '0')
  await expect(page.locator('#items button')).toHaveCount(0)
})
