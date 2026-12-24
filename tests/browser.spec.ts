import { test, expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

test('sign up, review a live cart and explicitly place a simulated order', async ({ page }, testInfo) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'New to Twiggy? Create an account' }).click()
  await page.getByLabel('Email').fill(`${testInfo.project.name}@example.com`)
  await page.getByLabel('Password').fill('test-password-1234')
  await page.getByLabel('Name', { exact: true }).fill('Anika')
  await page.getByLabel('City', { exact: true }).selectOption('Bengaluru')
  await page.getByLabel('Delivery address').fill('22 Demo Road')
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'What are you craving?' })).toBeVisible()
  if (process.env.TWIGGY_LIVE_E2E !== '1') await expect(page.getByText('Genie is offline.', { exact: false })).toBeVisible()
  if (process.env.CAPTURE_SCREENSHOTS === '1') {
    await mkdir('docs/screenshots', { recursive: true })
    await page.screenshot({ path: `docs/screenshots/${testInfo.project.name}.png` })
  }
  if (testInfo.project.name === 'mobile') await page.getByRole('button', { name: 'Toggle navigation' }).click()
  await page.getByRole('button', { name: 'Explore', exact: true }).click()
  await page.getByLabel('Search dishes or restaurants').fill('Chaat Hub 1')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const restaurant = page.locator('article.restaurant').filter({ has: page.getByRole('heading', { name: 'Chaat Hub 1', exact: true }) })
  await expect(restaurant).toBeVisible()
  await restaurant.getByRole('button', { name: /^Add / }).first().click()
  if (testInfo.project.name === 'mobile') await page.getByRole('button', { name: /^Cart 1$/ }).click()
  const review = page.getByRole('button', { name: 'Review order' })
  await expect(review).toBeEnabled()
  await review.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByText('Deliver to 22 Demo Road')).toBeVisible()
  const before = await page.request.get('/api/orders')
  expect(await before.json()).toEqual([])
  await page.getByRole('button', { name: 'Confirm simulated order' }).click()
  await expect(page.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Chaat Hub 1', exact: true })).toBeVisible()
})

test('streams a real Genie tool trace and waits for explicit approval', async ({ page, context, request }, testInfo) => {
  test.skip(process.env.TWIGGY_LIVE_E2E !== '1' || testInfo.project.name !== 'desktop', 'Requires configured Gemini and desktop Chromium.')
  test.setTimeout(90_000)
  const evaluated = await request.post('/api/eval/token', {
    data: { city: 'Bengaluru', diet: 'veg', allergens: [], budget: 600 },
  })
  expect(evaluated.ok()).toBe(true)
  const { token } = await evaluated.json()
  await context.addCookies([{ name: 'twiggy_session', value: token, url: process.env.TWIGGY_TEST_ORIGIN || `http://127.0.0.1:${process.env.TWIGGY_TEST_PORT ?? '4183'}`, httpOnly: true, sameSite: 'Strict' }])
  await page.goto('/')
  const requestTrace = () => page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/chat' && response.request().method() === 'POST',
  )
  const completedTools = (stream: string) => stream.split('\n\n').flatMap(frame => {
    const [event, line] = frame.split('\n')
    if (event !== 'event: tool' || !line?.startsWith('data: ')) return []
    const activity = JSON.parse(line.slice(6))
    return activity.state === 'completed' ? [activity.name] : []
  })
  const preparation = requestTrace()
  await page.getByRole('textbox', { name: 'Ask Genie' }).fill('Add one Mysore Masala Dosa from Chaat Hub 1 to my cart, then preview the order.')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByRole('heading', { name: 'MCP activity' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('heading', { name: 'Review your order' })).toBeVisible({ timeout: 60_000 })
  expect(await (await page.request.get('/api/orders')).json()).toEqual([])
  const preparedTools = completedTools(await (await preparation).text())
  expect(preparedTools).toEqual(expect.arrayContaining(['search_restaurants', 'add_to_cart', 'preview_order']))
  expect(preparedTools).not.toContain('place_order')
  if (process.env.CAPTURE_SCREENSHOTS === '1') {
    await mkdir('docs/screenshots', { recursive: true })
    await page.screenshot({ path: 'docs/screenshots/live-preview.png' })
  }
  await page.getByRole('button', { name: 'Reply in chat' }).click()
  const approval = requestTrace()
  await page.getByRole('textbox', { name: 'Ask Genie' }).fill('Yes, place my order.')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByText('Your simulated order was placed.', { exact: false })).toBeVisible()
  expect(await (await page.request.get('/api/orders')).json()).toHaveLength(1)
  expect(completedTools(await (await approval).text())).toEqual(['place_order'])
})

test('voice transcript stays in the draft and unsupported browsers keep text input', async ({ browser, request }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Run the controlled browser voice contracts once.')
  const issued = await request.post('/api/eval/token', {
    data: { city: 'Bengaluru', diet: 'veg', allergens: [], budget: 500 },
  })
  const { token } = await issued.json()
  const origin = `http://127.0.0.1:${process.env.TWIGGY_TEST_PORT ?? '4183'}`
  for (const supported of [true, false]) {
    const context = await browser.newContext({ baseURL: origin })
    try {
      await context.addCookies([{ name: 'twiggy_session', value: token, url: origin, httpOnly: true }])
      await context.addInitScript(hasRecognition => {
        class BrowserSpeechFixture {
          onresult?: (event: unknown) => void
          onend?: () => void
          start() { queueMicrotask(() => { this.onresult?.({ results: [[{ transcript: 'Yes, place my order.' }]] }); this.onend?.() }) }
          stop() { this.onend?.() }
          abort() { this.onend?.() }
        }
        Object.defineProperty(window, 'SpeechRecognition', { value: hasRecognition ? BrowserSpeechFixture : undefined })
        Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined })
      }, supported)
      const page = await context.newPage()
      const sent: string[] = []
      page.on('request', entry => { if (entry.url().endsWith('/api/chat')) sent.push(entry.method()) })
      await page.goto('/')
      await page.getByRole('button', { name: 'Start microphone' }).click()
      if (supported) {
        await expect(page.getByRole('textbox', { name: 'Ask Genie' })).toHaveValue('Yes, place my order.')
        await expect(page.getByText('Review the transcription and send it when ready.')).toBeVisible()
      } else {
        await expect(page.getByText('This browser does not support voice input.', { exact: false })).toBeVisible()
        await expect(page.getByRole('textbox', { name: 'Ask Genie' })).toBeEditable()
      }
      expect(sent).toEqual([])
      expect(await (await page.request.get('/api/orders')).json()).toEqual([])
    } finally {
      await context.close()
    }
  }
})
