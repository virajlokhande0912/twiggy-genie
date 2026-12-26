import { devices, test, expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

test('sign up, review a live cart and explicitly place a simulated order', async ({ page }, testInfo) => {
  test.setTimeout(85_000)
  await page.goto('/')
  await page.getByRole('button', { name: 'New to Twiggy? Create an account' }).click()
  await page.getByLabel('Email').fill(`${testInfo.project.name}@example.com`)
  await page.getByLabel('Password').fill('test-password-1234')
  await page.getByLabel('Name', { exact: true }).fill('Anika')
  await page.getByLabel('City', { exact: true }).selectOption('Bengaluru')
  await page.getByLabel('Delivery address').fill('22 Demo Road')
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'What are you craving, Anika?' })).toBeVisible()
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
  await expect(restaurant.getByText('South Indian', { exact: true })).toBeVisible()
  await expect(restaurant.getByText(/Spice \d\/5/).first()).toBeVisible()
  const menuButton = restaurant.getByRole('button', { name: 'View menu' })
  await menuButton.click()
  const menu = page.getByRole('dialog', { name: 'Chaat Hub 1' })
  await expect(menu.getByRole('button', { name: /^Add / }).first()).toBeVisible()
  await menu.getByRole('button', { name: 'Close menu' }).click()
  await expect(menuButton).toBeFocused()
  await restaurant.getByRole('button', { name: /^Add / }).first().click()
  const cartButton = page.locator('button[aria-label^="Cart,"]')
  await expect(cartButton).toHaveAccessibleName('Cart, 1 item')
  await expect(cartButton).toBeVisible()
  await cartButton.click()
  const cartPanel = page.getByRole('dialog', { name: 'Your cart' })
  await expect(cartPanel.getByText('Estimated delivery')).toBeVisible()
  await expect(cartPanel.getByRole('region', { name: 'Safety Shield' })).toBeVisible()
  await cartPanel.getByRole('button', { name: /^Increase / }).click()
  await expect(cartButton).toHaveAccessibleName('Cart, 2 items')
  await cartPanel.getByRole('button', { name: /^Decrease / }).click()
  await expect(cartButton).toHaveAccessibleName('Cart, 1 item')
  await page.keyboard.press('Escape')
  await expect(cartPanel).toHaveCount(0)
  await expect(cartButton).toBeFocused()
  await page.goto('/#profile')
  await expect(cartButton).toBeVisible()
  await cartButton.click()
  const review = cartPanel.getByRole('button', { name: 'Review order' })
  await expect(review).toBeEnabled()
  await review.click()
  const preview = page.getByRole('dialog', { name: 'Review your order' })
  await expect(preview.getByRole('list', { name: 'Order items' })).toBeVisible()
  await expect(page.getByText('Deliver to 22 Demo Road')).toBeVisible()
  const before = await page.request.get('/api/orders')
  expect(await before.json()).toEqual([])
  await page.getByRole('button', { name: 'Confirm simulated order' }).click()
  await expect(page.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Chaat Hub 1', exact: true })).toBeVisible()
  const updates = page.getByLabel('Order updates', { exact: true })
  await expect(updates.getByText('Order placed', { exact: true })).toHaveCount(0)
  if (testInfo.project.name === 'desktop') {
    await page.getByRole('button', { name: 'Track order →' }).click()
    const timeline = page.getByRole('list', { name: 'Delivery timeline' })
    await expect(timeline.getByRole('listitem')).toHaveCount(5)
    for (const label of ['Your food is ready', 'Your order is out for delivery']) {
      await expect(updates.getByText(label, { exact: true })).toHaveCount(1, { timeout: 55_000 })
    }
    await expect(timeline.locator('[aria-current="step"]')).toContainText('DELIVERED', { timeout: 55_000 })
    await expect(updates.getByRole('button', { name: /Dismiss/ })).toHaveCount(2)
    const bell = page.locator('button[aria-label^="Notifications,"]')
    await expect(bell).toHaveAccessibleName('Notifications, 2 unread')
    await bell.click()
    const panel = page.getByRole('dialog', { name: 'Notifications' })
    await expect(panel.locator('time')).toHaveCount(2)
    await expect(panel.getByText('Unread', { exact: true })).toHaveCount(2)
    await panel.getByRole('button', { name: 'Mark as read: Your food is ready' }).click()
    await expect(panel.getByText('Read', { exact: true })).toHaveCount(1)
    await expect(bell).toHaveAccessibleName('Notifications, 1 unread')
    await page.reload()
    await expect(timeline.locator('[aria-current="step"]')).toContainText('DELIVERED')
    await expect(page.getByRole('heading', { name: 'Chaat Hub 1', exact: true })).toBeVisible()
    await expect(page.getByLabel('Order updates', { exact: true })).toHaveCount(0)
    await expect(bell).toHaveAccessibleName('Notifications, 1 unread')
    await bell.click()
    await expect(panel.getByText('Read', { exact: true })).toHaveCount(1)
    await expect(panel.getByText('Unread', { exact: true })).toHaveCount(1)
  }
})

test('workspace controls align across screen sizes and the hero follows the signed-in profile', async ({ page }, testInfo) => {
  await page.goto('/')
  const origin = new URL(page.url()).origin
  const preferences = { city: 'Bengaluru', diet: 'veg', allergens: [] }
  async function account(name: string) {
    const evaluated = await page.request.post('/api/eval/token', { data: preferences })
    expect(evaluated.ok()).toBe(true)
    const { token } = await evaluated.json()
    const updated = await page.request.put('/api/profile', {
      headers: { Authorization: `Bearer ${token}` },
      data: { ...preferences, name, address: '22 Demo Road' },
    })
    expect(updated.ok()).toBe(true)
    return token as string
  }
  const first = await account('Nandini')
  const second = await account('Rahul Sharma')
  const authenticate = (token: string) => page.context().addCookies([{ name: 'twiggy_session', value: token, url: origin, httpOnly: true }])
  await authenticate(second)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'What are you craving, Rahul Sharma?' })).toBeVisible()
  const bell = page.getByRole('button', { name: 'Notifications, 0 unread' })
  const cart = page.getByRole('button', { name: 'Cart, 0 items' })
  const mic = page.getByRole('button', { name: 'Start microphone' })
  const send = page.getByRole('button', { name: 'Send message' })
  await expect(bell).toBeVisible()
  const widths = testInfo.project.name === 'mobile' ? [320, 393] : [900, 1440]
  for (const width of widths) {
    await page.setViewportSize({ width, height: 850 })
    const header = (await page.locator('.topbar').boundingBox())!
    const title = (await page.locator('.workspace-label').boundingBox())!
    const bellBox = (await bell.boundingBox())!
    const cartBox = (await cart.boundingBox())!
    expect(bellBox.x).toBeGreaterThan(title.x + title.width)
    expect(cartBox.x - bellBox.x - bellBox.width).toBe(8)
    expect(cartBox.y).toBe(bellBox.y)
    expect(header.x + header.width - cartBox.x - cartBox.width).toBeLessThanOrEqual(30)
    expect(header.x + header.width).toBeGreaterThan(cartBox.x + cartBox.width)
    const micBox = (await mic.boundingBox())!
    const sendBox = (await send.boundingBox())!
    const icon = (await mic.locator('svg').boundingBox())!
    expect([micBox.width, micBox.height, micBox.y]).toEqual([sendBox.width, sendBox.height, sendBox.y])
    expect([icon.width, icon.height]).toEqual([20, 20])
    expect(Math.abs(icon.x + icon.width / 2 - micBox.x - micBox.width / 2)).toBeLessThan(1)
    expect(Math.abs(icon.y + icon.height / 2 - micBox.y - micBox.height / 2)).toBeLessThan(1)
    const clipping = await page.locator('.chat-scroll').evaluate(node => node.scrollWidth > node.clientWidth)
    expect(clipping).toBe(false)
    if (testInfo.project.name === 'desktop') {
      const sidebar = (await page.locator('.sidebar').boundingBox())!
      const brandText = (await page.locator('.sidebar .brand > b').boundingBox())!
      expect(brandText.x + brandText.width).toBeLessThanOrEqual(sidebar.x + sidebar.width)
    }
  }
  await bell.click()
  const notices = page.getByRole('dialog', { name: 'Notifications' })
  await expect(notices).toBeVisible()
  await notices.getByRole('button', { name: 'Close notifications' }).click()
  await cart.click()
  const drawer = page.getByRole('dialog', { name: 'Your cart' })
  await expect(drawer).toBeVisible()
  await drawer.getByRole('button', { name: 'Close cart' }).click()
  if (testInfo.project.name === 'mobile') {
    const toggle = page.getByRole('button', { name: 'Toggle navigation' })
    await toggle.click()
    await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(toggle).toBeFocused()
    await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeHidden()
    await toggle.click()
  }
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await authenticate(first)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'What are you craving, Nandini?' })).toBeVisible()
  for (const name of ['   ', undefined]) {
    const unavailableName = async (route: import('@playwright/test').Route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...await response.json(), name } })
    }
    await page.route('**/api/profile', unavailableName)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'What are you craving?', exact: true })).toBeVisible()
    await page.unroute('**/api/profile', unavailableName)
  }
})

test('saved safety checks render while the cart and live connection are still loading', async ({ page }, testInfo) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'New to Twiggy? Create an account' }).click()
  await page.getByLabel('Email').fill(`safety-${testInfo.project.name}@example.com`)
  await page.getByLabel('Password').fill('test-password-1234')
  await page.getByLabel('Name', { exact: true }).fill('Profile Tester')
  await page.getByLabel('City', { exact: true }).selectOption('Bengaluru')
  await page.getByLabel('Diet', { exact: true }).selectOption('jain')
  await page.getByLabel('Allergens').fill('groundnut, dairy')
  await page.getByLabel('Default budget').fill('425')
  await page.getByLabel('Delivery address').fill('22 Demo Road')
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'What are you craving, Profile Tester?' })).toBeVisible()
  await page.route('**/api/live', route => route.abort())
  await page.route('**/api/cart', () => { /* Keep this request pending to check initial rendering. */ })
  await page.reload()
  const cart = page.getByRole('button', { name: 'Cart, 0 items' })
  await cart.click()
  const panel = page.getByRole('dialog', { name: 'Your cart' })
  await expect(panel.getByText('Jain', { exact: true })).toBeVisible()
  await expect(panel.getByText(/peanut/)).toContainText('dairy')
  await expect(panel.getByText('₹425', { exact: true })).toBeVisible()
  await expect(panel.getByText('Loading your cart…')).toBeVisible()
  await panel.getByRole('button', { name: 'Close cart' }).click()
  await page.goto('/#profile')
  await page.getByLabel('Default budget').fill('500')
  await page.getByRole('button', { name: 'Save preferences' }).click()
  await expect(page.getByText('Preferences saved.')).toBeVisible()
  await cart.click()
  await expect(panel.getByText('₹500', { exact: true })).toBeVisible()
  await page.reload()
  await cart.click()
  await expect(panel.getByText('₹500', { exact: true })).toBeVisible()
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
  await expect(page.getByRole('heading', { name: 'Review your order' })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('heading', { name: 'MCP activity' })).toHaveCount(0)
  expect(await (await page.request.get('/api/orders')).json()).toEqual([])
  const preparedTools = completedTools(await (await preparation).text())
  expect(preparedTools).toEqual(expect.arrayContaining(['search_restaurants', 'add_to_cart', 'preview_order']))
  expect(preparedTools).not.toContain('place_order')
  if (process.env.CAPTURE_SCREENSHOTS === '1') {
    await mkdir('docs/screenshots', { recursive: true })
    await page.screenshot({ path: 'docs/screenshots/live-preview.png' })
  }
  await page.getByRole('button', { name: 'Reply in chat' }).click()
  await expect(page.getByRole('button', { name: 'Cart, 1 item' })).toBeVisible()
  await page.getByText('Genie’s activity', { exact: false }).click()
  await expect(page.getByText('Add to cart', { exact: true })).toBeVisible()
  await expect(page.getByText('Prepare order review', { exact: true })).toBeVisible()
  const approval = requestTrace()
  await page.getByRole('textbox', { name: 'Ask Genie' }).fill('Yes, place my order.')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByText('Your simulated order was placed.', { exact: false })).toBeVisible()
  expect(await (await page.request.get('/api/orders')).json()).toHaveLength(1)
  expect(completedTools(await (await approval).text())).toEqual(['place_order'])
})

test('voice keeps cumulative speech once, resumes after a pause, and never submits the draft', async ({ browser, request }, testInfo) => {
  const issued = await request.post('/api/eval/token', {
    data: { city: 'Bengaluru', diet: 'veg', allergens: [], budget: 500 },
  })
  const { token } = await issued.json()
  const origin = `http://127.0.0.1:${process.env.TWIGGY_TEST_PORT ?? '4183'}`
  for (const mode of ['supported', 'denied', 'unsupported']) {
    const context = await browser.newContext({ baseURL: origin, isMobile: testInfo.project.name === 'mobile', hasTouch: testInfo.project.name === 'mobile' })
    try {
      await context.addCookies([{ name: 'twiggy_session', value: token, url: origin, httpOnly: true }])
      await context.addInitScript(recognitionMode => {
        class BrowserSpeechFixture {
          static sessions = 0
          continuous = false
          interimResults = false
          number = 0
          onresult?: (event: unknown) => void
          onerror?: (event: { error: string }) => void
          onend?: () => void
          start() {
            if (!this.continuous || !this.interimResults) throw Error('Continuous results expected')
            this.number = ++BrowserSpeechFixture.sessions
            queueMicrotask(() => {
              if (recognitionMode === 'denied') { this.onerror?.({ error: 'not-allowed' }); this.onend?.(); return }
              const phrases = this.number === 1 ? ['hello'] : this.number === 2 ? ['add one paneer dish'] : ['another request']
              const update = { results: phrases.map(transcript => [{ transcript }]) }
              this.onresult?.(update)
              this.onresult?.(update)
              if (this.number === 1) setTimeout(() => this.onend?.(), 300)
            })
          }
          stop() { this.onend?.() }
          abort() { this.onend?.() }
        }
        Object.defineProperty(window, 'SpeechRecognition', { value: recognitionMode === 'unsupported' ? undefined : BrowserSpeechFixture })
        Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined })
      }, mode)
      const page = await context.newPage()
      const sent: string[] = []
      page.on('request', entry => { if (entry.url().endsWith('/api/chat')) sent.push(entry.method()) })
      await page.goto('/')
      await page.getByRole('button', { name: 'Start microphone' }).click()
      if (mode === 'supported') {
        await expect(page.getByRole('textbox', { name: 'Ask Genie' })).toHaveValue('hello add one paneer dish')
        await expect(page.getByRole('button', { name: 'Send message' })).toBeDisabled()
        await page.getByRole('button', { name: 'Stop microphone' }).click()
        await expect(page.getByText('Microphone stopped. Review your draft before sending.')).toBeVisible()
        await page.getByRole('textbox', { name: 'Ask Genie' }).fill('')
        await page.getByRole('button', { name: 'Start microphone' }).click()
        await expect(page.getByRole('textbox', { name: 'Ask Genie' })).toHaveValue('another request')
        await page.getByRole('button', { name: 'Stop microphone' }).click()
      } else if (mode === 'unsupported') {
        await expect(page.getByText('Voice input isn’t supported in this browser.', { exact: false })).toBeVisible()
        await expect(page.getByRole('textbox', { name: 'Ask Genie' })).toBeEditable()
      } else {
        await expect(page.getByText('Microphone access was denied.', { exact: false })).toBeVisible()
        await expect(page.getByRole('textbox', { name: 'Ask Genie' })).toBeEditable()
      }
      expect(sent).toEqual([])
      expect(await (await page.request.get('/api/orders')).json()).toEqual([])
    } finally {
      await context.close()
    }
  }
})

test('browser history restores sections and autocomplete uses real catalogue entries', async ({ page, context, request }, info) => {
  const token = (await (await request.post('/api/eval/token', { data: { city: 'Bengaluru', diet: 'veg', budget: 600 } })).json()).token
  await context.addCookies([{ name: 'twiggy_session', value: token, url: 'http://127.0.0.1:' + (process.env.TWIGGY_TEST_PORT ?? '4183') }])
  await page.goto('/')
  async function navigate(name: string) {
    if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Toggle navigation' }).click()
    await page.getByRole('navigation', { name: 'Workspace' }).getByRole('button', { name, exact: true }).click()
  }
  await navigate('Explore')
  const input = page.getByRole('combobox', { name: 'Search dishes or restaurants' })
  await input.fill('pan')
  const choices = page.getByRole('listbox', { name: 'Catalogue suggestions' })
  await expect(choices.getByRole('option').first()).toBeVisible()
  const selected = (await choices.getByRole('option').first().locator('span').textContent())!
  if (info.project.name === 'mobile') await choices.getByRole('option').first().tap()
  else { await input.press('ArrowDown'); await input.press('Enter') }
  await expect(input).toHaveValue(selected)
  await expect(page.getByText(selected, { exact: true }).last()).toBeVisible()
  await navigate('Profile')
  await expect(page.getByRole('heading', { name: 'Delivery preferences' })).toBeVisible()
  await navigate('MCP guide')
  await expect(page.getByRole('heading', { name: 'Connect an MCP client' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Delivery preferences' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Explore Bengaluru' })).toBeVisible()
  await page.goForward()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Delivery preferences' })).toBeVisible()
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Toggle navigation' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Forgot password?' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Delivery preferences' })).toHaveCount(0)
})

test('assistant Markdown renders safely and MCP diagnostics stay in the guide', async ({ page, context, request }, info) => {
  test.skip(info.project.name !== 'desktop', 'One rendering and trace-isolation contract is sufficient.')
  const token = (await (await request.post('/api/eval/token', { data: { city: 'Bengaluru', diet: 'veg' } })).json()).token
  await context.addCookies([{ name: 'twiggy_session', value: token, url: 'http://127.0.0.1:' + (process.env.TWIGGY_TEST_PORT ?? '4183') }])
  await page.route('**/api/chat', route => route.fulfill({ contentType: 'text/event-stream', body: [
    ['tool', { callId: 'render-example', name: 'search_restaurants', state: 'completed', ms: 68, keys: ['privateKey'], summary: { secret: 'hidden' } }],
    ['text', '### Recommendations\n\n1. **Egg Fried Rice** from *Grill Cafe*\n\n- Another option\n\n<img src=x onerror="window.untrusted=true">'],
    ['done', {}],
  ].map(([name, data]) => 'event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n').join('') }))
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Ask Genie' }).fill('Show dishes')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByRole('heading', { name: 'Recommendations' })).toBeVisible()
  await expect(page.locator('.message-markdown ol strong')).toHaveText('Egg Fried Rice')
  await expect(page.locator('.message-markdown ol em')).toHaveText('Grill Cafe')
  await expect(page.locator('.message-markdown ul li')).toHaveText('Another option')
  await expect(page.locator('.message-markdown img')).toHaveCount(0)
  await expect(page.getByText('search_restaurants', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'MCP guide' }).click()
  await expect(page.locator('.diagnostics').getByText('search_restaurants', { exact: true })).toBeVisible()
  await expect(page.getByText('completed · 68 ms')).toBeVisible()
  await expect(page.getByText('privateKey', { exact: true })).toHaveCount(0)
})

test('a group invite connects independent browser accounts and keeps approval with the host', async ({ browser, request }, info) => {
  test.setTimeout(65_000)
  const origin = 'http://127.0.0.1:' + (process.env.TWIGGY_TEST_PORT ?? '4183')
  const device = info.project.name === 'mobile' ? devices['Pixel 7'] : devices['Desktop Chrome']
  async function account() {
    const response = await request.post('/api/eval/token', { data: { city: 'Bengaluru', diet: 'veg', budget: 1000 } })
    const { token } = await response.json()
    const context = await browser.newContext({ ...device, baseURL: origin })
    await context.addCookies([{ name: 'twiggy_session', value: token, url: origin, httpOnly: true }])
    return { token, context, page: await context.newPage() }
  }
  const host = await account()
  const guestContext = await browser.newContext({ ...device, baseURL: origin })
  const guest = { context: guestContext, page: await guestContext.newPage() }
  try {
    await host.page.goto('/')
    if (info.project.name === 'mobile') await host.page.getByRole('button', { name: 'Toggle navigation' }).click()
    await host.page.getByRole('navigation', { name: 'Workspace' }).getByRole('button', { name: 'Groups', exact: true }).click()
    await expect(host.page.getByRole('heading', { name: 'Group orders' })).toBeVisible()
    await host.page.getByRole('button', { name: 'New group order' }).click()
    await host.page.getByLabel('Group restaurant').selectOption('R001')
    await host.page.getByRole('button', { name: 'Create group', exact: true }).click()
    const shared = await host.page.getByLabel('Invite link').inputValue()
    expect(shared).toContain('/#join/')
    const id = new URL(host.page.url()).hash.split('/').at(-1)
    await host.page.reload()
    await expect(host.page.getByLabel('Invite link')).toHaveValue(shared)
    await guest.page.goto(shared)
    await guest.page.getByRole('button', { name: 'New to Twiggy? Create an account' }).click()
    await guest.page.getByLabel('Email').fill('group-guest-' + info.project.name + '@example.com')
    await guest.page.getByLabel('Password').fill('group-password-1234')
    await guest.page.getByLabel('Name', { exact: true }).fill('Guest')
    await guest.page.getByLabel('City', { exact: true }).selectOption('Bengaluru')
    await guest.page.getByLabel('Delivery address').fill('25 Guest Road')
    await guest.page.getByRole('button', { name: 'Create account', exact: true }).click()
    await guest.page.getByRole('button', { name: 'Join group' }).click()
    await expect(guest.page.getByRole('heading', { name: 'Chaat Hub 1' })).toBeVisible()
    const roster = host.page.getByRole('region', { name: 'Members 2' })
    await expect(roster.getByText('Guest', { exact: true })).toBeVisible()
    await expect(roster.getByText('Host · You', { exact: true })).toBeVisible()
    await expect(roster.getByRole('status')).toHaveText('Guest joined.')
    await guest.page.getByRole('button', { name: 'Add Mysore Masala Dosa to group', exact: true }).click()
    await expect(guest.page.getByText('Total ₹343', { exact: true })).toBeVisible()
    await guest.page.getByRole('button', { name: 'Add Mysore Masala Dosa to group', exact: true }).click()
    await expect(guest.page.getByText('Total ₹686', { exact: true })).toBeVisible()
    await guest.page.getByRole('button', { name: 'Remove one Mysore Masala Dosa', exact: true }).click()
    await expect(guest.page.getByText('Total ₹343', { exact: true })).toBeVisible()
    await expect(host.page.getByText('Total ₹343', { exact: true })).toBeVisible()
    const contributions = host.page.getByRole('list', { name: 'Contributions for Mysore Masala Dosa' })
    await expect(contributions).toContainText('Guest · 1')
    await expect(host.page.getByRole('button', { name: 'Remove one Mysore Masala Dosa', exact: true })).toHaveCount(0)
    await expect(guest.page.getByRole('button', { name: 'Review group order' })).toHaveCount(0)
    await guest.page.getByRole('button', { name: 'Leave group', exact: true }).click()
    await guest.page.getByRole('button', { name: 'Confirm leave' }).click()
    await expect(host.page.getByRole('status').filter({ hasText: 'Guest left.' })).toBeVisible()
    expect((await guest.page.request.get('/api/groups/' + id)).status()).toBe(404)
    await expect(host.page.getByText('Total ₹0', { exact: true })).toBeVisible()
    await guest.page.goto(shared)
    await guest.page.getByRole('button', { name: 'Join group' }).click()
    await guest.page.getByRole('button', { name: 'Add Mysore Masala Dosa to group', exact: true }).click()
    await host.page.goto('/#groups/' + id)
    await expect(host.page.getByText('Total ₹343', { exact: true })).toBeVisible()
    await host.page.getByRole('button', { name: 'Review group order' }).click()
    await expect(host.page.getByRole('dialog')).toBeVisible()
    expect(await (await host.page.request.get('/api/orders')).json()).toEqual([])
    await host.page.reload()
    await host.page.getByRole('button', { name: 'Continue group checkout' }).click()
    await expect(host.page.getByRole('dialog')).toBeVisible()
    await host.page.getByRole('button', { name: 'Confirm simulated order' }).click()
    await expect(host.page.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible()
    await host.page.getByRole('button', { name: 'Cancel order' }).click()
    await expect(host.page.getByText('CANCELLED', { exact: true })).toBeVisible()
    await expect(host.page.getByLabel('Order updates', { exact: true }).getByText('Order cancelled', { exact: true })).toHaveCount(0)
    await expect(guest.page.getByText('2 members · Order placed')).toBeVisible()
    expect(await (await guest.page.request.get('/api/orders')).json()).toEqual([])
  } finally { await Promise.all([host.context.close(), guest.context.close()]) }
})

test('customer can find, edit, approve and track an order, then delete the chat without deleting the order', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'The multi-turn customer flow runs once.')
  test.setTimeout(65_000)
  const email = 'customer-history@example.com'
  const password = 'customer-password-1234'
  await page.goto('/')
  await page.getByRole('button', { name: 'New to Twiggy? Create an account' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByLabel('Name', { exact: true }).fill('Customer')
  await page.getByLabel('City', { exact: true }).selectOption('Bengaluru')
  await page.getByLabel('Delivery address').fill('22 Customer Road')
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  async function say(text: string) {
    const input = page.getByRole('textbox', { name: 'Ask Genie' })
    await input.fill(text)
    const send = page.getByRole('button', { name: 'Send message' })
    const done = page.waitForResponse(response => new URL(response.url()).pathname === '/api/chat')
    await send.click()
    expect(await (await done).text()).toContain('event: done')
  }
  for (const text of ['Find something spicy under ₹300.', 'Suggest something tasty for lunch.',
    'Find vegetarian food without peanuts.', 'Get me Jain food within 30 minutes.', 'Suggest something less spicy.']) {
    await say(text)
    await expect(page.locator('.message.assistant').last()).toContainText(/open options|couldn’t find an available dish/i)
  }
  await expect(page.getByText('Option 2', { exact: true })).toBeVisible()
  await say('Add the second option to my cart.')
  await say('Make it two.')
  expect((await (await page.request.get('/api/cart')).json()).items[0].quantity).toBe(2)
  await say('Remove one item.')
  expect((await (await page.request.get('/api/cart')).json()).items[0].quantity).toBe(1)
  await say('Replace this dish with something cheaper.')
  await expect(page.locator('.message.assistant').last()).toContainText(/cart contains|couldn’t find an eligible replacement/i)
  await say('Show my cart.')
  await expect(page.locator('.message.assistant').last()).toContainText('Your cart contains')
  await say('Place my order.')
  await expect(page.getByRole('heading', { name: 'Review your order' })).toBeVisible()
  expect(await (await page.request.get('/api/orders')).json()).toEqual([])
  await page.getByRole('button', { name: 'Reply in chat' }).click()
  await say('Yes, confirm my order.')
  await say('Track my latest order.')
  await expect(page.locator('.message.assistant').last()).toContainText(/your order is/i)
  const erase = page.getByRole('button', { name: /Delete chat: Find something spicy/ })
  await erase.click()
  await page.getByRole('button', { name: 'Keep chat' }).click()
  await expect(erase).toBeVisible()
  await erase.click()
  await page.getByRole('button', { name: 'Delete chat', exact: true }).click()
  await expect(erase).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'What are you craving, Customer?' })).toBeVisible()
  await page.reload()
  await expect(erase).toHaveCount(0)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'What are you craving, Customer?' })).toBeVisible()
  await expect(erase).toHaveCount(0)
  expect(await (await page.request.get('/api/orders')).json()).toHaveLength(1)
})
