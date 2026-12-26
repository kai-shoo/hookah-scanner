const { test, expect } = require('@playwright/test')
const fs = require('node:fs/promises')

const gtin = { type: 'GTIN-14', text: '04006381333931' }
const ean = { type: 'EAN-13', text: '0036000291452' }

test.beforeEach(async ({ page, baseURL }) => {
  await page.context().route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
  await page.goto(baseURL + '/scanner.html')
})

function number(page) {
  return page.getByLabel('Номер EAN-13 или GTIN-14')
}

function row(page, record) {
  return page.getByRole('button', { name: new RegExp(record.type + '.*' + record.text) })
}

async function enter(page, record) {
  await number(page).fill(record.text)
  await page.getByRole('button', { name: 'Ввести' }).click()
  const result = page.getByRole('dialog', { name: record.type })
  await expect(result.getByText(record.text, { exact: true })).toBeVisible()
  await expect(result).toContainText(/Контрольная цифра \d верна/)
  await result.getByRole('button', { name: 'Закрыть' }).click()
  await expect(row(page, record)).toBeVisible()
}

test('invalid check digit leaves no history and can be corrected', async ({ page }) => {
  await number(page).fill('04006381333932')
  await number(page).press('Enter')
  const error = page.getByRole('alert').filter({ hasText: /Неверная контрольная цифра/ })
  await expect(error).toBeVisible()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByText('Здесь появятся отсканированные коды')).toBeVisible()
  await enter(page, gtin)
  await expect(error).toBeHidden()
  await page.reload()
  await expect(row(page, gtin)).toBeVisible()
  await expect(page.locator('#items button')).toHaveCount(1)
})

test('search combines with format while JSON includes the entire history', async ({ page }) => {
  await enter(page, gtin)
  await enter(page, ean)
  const search = page.getByRole('searchbox', { name: 'Поиск по коду' })
  const format = page.getByRole('combobox', { name: 'Формат кода' })
  await search.fill('29145')
  await expect(row(page, ean)).toBeVisible()
  await expect(row(page, gtin)).toBeHidden()
  await format.selectOption({ label: gtin.type })
  await expect(page.getByText(/Ничего не найдено/)).toBeVisible()
  await expect(page.locator('#items button')).toHaveCount(0)
  await search.clear()
  await expect(row(page, gtin)).toBeVisible()
  await expect(row(page, ean)).toBeHidden()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать JSON' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.json$/)
  expect(JSON.parse(await fs.readFile(await file.path(), 'utf8'))).toEqual([ean, gtin])
})

test('delete a reopened result, undo, clear and restore both codes across reloads', async ({ page }) => {
  await enter(page, gtin)
  await enter(page, ean)
  await page.reload()
  await row(page, gtin).click()
  const result = page.getByRole('dialog', { name: gtin.type })
  await expect(result).toContainText(gtin.text)
  await result.getByRole('button', { name: 'Удалить из истории' }).click()
  await expect(row(page, gtin)).toBeHidden()
  await expect(row(page, ean)).toBeVisible()
  const undo = page.getByRole('button', { name: 'Отменить' })
  await undo.click()
  await page.reload()
  await expect(row(page, gtin)).toBeVisible()
  await expect(row(page, ean)).toBeVisible()
  await page.getByRole('button', { name: 'Очистить' }).click()
  await expect(page.getByText('Здесь появятся отсканированные коды')).toBeVisible()
  await expect(page.locator('#items button')).toHaveCount(0)
  await undo.click()
  await page.reload()
  await expect(row(page, gtin)).toBeVisible()
  await expect(row(page, ean)).toBeVisible()
})

test('blocked storage warns and retains codes only until reload', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Storage denied', 'SecurityError') },
    })
  })
  await page.reload()
  await expect(page.getByText(/Не удалось прочитать историю/)).toBeVisible()
  await enter(page, ean)
  await expect(page.getByText(/только до перезагрузки/)).toBeVisible()
  await page.reload()
  await expect(page.getByText('Здесь появятся отсканированные коды')).toBeVisible()
})

test.describe('narrow mobile screen', () => {
  test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true })

  test('manual entry and populated history fit without sideways scrolling', async ({ page }) => {
    await enter(page, gtin)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await row(page, gtin).tap()
    const result = page.getByRole('dialog', { name: gtin.type })
    await expect(result).toBeInViewport({ ratio: 1 })
    await result.getByRole('button', { name: 'Закрыть' }).tap()
  })
})
