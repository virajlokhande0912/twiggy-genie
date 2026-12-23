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
  await page.getByRole('textbox', { name: 'Ask Genie' }).fill('Add one Mysore Masala Dosa from Chaat Hub 1 to my cart, then preview the order.')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByRole('heading', { name: 'MCP activity' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('heading', { name: 'Review your order' })).toBeVisible({ timeout: 60_000 })
  expect(await (await page.request.get('/api/orders')).json()).toEqual([])
  if (process.env.CAPTURE_SCREENSHOTS === '1') {
    await mkdir('docs/screenshots', { recursive: true })
    await page.screenshot({ path: 'docs/screenshots/live-preview.png' })
  }
  await page.getByRole('button', { name: 'Confirm simulated order' }).click()
  await expect(page.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible()
})
