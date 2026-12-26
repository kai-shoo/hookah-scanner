const { test, expect } = require('@playwright/test')
const fs = require('node:fs/promises')
const QRCode = require('qrcode')

test.beforeEach(async ({ page, baseURL }) => {
  await page.context().route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
  await page.goto(baseURL + '/scanner.html')
})

async function qrPhoto(name, text) {
  const buffer = await QRCode.toBuffer(text, { width: 512 })
  return { name, mimeType: 'image/png', buffer }
}

function brokenPhoto(name) {
  return { name, mimeType: 'image/png', buffer: Buffer.from('broken') }
}

async function downloadReport(page) {
  const download = page.waitForEvent('download')
  await page.locator('#photo-results').getByRole('button', { name: 'Скачать JSON' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('hookah-photos.json')
  return JSON.parse(await fs.readFile(await file.path(), 'utf8'))
}

test('mixed photos keep file order, export per-file results and allow a single scan', async ({ page }) => {
  const files = [
    await qrPhoto('z.png', 'first code'),
    brokenPhoto('x.png'),
    await qrPhoto('a.png', 'second code'),
    brokenPhoto('b.png'),
  ]
  const chooser = page.waitForEvent('filechooser')
  await page.locator('#photo').click()
  await (await chooser).setFiles(files)

  const panel = page.locator('#photo-results')
  const history = page.locator('#items button span')
  await expect(panel.getByRole('status')).toHaveText('Обработано 4 из 4 · Успешно 2')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(panel.locator('li bdi')).toHaveText(files.map(file => file.name))
  const success = 'Распознано · QR'
  const error = 'Не удалось прочитать фото'
  await expect(panel.locator('li p')).toHaveText([success, error, success, error])
  await expect(panel.locator('li button')).toHaveCount(2)
  await expect(history).toHaveText(['second code', 'first code'])

  const report = await downloadReport(page)
  const timing = expect.stringMatching(/ · QR · \d+ мс\nОт начала обработки фото до первого результата · \d+ мс/)
  expect(report).toEqual([
    { name: 'z.png', record: { type: 'QR', text: 'first code' }, report: timing },
    { name: 'x.png', error },
    { name: 'a.png', record: { type: 'QR', text: 'second code' }, report: timing },
    { name: 'b.png', error },
  ])
  await panel.getByRole('button', { name: 'Открыть результат для z.png' }).click()
  await expect(page.locator('dialog pre')).toBeVisible()
  await expect(page.locator('dialog pre')).toHaveText('first code')
  await expect(page.locator('#report')).toHaveText(report[0].report)
  await page.locator('#close').click()
  await expect(history).toHaveText(['second code', 'first code'])

  await page.locator('input[type=file]').setInputFiles(await qrPhoto('single.png', 'solo'))
  await expect(page.locator('dialog pre')).toBeVisible()
  await expect(page.locator('dialog pre')).toHaveText('solo')
  await expect(panel).toBeHidden()
  await page.reload()
  await expect(history).toHaveText(['solo', 'second code', 'first code'])
})

test('cancelling during the second photo keeps only the completed scan', async ({ page }) => {
  const panel = page.locator('#photo-results')
  // React to the actual progress transition before a fast decoder finishes the next file.
  await panel.evaluate(root => {
    const observer = new MutationObserver(() => {
      if (root.querySelector('li:nth-child(2) p')?.textContent !== 'Распознаём…') return
      observer.disconnect()
      const cancel = Array.from(root.querySelectorAll('button')).find(button => button.textContent === 'Отменить')
      if (cancel && !cancel.hidden) cancel.click()
    })
    observer.observe(root, { subtree: true, childList: true })
  })
  await page.locator('input[type=file]').setInputFiles([
    await qrPhoto('one.png', 'complete'),
    await qrPhoto('two.png', 'in progress'),
    await qrPhoto('three.png', 'queued'),
  ])
  await expect(panel.getByRole('status')).toHaveText('Отменено · Обработано 1 из 3 · Успешно 1')
  await expect(panel.locator('li p')).toHaveText(['Распознано · QR', 'Отменено', 'Отменено'])
  await expect(page.locator('#status')).toHaveText('Обработка фото отменена')
  expect(await downloadReport(page)).toEqual([
    { name: 'one.png', record: { type: 'QR', text: 'complete' }, report: expect.stringContaining(' · QR') },
    { name: 'two.png', error: 'Отменено' },
    { name: 'three.png', error: 'Отменено' },
  ])
  await page.reload()
  await expect(page.locator('#items button span')).toHaveText(['complete'])
})

test('rejects 21 photos without scanning and accepts exactly 20 on retry', async ({ page }) => {
  const files = Array.from({ length: 20 }, (_, i) => brokenPhoto(i + '.png'))
  files[19] = await qrPhoto('last.png', 'twentieth')
  const input = page.locator('input[type=file]')
  const panel = page.locator('#photo-results')
  await input.setInputFiles([await qrPhoto('extra.png', 'overflow'), ...files])
  await expect(panel.getByRole('status')).toHaveText('Выберите от 2 до 20 фото.')
  await expect(panel.locator('li')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: 'Скачать JSON' })).toBeHidden()
  await expect(page.locator('#items button')).toHaveCount(0)

  await input.setInputFiles(files)
  await expect(panel.getByRole('status')).toHaveText('Обработано 20 из 20 · Успешно 1')
  await expect(panel.locator('li')).toHaveCount(20)
  await expect(page.locator('#items button span')).toHaveText(['twentieth'])
})
