const { test, expect } = require('@playwright/test')
const fs = require('node:fs/promises')

const ean = '4006381333931'
const gtin = '0' + ean
const hostile = '<img src="/private" onerror="window.injected=true">'
const csv = 'gtin,brand,name,grams\n' + gtin + ',ЛичныйБренд,ЛичныйЛайм,50'
const json = JSON.stringify([{ gtin, brand: 'Секрет', name: hostile, grams: 125 }])

async function loadFile(page, name, text) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Выбрать файл|Заменить файл/ }).click()
  await (await chooser).setFiles({
    name, mimeType: name.endsWith('.csv') ? 'text/csv' : 'application/json', buffer: Buffer.from(text),
  })
}

async function fits(locator) {
  expect(await locator.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.context().route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
})

for (const width of [320, 1280]) {
  test('local products stay private across manual entry and history at ' + width, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 800 })
    // Very High starts only after Medium has decoded a warm-up frame.
    await Promise.all([
      page.waitForResponse('**/very-high.wasm'),
      page.waitForResponse('**/zxing_reader.wasm'),
      page.goto(baseURL + '/scanner.html'),
    ])
    const requests = [], logs = []
    page.on('console', message => logs.push(message.text()))
    await page.route('**/*', route => {
      requests.push(route.request().url())
      return route.abort()
    })
    const panel = page.locator('#manual + div > .product-panel')
    const result = page.getByRole('dialog')
    const card = result.locator('.product-card')
    const row = page.locator('#items button').filter({ hasText: ean })
    await expect(panel).toBeVisible()
    await expect(panel).toHaveJSProperty('open', false)
    await panel.locator(':scope > summary').click()
    await loadFile(page, 'private.csv', csv)
    await expect(panel.locator('.product-status')).toContainText('private.csv · Записей 1')
    await fits(page.locator('html'))
    await page.getByLabel('Номер EAN-13 или GTIN-14').fill(ean)
    await page.getByRole('button', { name: 'Ввести' }).click()
    await expect(card).toContainText('ЛичныйБренд · ЛичныйЛайм')
    await expect(card).toContainText('50 г · GTIN ' + gtin)
    await expect(result).toContainText(/локальн.*файл/i)
    await page.locator('#close').click()

    for (const [file, text] of [['bad.csv', csv.replace(gtin, '04006381333932')], ['bad.json', '[{']]) {
      await loadFile(page, file, text)
      await expect(panel.getByRole('alert')).toContainText('Прежний справочник подключён')
      await row.click()
      await expect(card).toContainText('ЛичныйБренд')
      await page.locator('#close').click()
    }

    await loadFile(page, 'private.json', json)
    await expect(panel.locator('.product-status')).toContainText('private.json · Записей 1')
    await panel.getByRole('searchbox').fill('Секрет')
    await expect(panel.locator('.product-card')).toContainText(hostile)
    await fits(page.locator('html'))
    await row.click()
    await expect(card).toContainText('Секрет · ' + hostile)
    await expect(card).toContainText('125 г')
    await expect(page.locator('.product-card img')).toHaveCount(0)
    await fits(result)
    await fits(card)
    await page.locator('#close').click()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Скачать JSON' }).click()
    expect(JSON.parse(await fs.readFile(await (await download).path(), 'utf8'))).toEqual([{ type: 'EAN-13', text: ean }])
    const sensitive = /Секрет|ЛичныйБренд|ЛичныйЛайм|private|onerror/
    await expect(page.locator('.history')).not.toContainText(sensitive)
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(sensitive)

    await panel.getByRole('button', { name: /Отключить/ }).click()
    await expect(page.locator('.product-card')).toHaveCount(0)
    await row.click()
    await expect(result).toBeVisible()
    await expect(result).not.toContainText(sensitive)
    await page.locator('#close').click()
    await loadFile(page, 'private.csv', csv)
    await expect(panel.locator('.product-status')).toContainText('private.csv')
    expect(requests).toEqual([])
    expect(logs.join('\n')).not.toMatch(sensitive)
    await page.unroute('**/*')
    await page.reload()
    await row.click()
    await expect(result).toBeVisible()
    await expect(page.locator('.product-card')).toHaveCount(0)
    await expect(panel).not.toContainText(sensitive)
  })
}

test('Rails lookup disables the local product panel', async ({ page, baseURL }) => {
  await page.route(baseURL + '/scanner.html', async route => {
    const response = await route.fetch()
    const body = (await response.text()).replace('<main>', '<main><div id="lookup"></div>')
    await route.fulfill({ response, body })
  })
  await page.goto(baseURL + '/scanner.html')
  await expect(page.locator('#lookup')).toHaveCount(1)
  await expect(page.locator('#manual input')).toBeVisible()
  await expect(page.locator('.product-panel')).toHaveCount(0)
})
