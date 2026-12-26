const { test, expect } = require('@playwright/test')
const QRCode = require('qrcode')

test.beforeEach(async ({ context, page, baseURL }) => {
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === baseURL) return route.continue()
    return route.abort()
  })
  await page.goto(baseURL + '/scanner.html')
})

async function transfer(page, type, names = [], target = '#viewer') {
  const files = await Promise.all(names.map(async name => ({
    name,
    data: name.endsWith('.png') ? (await QRCode.toBuffer(name, { width: 512 })).toString('base64') : '',
  })))
  return page.locator(target).evaluate((node, { type, files }) => {
    const data = new DataTransfer()
    data.items.add('ordinary text', 'text/plain')
    for (const { name, data: encoded } of files) {
      const bytes = encoded ? Uint8Array.from(atob(encoded), c => c.charCodeAt(0)) : 'bad file'
      data.items.add(new File([bytes], name, { type: name.endsWith('.txt') ? 'text/plain' : 'image/png' }))
    }
    const options = { bubbles: true, cancelable: true }
    const event = type === 'paste'
      ? new ClipboardEvent(type, { ...options, clipboardData: data })
      : new DragEvent(type, { ...options, dataTransfer: data })
    node.dispatchEvent(event)
    return event.defaultPrevented
  }, { type, files })
}

test('viewer restores status on leave and accepts repeated drops on its children', async ({ page }) => {
  const picker = page.locator('input[type=file]')
  await picker.evaluate(input => {
    const original = new DataTransfer()
    original.items.add(new File(['untouched'], 'original.png', { type: 'image/png' }))
    input.files = original.files
  })
  const status = page.locator('#status')
  await page.getByRole('button', { name: 'Сравнить' }).click()
  const initial = await status.innerText()
  const files = ['skip.txt', 'first.png']
  expect(await transfer(page, 'dragover', files, '#art')).toBe(true)
  await expect(status).toContainText('Отпустите')
  await transfer(page, 'dragleave', [], '#art')
  await expect(status).toHaveText(initial)
  for (let i = 0; i < 2; i++) {
    expect(await transfer(page, 'drop', files, '#art')).toBe(true)
    await expect(page.locator('dialog pre')).toHaveText('first.png')
    await expect(page.locator('dialog')).toBeVisible()
    await expect(page.locator('#report')).toContainText('ZXing')
    expect(await transfer(page, 'paste', ['ignored.png'], '#close')).toBe(false)
    await page.locator('#close').click()
  }
  await expect(page.locator('#items button')).toHaveCount(1)
  await transfer(page, 'paste', ['pasted.png'], 'body')
  await expect(page.locator('dialog pre')).toHaveText('pasted.png')
  await page.locator('#delete-record').click()
  await expect(page.locator('#items button')).toHaveCount(1)
  expect(await picker.evaluate(input => Array.from(input.files, file => file.name))).toEqual(['original.png'])
})

test('paste filters files and can replace a batch with a single scan after errors', async ({ page }) => {
  expect(await transfer(page, 'paste', ['a.png', 'skip.txt', 'broken', 'b.png'], 'body')).toBe(true)
  const panel = page.locator('#photo-results')
  await expect(panel).toContainText('Обработано 3 из 3 · Успешно 2')
  await expect(panel.locator('bdi')).toHaveText(['a.png', 'broken', 'b.png'])
  await expect(panel.locator('.photo-error')).toContainText('Не удалось')
  await transfer(page, 'drop', ['broken'])
  await expect(page.locator('#status')).toContainText('Не удалось')
  await expect(panel).toBeHidden()
  expect(await transfer(page, 'paste', ['next.png'], 'body')).toBe(true)
  await expect(page.locator('dialog pre')).toHaveText('next.png')
})

test('text and editing stay native while file drops cannot navigate away', async ({ page }) => {
  const image = ['skip.png']
  expect(await transfer(page, 'paste')).toBe(false)
  expect(await transfer(page, 'paste', ['skip.txt'])).toBe(false)
  expect(await transfer(page, 'paste', image, '#manual input')).toBe(false)
  await page.locator('header').evaluate(el => { el.contentEditable = 'true' })
  expect(await transfer(page, 'paste', image, 'header')).toBe(false)
  expect(await transfer(page, 'drop')).toBe(false)
  expect(await transfer(page, 'drop', image, 'body')).toBe(true)
  expect(await transfer(page, 'drop', ['skip.txt'])).toBe(true)
  await expect(page.locator('#status')).toContainText('Поместите')
  await expect(page.locator('dialog')).toBeHidden()
})

test('a new paste cancels a pending drop without saving its result', async ({ page }) => {
  await page.evaluate(() => {
    const decode = Image.prototype.decode
    Image.prototype.decode = async function () {
      Image.prototype.decode = decode
      await new Promise(resolve => { window.resumePhoto = resolve })
      return decode.call(this)
    }
  })
  await transfer(page, 'drop', ['old.png', 'queued.png'])
  await expect(page.locator('#photo-results li')).toHaveCount(2)
  await transfer(page, 'paste', ['new.png'])
  await page.evaluate(() => window.resumePhoto())
  await expect(page.locator('dialog pre')).toHaveText('new.png')
  await expect(page.locator('#photo-results')).toBeHidden()
  await expect(page.locator('#items button')).toHaveCount(1)
})
