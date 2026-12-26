const { test, expect } = require('@playwright/test')
const QRCode = require('qrcode')

test.beforeEach(async ({ page }) => {
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '' }))
  await page.goto('/scanner.html')
})

test('warm-up leaves the history empty', async ({ page }) => {
  await expect(page.locator('#items')).toHaveText('Здесь появятся отсканированные коды')
  await expect(page.locator('#clear')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Авто' })).toHaveAttribute('aria-pressed', 'true')
})

test('compare four readers, deduplicate results and persist clearing', async ({ page }) => {
  const text = 'hookah-scanner-test-42'
  const buffer = await QRCode.toBuffer(text, { width: 512 })
  await page.getByRole('button', { name: 'Сравнить' }).click()
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.locator('input[type=file]').setInputFiles({ name: 'code.png', mimeType: 'image/png', buffer })
    await expect(page.locator('dialog pre')).toHaveText(text)
    for (const engine of ['Medium', 'ZXing', 'Very High', 'Turbo 8']) {
      await expect(page.locator('#report')).toContainText(engine + ' · QR')
    }
    await page.getByRole('button', { name: 'Закрыть' }).click()
  }
  await page.reload()
  await expect(page.locator('#items button')).toHaveCount(1)
  await expect(page.locator('#items button')).toContainText(text)
  await page.getByRole('button', { name: 'Очистить' }).click()
  await page.reload()
  await expect(page.locator('#items button')).toHaveCount(0)
  await expect(page.locator('#clear')).toBeHidden()
})
