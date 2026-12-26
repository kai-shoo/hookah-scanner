const { test, expect } = require('@playwright/test')
const fs = require('node:fs/promises')
const path = require('node:path')

const ean = '4006381333931'
const gs1 = '010950600013435221TEST42'
const sensitive = /PrivateBrand|FirstName|SecondName|private.csv/

async function loadProducts(page, name, grams) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Выбрать файл|Заменить файл/ }).click()
  await (await chooser).setFiles({
    name: 'private.csv', mimeType: 'text/csv',
    buffer: Buffer.from('gtin,brand,name,grams\n0' + ean + ',PrivateBrand,' + name + ',' + grams),
  })
  await expect(page.locator('.product-status')).toContainText('private.csv · Записей 1')
}

// Feed both fixtures through the real camera loop and WASM decoders.
async function scanSeries(page) {
  const frames = await Promise.all(['ean13.png', 'gs1.png'].map(async file =>
    (await fs.readFile(path.join(__dirname, 'fixtures', file))).toString('base64')))
  await page.evaluate(async frames => {
    const images = await Promise.all(frames.map(async frame => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + frame
      await image.decode()
      return image
    }))
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 800
      canvas.height = 600
      const ctx = canvas.getContext('2d')
      const stream = canvas.captureStream(10)
      function paint() {
        if (stream.getVideoTracks()[0].readyState !== 'live') return
        const image = images[window.frameIndex || 0]
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(image, (canvas.width - image.width) / 2, (canvas.height - image.height) / 2)
        requestAnimationFrame(paint)
      }
      paint()
      return stream
    }
  }, frames)
  await page.locator('.series-toggle').click()
  await page.locator('#start').click()
  await expect(page.locator('.series-code')).toHaveText([ean])
  await page.evaluate(() => { window.frameIndex = 1 })
  await expect(page.locator('.series-code')).toHaveText([gs1, ean])
  await page.locator('#start').click()
  await page.locator('.series-summary').click()
}

test('series resolves current local products without retaining or exporting them', async ({ page, baseURL }) => {
  await page.context().route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
  await Promise.all([page.waitForResponse('**/very-high.wasm'), page.goto(baseURL + '/scanner.html')])
  await scanSeries(page)
  const requests = []
  await page.route('**/*', route => {
    requests.push(route.request().url())
    return route.abort()
  })
  const known = page.locator('.series-row').filter({ hasText: ean })
  const unknown = page.locator('.series-row').filter({ hasText: gs1 })
  await page.locator('.product-panel > summary').click()
  await loadProducts(page, 'FirstName', 75)
  await expect(known.locator('.series-product')).toHaveText('PrivateBrand · FirstName')
  await expect(known.locator('.series-weight')).toHaveText('75 г')
  await expect(unknown.locator('.series-product, .series-weight')).toHaveCount(0)
  await unknown.locator('.series-open').click()
  await expect(page.locator('.product-missing')).toBeVisible()
  await page.locator('#close').click()

  await known.locator('.series-plus').click()
  await loadProducts(page, 'SecondName', 125)
  await expect(known.locator('.series-product')).toHaveText('PrivateBrand · SecondName')
  await expect(known.locator('.series-weight')).toHaveText('125 г')
  await known.locator('.series-open').click()
  await expect(page.locator('#product-details')).toContainText('PrivateBrand · SecondName')
  await expect(page.locator('#report')).toBeEmpty()
  await page.locator('#close').click()
  await expect(page.locator('#items')).not.toContainText(sensitive)
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toMatch(sensitive)
  const download = page.waitForEvent('download')
  await page.locator('.series-export').click()
  expect(JSON.parse(await fs.readFile(await (await download).path(), 'utf8'))).toEqual([
    { type: 'Data Matrix', text: gs1, quantity: 1 },
    { type: 'EAN-13', text: ean, quantity: 2 },
  ])

  await page.locator('.series-toggle').click()
  await page.locator('.product-disconnect').click()
  await expect(page.locator('.series-product, .series-weight, .product-card')).toHaveCount(0)
  await page.locator('.series-toggle').click()
  await page.locator('.series-summary').click()
  await page.locator('.series-undo').click()
  await expect(known.locator('.series-quantity')).toHaveText('1')
  await known.locator('.series-open').click()
  await expect(page.locator('dialog pre')).toHaveText(ean)
  await expect(page.locator('#product-details')).toBeEmpty()
  await expect(page.locator('body')).not.toContainText(sensitive)
  expect(requests).toEqual([])
})

test('lookup keeps manual results available without local series or products', async ({ page, baseURL }) => {
  await page.context().route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
  await page.route(baseURL + '/scanner.html', async route => {
    const response = await route.fetch()
    const body = (await response.text()).replace('<main>', '<main><div id="lookup"></div>')
    await route.fulfill({ response, body })
  })
  await page.goto(baseURL + '/scanner.html')
  await expect(page.locator('#lookup')).toHaveCount(1)
  await page.getByLabel('Номер EAN-13 или GTIN-14').fill(ean)
  await page.getByRole('button', { name: 'Ввести' }).click()
  await expect(page.locator('dialog pre')).toHaveText(ean)
  await expect(page.locator('.series-root, .product-panel')).toHaveCount(0)
})
