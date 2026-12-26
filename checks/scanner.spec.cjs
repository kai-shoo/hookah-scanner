const { test, expect } = require('@playwright/test')
const QRCode = require('qrcode')

async function openScanner(page, baseURL) {
  const context = page.context()
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === baseURL) return route.continue()
    if (url.href === 'https://telegram.org/js/telegram-web-app.js') {
      return route.fulfill({ contentType: 'application/javascript', body: '' })
    }
    return route.abort()
  })
  await page.goto(baseURL + '/scanner.html')
}

test.beforeEach(async ({ page, baseURL }) => {
  await openScanner(page, baseURL)
})

async function qrPhoto(text) {
  const buffer = await QRCode.toBuffer(text, { width: 512 })
  return { name: 'code.png', mimeType: 'image/png', buffer }
}

async function scan(page, photo, text) {
  await page.locator('input[type=file]').setInputFiles(photo)
  await expect(page.locator('dialog pre')).toBeVisible()
  await expect(page.locator('dialog pre')).toHaveText(text)
}

test('warm-up leaves the history empty', async ({ page }) => {
  await expect(page.locator('#items')).toHaveText('Здесь появятся отсканированные коды')
  await expect(page.locator('#clear')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Авто' })).toHaveAttribute('aria-pressed', 'true')
})

test('compare four readers, deduplicate results and persist clearing', async ({ page }) => {
  const text = 'hookah-scanner-test-42'
  const photo = await qrPhoto(text)
  await page.getByRole('button', { name: 'Сравнить' }).click()
  for (let attempt = 0; attempt < 2; attempt++) {
    await scan(page, photo, text)
    for (const engine of ['Medium', 'ZXing', 'Very High', 'Turbo 8']) {
      await expect(page.locator('#report')).toContainText(engine + ' · QR')
    }
    await page.locator('#close').click()
  }
  await page.reload()
  await expect(page.locator('#items button')).toHaveCount(1)
  await expect(page.locator('#items button')).toContainText(text)
  await page.locator('#clear').click()
  await page.reload()
  await expect(page.locator('#items button')).toHaveCount(0)
  await expect(page.locator('#clear')).toBeHidden()
})

test('invalid photo reports an error and allows a retry', async ({ page }) => {
  const chooser = page.waitForEvent('filechooser')
  await page.locator('#photo').click()
  await (await chooser).setFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('broken') })
  await expect(page.locator('#status')).toContainText('Не удалось прочитать фото')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#items button')).toHaveCount(0)
  await scan(page, await qrPhoto('retry'), 'retry')
  await expect(page.locator('#items button')).toHaveCount(1)
})

test('mode changes select exactly one reader and reuse the same photo', async ({ page }) => {
  const photo = await qrPhoto('mode')
  await page.locator('#modes').getByText('Сравнить').click()
  for (const mode of ['ZXing', 'Medium', 'Very High', 'Turbo 8']) {
    await page.locator('#modes').getByText(mode, { exact: true }).click()
    await expect(page.locator('#modes [aria-pressed=true]')).toHaveText([mode])
    await scan(page, photo, 'mode')
    const lines = (await page.locator('#report').innerText()).split('\n')
    expect(lines.filter(line => /^(Medium|Very High|Turbo 8|ZXing) · /.test(line)))
      .toEqual([expect.stringContaining(mode + ' · QR')])
    await page.locator('#close').click()
  }
  await expect(page.locator('#items button')).toHaveCount(1)
})

test('QR markup stays literal in the result and in reopened history', async ({ page }) => {
  const text = '<b data-scan>hello</b> & <img src=x>'
  await scan(page, await qrPhoto(text), text)
  await expect(page.locator('dialog pre *')).toHaveCount(0)
  await page.reload()
  const row = page.locator('#items button')
  await expect(row).toContainText(text)
  await expect(row.locator('[data-scan], img')).toHaveCount(0)
  await row.click()
  await expect(page.locator('dialog pre')).toHaveText(text)
  await expect(page.locator('dialog pre *')).toHaveCount(0)
})

test('histories remain independent across browser contexts', async ({ browser, page, baseURL }) => {
  await scan(page, await qrPhoto('first'), 'first')
  const other = await browser.newPage({ serviceWorkers: 'block' })
  try {
    await openScanner(other, baseURL)
    await expect(other.locator('#items button')).toHaveCount(0)
    await scan(other, await qrPhoto('second'), 'second')
    await other.reload()
    await expect(other.locator('#items button')).toContainText('second')
    await other.locator('#clear').click()
    await page.reload()
    await expect(page.locator('#items button')).toContainText('first')
  } finally {
    await other.close()
  }
})

test('camera permission denial still allows photo scanning', async ({ page }) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Denied', 'NotAllowedError')
    }
  })
  await page.locator('#start').click()
  await expect(page.locator('#status')).toContainText('Разрешите доступ к камере')
  await expect(page.locator('#start')).toContainText('Включить камеру')
  await expect(page.locator('video')).toBeHidden()
  await scan(page, await qrPhoto('fallback'), 'fallback')
})

async function requestCamera(page) {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
      const canvas = document.createElement('canvas')
      const stream = canvas.captureStream(10)
      window.cameraTrack = stream.getVideoTracks()[0]
      window.grantCamera = () => {
        resolve(stream)
        canvas.getContext('2d').fillRect(0, 0, canvas.width, canvas.height)
      }
    })
  })
  await page.locator('#start').click()
  await page.waitForFunction(() => window.cameraTrack?.readyState === 'live')
}

async function expectReleased(page) {
  await expect.poll(() => page.evaluate(() => window.cameraTrack.readyState)).toBe('ended')
  await expect(page.locator('video')).toHaveJSProperty('srcObject', null)
  await expect(page.locator('video')).toBeHidden()
  await expect(page.locator('#start')).toContainText('Включить камеру')
  await expect(page.locator('#items button')).toHaveCount(0)
}

test('cancelling a pending camera request releases a late stream', async ({ page }) => {
  await requestCamera(page)
  await page.locator('#start').click()
  await expect(page.locator('#start')).toContainText('Включить камеру')
  await page.evaluate(() => window.grantCamera())
  await expectReleased(page)
})

test('pagehide closes an active camera', async ({ page }) => {
  await requestCamera(page)
  await page.evaluate(() => window.grantCamera())
  await expect(page.locator('video')).toBeVisible()
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2)
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))
  await expectReleased(page)
})
