const { test, expect } = require('@playwright/test')
const path = require('node:path')

async function enter(page, text) {
  await page.getByLabel('Номер EAN-13 или GTIN-14').fill(text)
  await page.getByRole('button', { name: 'Ввести' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).click()
}

test.beforeEach(async ({ context, page, baseURL }) => {
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
  await page.goto(baseURL + '/scanner.html')
  await enter(page, '04006381333931')
  await enter(page, '0036000291452')
})

test('external clear cancels undo and preserves local filters across updates', async ({ context, page, baseURL }) => {
  const other = await context.newPage()
  await other.goto(baseURL + '/scanner.html')
  await other.locator('#items button').first().click()
  await other.getByRole('button', { name: 'Удалить из истории' }).click()
  const undo = other.getByRole('button', { name: 'Отменить' })
  await expect(undo).toBeVisible()
  const search = other.getByRole('searchbox', { name: 'Поиск по коду' })
  const format = other.getByLabel('Формат кода')
  await search.fill('40063')
  await format.selectOption('GTIN-14')
  await page.getByRole('button', { name: 'Очистить' }).click()
  await expect(undo).toBeHidden()
  await expect(other.locator('#items button')).toHaveCount(0)
  await enter(page, '0036000291452')
  await expect(search).toHaveValue('40063')
  await expect(format).toHaveValue('GTIN-14')
  await expect(other.getByText(/Ничего не найдено/)).toBeVisible()
  await page.getByLabel('Сохранять историю').uncheck()
  await expect(other.getByLabel('Сохранять историю')).not.toBeChecked()
})

for (const delayed of [false, true]) {
  test('clear and pause prevent stale writes after photo scan, delayed events = ' + delayed, async ({ context, page, baseURL }) => {
    const other = await context.newPage()
    if (delayed) {
      await other.addInitScript(() => window.addEventListener('storage', event => event.stopImmediatePropagation()))
    }
    await other.goto(baseURL + '/scanner.html')
    await expect(other.locator('#items button')).toHaveCount(2)
    await page.getByRole('button', { name: 'Очистить' }).click()
    await page.getByLabel('Сохранять историю').uncheck()
    await other.locator('input[type=file]').setInputFiles(path.join(__dirname, 'fixtures', 'ean13.png'))
    await expect(other.locator('dialog pre')).toHaveText('4006381333931')
    await expect(other.locator('#items button')).toHaveCount(0)
    await expect(other.getByLabel('Сохранять историю')).not.toBeChecked()
    await page.reload()
    await expect(page.getByText('История пуста')).toBeVisible()
  })
}

async function delayEventsAndFailFirstWrite(other, key) {
  await other.addInitScript(storageKey => {
    const queued = []
    function delay(event) {
      if (event.key !== storageKey) return
      event.stopImmediatePropagation()
      queued.push(event)
    }
    window.addEventListener('storage', delay)
    window.queuedChanges = queued
    window.flushChanges = () => {
      window.removeEventListener('storage', delay)
      for (const change of queued) window.dispatchEvent(new StorageEvent('storage', change))
    }
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function(key, value) {
      if (key !== storageKey) return write.call(this, key, value)
      Storage.prototype.setItem = write
      throw new DOMException('Quota', 'QuotaExceededError')
    }
  }, key)
}

async function flushChanges(other, count) {
  await other.waitForFunction(expected => window.queuedChanges.length === expected, count)
  await other.evaluate(() => window.flushChanges())
}

test('queued clear and rescan supersede a failed local clear with the same stored snapshot', async ({ context, page, baseURL }) => {
  const other = await context.newPage()
  await delayEventsAndFailFirstWrite(other, 'hookah-scan:v1')
  await other.goto(baseURL + '/scanner.html')
  await other.getByRole('button', { name: 'Очистить' }).click()
  await expect(other.getByText(/Не удалось сохранить изменения/)).toBeVisible()
  await page.getByRole('button', { name: 'Очистить' }).click()
  await enter(page, '04006381333931')
  await enter(page, '0036000291452')
  await flushChanges(other, 3)
  await expect(other.locator('#history-undo')).toBeHidden()
  await enter(other, '4006381333931')
  await page.reload()
  await expect(page.locator('#items button span')).toHaveText(['4006381333931', '0036000291452', '04006381333931'])
})

test('a failed resume respects a pause even with queued preference events', async ({ context, page, baseURL }) => {
  const saving = page.getByLabel('Сохранять историю')
  await saving.uncheck()
  const other = await context.newPage()
  await delayEventsAndFailFirstWrite(other, 'hookah-scan:save-history')
  await other.goto(baseURL + '/scanner.html')
  const toggle = other.getByLabel('Сохранять историю')
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await saving.check()
  await saving.uncheck()
  await flushChanges(other, 2)
  await enter(other, '4006381333931')
  await page.reload()
  await expect(page.locator('#items button')).toHaveCount(2)
  await expect(toggle).not.toBeChecked()
  await expect(other.locator('#history-setting-warning')).toContainText('включить')
  await toggle.check()
  await expect(saving).toBeChecked()
  await expect(other.locator('#items button')).toHaveCount(2)
  await enter(other, '4006381333931')
  await expect(page.locator('#items button')).toHaveCount(3)
})

test('a failed pause stays local until a successful retry', async ({ context, page, baseURL }) => {
  const other = await context.newPage()
  await delayEventsAndFailFirstWrite(other, 'hookah-scan:save-history')
  await other.goto(baseURL + '/scanner.html')
  const toggle = other.getByLabel('Сохранять историю')
  const saving = page.getByLabel('Сохранять историю')
  await toggle.uncheck()
  await expect(other.locator('#history-setting-warning')).toContainText('до перезагрузки')
  await expect(saving).toBeChecked()
  await saving.uncheck()
  await saving.check()
  await flushChanges(other, 2)
  await expect(toggle).not.toBeChecked()
  await enter(other, '4006381333931')
  await expect(other.locator('#items button')).toHaveCount(2)
  await toggle.check()
  await expect(other.locator('#history-setting-warning')).toBeEmpty()
  await toggle.uncheck()
  await expect(saving).not.toBeChecked()
  await page.reload()
  await expect(saving).not.toBeChecked()
  await expect(page.locator('#items button')).toHaveCount(2)
})
