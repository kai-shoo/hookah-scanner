const { test, expect } = require('@playwright/test')
const path = require('node:path')

test.beforeEach(async ({ context, page, baseURL }) => {
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === baseURL) return route.continue()
    return route.abort()
  })
  await page.goto(baseURL + '/scanner.html')
})

const photos = [
  { file: 'ean13.png', format: 'EAN-13', text: '4006381333931' },
  { file: 'gs1.png', format: 'Data Matrix', text: '010950600013435221TEST42' },
  { file: 'text-90.png', format: 'Data Matrix', text: 'Hookah Scan 42' },
]

for (const mode of ['Авто', 'ZXing']) {
  for (const { file, format, text } of photos) {
    test(mode + ' reads ' + file, async ({ page }) => {
      const button = page.getByRole('button', { name: mode, exact: true })
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await page.locator('input[type=file]').setInputFiles(path.join(__dirname, 'fixtures', file))
      await expect(page.locator('dialog')).toBeVisible()
      await expect(page.locator('#result-title')).toHaveText(format)
      expect(await page.locator('dialog pre').textContent()).toBe(text)
      if (mode === 'ZXing') await expect(page.locator('#report')).toContainText('ZXing · ' + format)
      if (file === 'gs1.png') {
        const details = page.locator('#details')
        await expect(details).toContainText('GS1 Data Matrix · AI 01 · GTIN-14 · 09506000134352')
        await expect(details).not.toContainText('TEST42')
      }
    })
  }
}
