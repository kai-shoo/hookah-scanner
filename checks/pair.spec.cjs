const { test, expect } = require('@playwright/test')
const path = require('node:path')
const QRCode = require('qrcode')

const ean = '0036000291452'
const gtin = '0' + ean
const other = '09506000134352'
const choose = 'Сверить со следующим'

test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true })

test.beforeEach(async ({ context, baseURL }) => {
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
})

async function enter(page, value) {
  const input = page.getByLabel('Номер EAN-13 или GTIN-14')
  await input.fill(value)
  await input.press('Enter')
  await expect(page.locator('dialog pre')).toHaveText(value)
}

test('keyboard pins canonical GTIN, compares across formats, replaces and clears', async ({ page, baseURL }) => {
  await page.goto(baseURL + '/scanner.html')
  const dialog = page.getByRole('dialog')
  const panel = page.locator('.scanner .pair-panel')
  await enter(page, ean)
  await expect(dialog.getByRole('button', { name: choose })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: choose })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(panel).toBeInViewport()
  await expect(page.locator('#pair-tools')).toBeFocused()
  await expect(panel).toContainText('Эталон · ' + gtin)
  await enter(page, gtin)
  await expect(dialog).toContainText('Номера совпадают')
  await page.keyboard.press('Escape')
  await enter(page, other)
  await expect(dialog).toContainText('Номера различаются')
  await expect(dialog).toContainText('Эталон · ' + gtin)
  await expect(dialog).toContainText('Сейчас · ' + other)
  await dialog.getByRole('button', { name: 'Заменить эталон' }).click()
  await expect(dialog).toBeHidden()
  await expect(panel).toContainText(other)
  await panel.getByRole('button', { name: 'Отменить сверку' }).press('Space')
  await expect(panel).toBeHidden()
  await enter(page, other)
  await dialog.getByRole('button', { name: choose }).click()
  await page.reload()
  await expect(panel).toBeHidden()
  await page.locator('#items button').filter({ hasText: other }).click()
  await expect(dialog.getByRole('button', { name: choose })).toBeVisible()
  await expect(dialog).not.toContainText('Номера совпадают')
})

test('GS1 with a product fits and a numeric QR never matches the reference', async ({ page, baseURL }) => {
  await page.goto(baseURL + '/scanner.html')
  await page.locator('.product-panel > summary').click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Выбрать файл' }).click()
  await (await chooser).setFiles({
    name: 'test.csv', mimeType: 'text/csv',
    buffer: Buffer.from('gtin,brand,name,grams\n' + other + ',Бренд,' + 'Лайм'.repeat(20) + ',50'),
  })
  await expect(page.locator('.product-status')).toContainText('Записей 1')
  await enter(page, other)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: choose }).click()
  const mode = page.getByRole('button', { name: 'Сравнить', exact: true })
  await mode.click()
  const photo = page.locator('input[accept="image/*"]')
  await photo.setInputFiles(path.join(__dirname, 'fixtures', 'gs1.png'))
  await expect(dialog).toContainText('Номера совпадают')
  await expect(dialog.locator('.product-card')).toContainText('Лайм')
  await expect(dialog.locator('#report')).toContainText('ZXing')
  await expect(dialog.locator('.pair-title')).toBeInViewport()
  await expect(dialog.locator('.pair-result')).not.toContainText('TEST42')
  for (const el of [page.locator('html'), dialog, dialog.locator('.pair-result')]) {
    expect(await el.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  }
  expect(await dialog.evaluate(node => node.offsetHeight)).toBeLessThan(568)
  await page.locator('#close').click()
  await expect(mode).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'ZXing', exact: true }).click()
  await photo.setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer: await QRCode.toBuffer(other) })
  await expect(dialog).toContainText('Невозможно сравнить')
  await expect(dialog).not.toContainText(/Номера совпадают|Номера различаются/)
  await expect(dialog.locator('.pair-button')).toBeHidden()
  await page.locator('#close').click()
  await expect(page.locator('.pair-panel')).toContainText(other)
})

test('series suspends comparison without discarding the reference', async ({ page, baseURL }) => {
  await page.goto(baseURL + '/scanner.html')
  await enter(page, gtin)
  await page.getByRole('button', { name: choose }).click()
  await page.locator('.series-toggle').click()
  await expect(page.locator('.pair-panel')).toBeHidden()
  await enter(page, other)
  await expect(page.locator('.pair-result')).toBeHidden()
  await page.locator('#close').click()
  await page.locator('.series-toggle').click()
  await expect(page.locator('.pair-panel')).toContainText(gtin)
})

test('Rails lookup never mounts ScanPair', async ({ page, baseURL }) => {
  await page.route(baseURL + '/scanner.html', async route => {
    const response = await route.fetch()
    const body = (await response.text()).replace('<main>', '<main><div id="lookup"></div>')
    await route.fulfill({ response, body })
  })
  await page.goto(baseURL + '/scanner.html')
  await enter(page, gtin)
  await expect(page.locator('.pair-panel,.pair-result')).toHaveCount(0)
})
