import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Cart, Order, Preview } from '../server/commerce.js'
import type { Profile, Edit } from '../server/domain.js'
import type { dishCard, restaurantCard } from '../server/catalogue.js'
import { api, rupees, stream } from './api'
import { useVoice } from './voice'
import Markdown from 'react-markdown'
import { GroupPage } from './group'
import { useOrderNotices } from './order-notices'
import { orderNotices, WorkspaceIcon, WorkspacePanel, type OrderNotice } from './workspace-panels'
import './style.css'

type Dish = ReturnType<typeof dishCard>
type Restaurant = ReturnType<typeof restaurantCard>
type Match = Restaurant & { dishes: Dish[]; etaMinutes: number; dishCount: number }
type Page<T> = { matches: T[]; total: number; limit: number; page: number }
type Message = { role: 'user' | 'assistant'; content: string }
type Conversation = { id: string; title: string; state: string; messages?: Message[]; pending?: Preview | { cancelOrderId: string } }
type Trace = { callId: string; name: string; state: string; ms?: number }
type Tab = 'Genie' | 'Explore' | 'Orders' | 'Profile' | 'MCP guide' | 'Groups'
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Please try again.'
const tabs: { label: Tab; icon: string; route: string }[] = [
  { label: 'Genie', icon: '✦', route: 'genie' }, { label: 'Explore', icon: '◉', route: 'explore' }, { label: 'Orders', icon: '▤', route: 'orders' },
  { label: 'Groups', icon: '♧', route: 'groups' }, { label: 'Profile', icon: '◎', route: 'profile' }, { label: 'MCP guide', icon: '⌘', route: 'mcp-guide' },
]
const readRoute = () => location.hash.slice(1).replace(/^\//, '')
const progress: Record<string, string> = {
  search_restaurants: 'Finding suitable dishes…', get_menu: 'Checking the menu…',
  add_to_cart: 'Updating your cart…', edit_cart: 'Updating your cart…', view_cart: 'Checking your cart…',
  preview_order: 'Preparing your order review…', track_order: 'Checking your order status…',
  place_order: 'Placing your confirmed order…', cancel_order: 'Cancelling your order…',
}
const toolLabels: Record<string, string> = {
  search_restaurants: 'Search the catalogue', get_menu: 'Check a restaurant menu',
  add_to_cart: 'Add to cart', edit_cart: 'Update the cart', view_cart: 'Read the cart',
  set_cart_constraints: 'Apply order preferences', preview_order: 'Prepare order review',
  discard_preview: 'Close order review', place_order: 'Place the approved order',
  track_order: 'Check delivery status', cancel_order: 'Cancel the order',
  order_history: 'Check order history', preference_memory: 'Check saved preferences',
}
const dietNames = { veg: 'Vegetarian', jain: 'Jain', egg: 'Eggetarian', eggetarian: 'Eggetarian', nonveg: 'Non-vegetarian' }
const orderStages = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const
const orderClock = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short', timeZone: 'Asia/Kolkata' })
const orderDate = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })
const starters = [
  { icon: '♨', label: 'Spicy under ₹300', text: 'Find something spicy under ₹300.' },
  { icon: '◈', label: 'Jain in 30 minutes', text: 'Find Jain food arriving in 30 minutes.' },
  { icon: '↻', label: 'My usual lunch', text: 'Get me my usual lunch.' },
  { icon: '◷', label: 'What suits this time?', text: 'Recommend eligible dishes for this time of day.' },
]
function Brand() {
  return <div className="brand"><img src="/twiggy-mark.png" alt="" width="37" height="37" /><b>Twiggy <strong>Genie</strong></b></div>
}
function FieldProfile({ profile, cities }: { profile?: Profile; cities: string[] }) {
  return <>
    <label>Name<input name="name" required maxLength={80} defaultValue={profile?.name} autoComplete="name" /></label>
    <div className="input-pair">
      <label>City<select aria-label="City" name="city" defaultValue={profile?.city ?? ''} required>
        <option value="" disabled>Choose city</option>{cities.map(city => <option key={city}>{city}</option>)}
      </select></label>
      <label>Diet<select aria-label="Diet" name="diet" defaultValue={profile?.diet ?? 'veg'}>
        <option value="veg">Vegetarian</option><option value="jain">Jain</option>
        <option value="eggetarian">Eggetarian</option><option value="nonveg">Non-vegetarian</option>
      </select></label>
    </div>
    <label>Delivery address<input name="address" required minLength={5} maxLength={250} defaultValue={profile?.address} autoComplete="street-address" /></label>
    <div className="input-pair">
      <label>Allergens<input name="allergens" placeholder="Peanut, dairy" defaultValue={profile?.allergens.join(', ')} /></label>
      <label>Default budget (₹)<input name="budget" type="number" min="1" max="200000" defaultValue={profile?.budget_paise ? profile.budget_paise / 100 : undefined} /></label>
    </div>
    <details className="coordinates"><summary>Delivery coordinates</summary><div className="input-pair">
      <label>Latitude<input name="lat" type="number" step="any" min="-90" max="90" defaultValue={profile?.lat ?? undefined} /></label>
      <label>Longitude<input name="lng" type="number" step="any" min="-180" max="180" defaultValue={profile?.lng ?? undefined} /></label>
    </div><small>Without coordinates, the estimate starts from the city’s catalogue centre.</small></details>
  </>
}
function profileData(form: FormData) {
  const optionalNumber = (key: string) => form.get(key) ? Number(form.get(key)) : null
  return {
    name: form.get('name'), city: form.get('city'), address: form.get('address'), diet: form.get('diet'),
    allergens: String(form.get('allergens') ?? '').split(',').map(value => value.trim()).filter(Boolean),
    budget: optionalNumber('budget'), lat: optionalNumber('lat'), lng: optionalNumber('lng'),
  }
}
function AuthPage({ cities, onLogin, resetToken, resetDone }: { cities: string[]; onLogin: (profile: Profile) => void; resetToken?: string; resetDone: () => void }) {
  const [signup, setSignup] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    try {
      if (resetToken) {
        if (form.get('password') !== form.get('confirmPassword')) { setError('Enter the same password in both fields.'); return }
        await api('/api/auth/reset', 'POST', { token: resetToken, password: form.get('password') })
        resetDone(); setForgot(false); setSignup(false); setNotice('Your password was updated. Sign in with the new password.')
        return
      }
      if (forgot) {
        await api('/api/auth/forgot', 'POST', { email: form.get('email') })
        setNotice('If an account uses that email, a reset link will arrive shortly.')
        return
      }
      onLogin(await api(signup ? '/api/auth/signup' : '/api/auth/login', 'POST', {
        email: form.get('email'), password: form.get('password'), ...(signup ? { profile: profileData(form) } : {}),
      }))
    } catch (error) { setError(errorText(error)) }
    finally { setBusy(false) }
  }
  return <div className="auth-shell">
    <aside className="auth-art"><Brand /><div><p className="eyebrow">YOUR AI FOOD COMPANION</p><h1>Good food.<br />Just ask.</h1><p>Discover what’s cooking across six Indian cities.</p></div><small>India AI Open · Simulated food ordering</small></aside>
    <main className="auth-main"><form className="auth-form" onSubmit={submit}>
      <h2>{resetToken ? 'Set a new password' : forgot ? 'Reset your password' : signup ? 'Create your account' : 'Welcome back'}</h2>
      <p>{resetToken ? 'Choose a password of at least 10 characters.' : forgot ? 'Enter the email for your Twiggy account.' : signup ? 'Tell Genie where to deliver and what to keep off your plate.' : 'Sign in to find your next meal.'}</p>
      {!resetToken && <label>Email<input name="email" type="email" required autoComplete="email" /></label>}
      {(!forgot || resetToken) && <label>{resetToken ? 'New password' : 'Password'}<input name="password" type="password" required minLength={10} autoComplete={signup || resetToken ? 'new-password' : 'current-password'} /></label>}
      {resetToken && <label>Confirm new password<input name="confirmPassword" type="password" required autoComplete="new-password" /></label>}
      {signup && !forgot && !resetToken && <FieldProfile cities={cities} />}
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Please wait…' : resetToken ? 'Save new password' : forgot ? 'Send reset link' : signup ? 'Create account' : 'Sign in'}</button>
      {!signup && !forgot && !resetToken && <button className="text-button" type="button" onClick={() => { setForgot(true); setError(''); setNotice('') }}>Forgot password?</button>}
      <button className="text-button" type="button" onClick={() => {
        if (resetToken) resetDone()
        if (forgot || resetToken) { setForgot(false); setSignup(false) } else setSignup(!signup)
        setError(''); setNotice('')
      }}>
        {forgot || resetToken ? 'Back to sign in' : signup ? 'Already have an account? Sign in' : 'New to Twiggy? Create an account'}
      </button>
    </form></main>
  </div>
}
function DishRow({ dish, add, busy, option }: { dish: Dish; add: (dish: Dish) => void; busy?: boolean; option?: number }) {
  return <article className="dish">
    <div className="dish-name">
      {option !== undefined && <small className="dish-option">Option {option}</small>}
      <strong>{dish.name}</strong>
      <div className="dish-facts">
        <span><i className={`diet-dot ${dish.diet}`} aria-hidden="true" />{dish.jain ? 'Jain' : dietNames[dish.diet]}</span>
        <span>Spice {dish.spice}/5</span><span>{dish.etaMinutes} min</span>
      </div>
      <small className="dish-allergens">{dish.allergens?.length ? `Contains ${dish.allergens.join(', ').replaceAll('_', ' ')}` : dish.allergens ? 'No allergens listed' : 'Allergen data unavailable'}</small>
    </div>
    <div className="dish-price"><b>{rupees(dish.pricePaise)}</b><button aria-label={`Add ${dish.name}`} disabled={busy} onClick={() => add(dish)}><span aria-hidden="true">+</span> Add</button></div>
  </article>
}
function RecommendationCards({ rows, add, busy, numbered, menu }: {
  rows: Match[]; add: (dish: Dish) => void; busy: boolean; numbered?: boolean; menu?: (id: string) => void
}) {
  let nextOption = 1
  return <div className="restaurant-grid">{rows.map(row => <article className="restaurant food-card" key={row.id}>
    <header className="food-card-header">
      <div className="restaurant-title"><div><p>{row.cuisine}</p><h3>{row.name}</h3></div>
        <span aria-label={`Rated ${row.rating.toFixed(1)} out of 5`}>★ {row.rating.toFixed(1)}</span>
      </div>
      <p className="food-availability"><b data-open={row.open}>{row.open ? 'Open' : 'Closed'}</b>
        <span>{row.open ? `From ${row.etaMinutes} min` : `${row.hours} IST`}</span>
      </p>
    </header>
    <div className="food-card-menu">{row.dishes.slice(0, 2).map(dish =>
      <DishRow key={dish.id} dish={dish} add={add} busy={busy || !row.open} option={numbered ? nextOption++ : undefined} />)}</div>
    {menu && <button className="text-button food-menu-link" onClick={() => menu(row.id)}>View menu →</button>}
  </article>)}</div>
}
function OrderActivity({ trace }: { trace: Trace[] }) {
  if (!trace.length) return null
  return <details className="turn-activity">
    <summary>Genie’s activity <span>{trace.filter(item => item.state !== 'running').length}/{trace.length} finished</span></summary>
    <ol>{trace.map(item => <li key={item.callId}>
      <span>{toolLabels[item.name] ?? 'Run an ordering tool'}</span>
      <small data-state={item.state}>{item.state === 'completed' ? 'Completed' : item.state === 'running' ? 'In progress' : 'Couldn’t complete'}</small>
    </li>)}</ol>
  </details>
}
function CartPanel({ cart, profile, unavailable, edit, onReview, busy, inDrawer }: {
  cart: Cart | null; profile: Profile; unavailable: boolean; edit: (edit: Edit) => void; onReview: () => void; busy: boolean; inDrawer?: boolean
}) {
  const current = cart && cart.profileVersion >= profile.profile_version ? cart : null
  const safety = current?.safety
  const budget = safety ? safety.maxBudgetPaise : profile.budget_paise
  return <aside className="cart-panel" aria-label={inDrawer ? undefined : 'Your cart'}>
    {!inDrawer && <div className="panel-title"><span className="icon-box"><WorkspaceIcon kind="cart" /></span>
      <div><h2>Your cart</h2>{cart?.restaurant && <small>{cart.restaurant.name}</small>}</div>
    </div>}
    {inDrawer && cart?.restaurant && <p className="cart-restaurant">{cart.restaurant.name}</p>}
    {!cart ? <p role="status">{unavailable ? 'Cart details are unavailable. Waiting for live updates…' : 'Loading your cart…'}</p> : cart.items.length ? <>
      <div className="cart-lines">{cart.items.map(item => <article key={item.id} className="cart-line">
        <div className="cart-item"><b>{item.name}</b><small>{rupees(item.pricePaise)} each</small></div>
        <b className="cart-line-total">{rupees(item.lineTotalPaise)}</b>
        <div className="quantity">
          <button aria-label={`Decrease ${item.name}`} disabled={busy || Boolean(cart.groupId)} onClick={() => edit(item.quantity === 1
            ? { operation: 'remove', dishId: item.id } : { operation: 'set', dishId: item.id, quantity: item.quantity - 1 })}>−</button>
          <span>{item.quantity}</span>
          <button aria-label={`Increase ${item.name}`} disabled={busy || Boolean(cart.groupId) || item.quantity === 20} onClick={() => edit({ operation: 'set', dishId: item.id, quantity: item.quantity + 1 })}>＋</button>
        </div>
        {!cart.groupId && <button className="text-button" aria-label={`Remove ${item.name}`} disabled={busy}
          onClick={() => edit({ operation: 'remove', dishId: item.id })}>Remove</button>}
      </article>)}</div>
      <button className="text-button" disabled={busy} onClick={() => edit({ operation: 'clear' })}>Clear cart</button>
      <Breakdown cart={cart} />
      <button className="primary review" disabled={busy || !current || Boolean(safety?.issues.length)} onClick={onReview}>Review order <span>→</span></button>
    </> : <div className="cart-empty"><span aria-hidden="true">♢</span><b>Your cart is empty</b><p>Add a dish from Explore or ask Genie for a recommendation.</p></div>}
    <section className="safety" aria-label="Safety Shield"><h3><WorkspaceIcon kind="shield" /> Safety Shield</h3>
        <dl><div><dt>Diet</dt><dd>{dietNames[safety?.diet ?? profile.diet]}</dd></div>
          <div><dt>Allergens excluded</dt><dd>{(safety?.allergens ?? profile.allergens).join(', ') || 'None selected'}</dd></div>
          <div><dt>Budget limit</dt><dd>{budget == null ? 'None set' : rupees(budget)}</dd></div>
          <div><dt>Estimated delivery</dt><dd>{current?.etaMinutes == null ? '—' : `${current.etaMinutes} min`}</dd></div>
          {safety && (safety.minSpice !== undefined || safety.maxSpice !== undefined) &&
            <div><dt>Spice range</dt><dd>{safety.minSpice ?? 0}–{safety.maxSpice ?? 5}/5</dd></div>}
        </dl>
        {current && current.etaMinutes !== null && <small>{current.etaLocation === 'city-centre' ? 'Approximate from city centre' : 'Based on provided coordinates'}</small>}
        {safety?.issues.map(issue => <p className="error" key={issue.code}>{issue.message}</p>)}
        {safety && <p>{safety.allergyNotice}</p>}
    </section>
    <div className="cart-foot"><i /> Simulated delivery · No payment collected</div>
  </aside>
}
function Breakdown({ cart }: { cart: Cart }) {
  return <dl className="breakdown">
    <div><dt>Items</dt><dd>{rupees(cart.subtotalPaise)}</dd></div>
    <div><dt>Delivery</dt><dd>{rupees(cart.deliveryPaise)}</dd></div>
    <div><dt>Tax</dt><dd>{rupees(cart.taxPaise)}</dd></div>
    <div className="total"><dt>Total</dt><dd>{rupees(cart.totalPaise)}</dd></div>
  </dl>
}
function Modal({ title, close, children, variant, closeLabel = 'Close preview' }: {
  title: string; close: () => void; children: ReactNode; variant?: string; closeLabel?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useLayoutEffect(() => {
    const element = dialog.current
    const trigger = document.activeElement
    element?.showModal()
    return () => {
      element?.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={dialog} className={variant} aria-labelledby={heading} onCancel={event => {
    event.preventDefault(); close()
  }}><div className="dialog-header"><h2 id={heading}>{title}</h2><button className="icon" aria-label={closeLabel} onClick={close}>×</button></div>{children}</dialog>
}
function Explorer({ city, add, busy, createGroup }: { city: string; add: (dish: Dish) => void; busy: boolean; createGroup: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [facets, setFacets] = useState('')
  const [draftFacets, setDraftFacets] = useState('')
  const [focused, setFocused] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const [choices, setChoices] = useState<{ name: string; kind: string }[]>([])
  const [suggesting, setSuggesting] = useState(false)
  const cache = useRef(new Map<string, { at: number; choices: { name: string; kind: string }[] }>())
  const [context, setContext] = useState<{ meal: Page<Match> & { mealPeriod: string }; weather: { temperature: number; kind: string } | null; weatherMatches: Match[] }>()
  const [contextBusy, setContextBusy] = useState(false)
  const [openOnly, setOpenOnly] = useState(true)
  const [page, setPage] = useState(1)
  const [results, setResults] = useState<Page<Match> | null>(null)
  const [detail, setDetail] = useState<{ restaurant: Restaurant; matches: Dish[]; total: number; page: number; limit: number } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    setHighlight(-1)
    setChoices([])
    setSuggesting(false)
    if (!focused || query.trim().length < 2) return
    const controller = new AbortController()
    const params = new URLSearchParams(draftFacets)
    params.set('query', query.trim()); params.set('city', city); params.set('limit', '12'); params.set('openOnly', String(openOnly))
    const key = params.toString()
    const known = cache.current.get(key)
    if (known && Date.now() - known.at < 30_000) { setChoices(known.choices); return }
    setSuggesting(true)
    const timer = setTimeout(() => {
      void api<Page<Match>>('/api/restaurants?' + key, 'GET', undefined, controller.signal).then(response => {
        if (controller.signal.aborted) return
        const seen = new Set<string>()
        const needle = query.trim().toLowerCase()
        const supplied = response.matches.flatMap(venue => [
          { name: venue.name, kind: 'Restaurant' }, { name: venue.cuisine, kind: 'Cuisine' },
          ...venue.dishes.map(dish => ({ name: dish.name, kind: 'Dish' })),
        ]).filter(item => {
          const name = item.name.toLowerCase()
          if (!name.includes(needle) || seen.has(name)) return false
          seen.add(name); return true
        }).sort((a, b) => Number(b.name.toLowerCase().startsWith(needle)) - Number(a.name.toLowerCase().startsWith(needle))
          || a.name.localeCompare(b.name)).slice(0, 8)
        if (cache.current.size >= 50) cache.current.clear()
        cache.current.set(key, { at: Date.now(), choices: supplied })
        setChoices(supplied)
      }).catch(() => undefined).finally(() => { if (!controller.signal.aborted) setSuggesting(false) })
    }, 220)
    return () => { clearTimeout(timer); controller.abort() }
  }, [city, draftFacets, focused, openOnly, query])
  useEffect(() => {
    let active = true
    const params = new URLSearchParams({ query: filter, city, page: String(page), openOnly: String(openOnly) })
    for (const [key, value] of new URLSearchParams(facets)) params.set(key, value)
    setResults(null)
    setError('')
    void api<Page<Match>>(`/api/restaurants?${params}`).then(value => { if (active) setResults(value) })
      .catch(error => { if (active) setError(errorText(error)) })
    return () => { active = false }
  }, [city, filter, facets, page, openOnly])
  async function showMenu(id: string, number = 1) {
    try { setDetail(await api(`/api/restaurants/${id}/menu?limit=12&page=${number}&${facets}`)) }
    catch (error) { setError(errorText(error)) }
  }
  function select(text: string) {
    setQuery(text); setFilter(text); setFacets(draftFacets); setPage(1); setDetail(null); setFocused(false)
  }
  const buildFacets = (form: HTMLFormElement) => {
    const params = new URLSearchParams()
    for (const [key, value] of new FormData(form)) if (typeof value === 'string' && value.trim()) params.set(key, value.trim())
    return params.toString()
  }
  return <section className="content-page">
    <h1>Explore {city}</h1>
    <form className="explore-search" onChange={event => setDraftFacets(buildFacets(event.currentTarget))} onSubmit={event => {
      event.preventDefault()
      select(query)
    }}>
      <div className="search-form">
        <div className="search-combo"><input role="combobox" aria-autocomplete="list" aria-controls="explore-options"
          aria-expanded={focused && choices.length > 0} aria-activedescendant={highlight >= 0 ? 'explore-option-' + highlight : undefined}
          aria-label="Search dishes or restaurants" placeholder="Search dishes, cuisines or restaurants" autoComplete="off" value={query}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onChange={event => { setQuery(event.target.value); setFocused(true) }}
          onKeyDown={event => {
            if (event.key === 'Escape') { setFocused(false); setHighlight(-1) }
            if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && choices.length) {
              event.preventDefault(); setHighlight(index => event.key === 'ArrowDown' ? (index + 1) % choices.length : index <= 0 ? choices.length - 1 : index - 1)
            }
            if (event.key === 'Enter' && focused && choices[highlight]) { event.preventDefault(); select(choices[highlight].name) }
          }} />
          {focused && choices.length > 0 && <ul role="listbox" id="explore-options" aria-label="Catalogue suggestions">{choices.map((item, index) =>
            <li key={item.name} id={'explore-option-' + index} role="option" aria-selected={highlight === index}
              onPointerDown={event => event.preventDefault()} onClick={() => select(item.name)}><span>{item.name}</span><small>{item.kind}</small></li>)}</ul>}
          {suggesting && <small role="status" className="search-loading">Looking up suggestions…</small>}
          {focused && !suggesting && query.trim().length >= 2 && !choices.length &&
            <small className="search-loading">No suggestions. You can still run the search.</small>}
        </div>
        <button className="primary">Search</button>
      </div>
      <details className="coordinates explore-filters"><summary>Search filters</summary><div className="input-pair">
        <label>Cuisine<input name="cuisine" list="explore-cuisines" maxLength={60} /></label>
        <datalist id="explore-cuisines">{[...new Set(results?.matches.map(venue => venue.cuisine))].sort().map(name => <option key={name} value={name} />)}</datalist>
        <label>Maximum price (₹)<input type="number" name="maxPrice" min="1" max="200000" /></label>
        <label>Minimum rating<input type="number" name="minRating" min="0" max="5" step=".1" /></label>
        <label>Maximum delivery time (min)<input type="number" name="maxEta" min="1" max="180" /></label>
        <label>Maximum spice (0–5)<input type="number" name="maxSpice" min="0" max="5" /></label>
        <label>Diet<select name="diet" aria-label="Search diet"><option value="">My profile</option><option value="veg">Vegetarian</option><option value="jain">Jain</option><option value="eggetarian">Eggetarian</option><option value="nonveg">All profile-compatible</option></select></label>
      </div><button className="secondary">Apply filters</button></details>
    </form>
    <div className="explore-options">
    <label className="check"><input type="checkbox" checked={openOnly} onChange={event => { setPage(1); setOpenOnly(event.target.checked) }} /> Open now</label>
    <button className="secondary context-button" disabled={contextBusy} onClick={async () => {
      setContextBusy(true)
      try { setContext(await api('/api/recommendations?weather=true')) }
      catch (problem) { setError(errorText(problem)) }
      finally { setContextBusy(false) }
    }}>{contextBusy ? 'Finding suggestions…' : 'Ideas for this time and weather'}</button>
    </div>
    {context && <div className="group-card contextual">
      {context.weather ? <p>{Math.round(context.weather.temperature)}°C near {city} city centre · <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a></p> : <p>Weather data is unavailable. These suggestions use local mealtime.</p>}
      {context.weatherMatches.length > 0 && <><h2>{context.weather?.kind === 'warm' ? 'Lighter options for warm weather'
        : context.weather?.kind === 'mild' ? 'Light options for mild weather' : 'Something warming'}</h2>
        <RecommendationCards rows={context.weatherMatches} add={add} busy={busy} /></>}
      <h2>Open for {context.meal.mealPeriod}</h2>
      <RecommendationCards rows={context.meal.matches} add={add} busy={busy} />
      {!context.meal.total && <p>No open mealtime dishes match your current preferences.</p>}
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    {!results && !error && <p role="status">Loading restaurants…</p>}
    {results && !results.matches.length && <p className="empty">No matching dishes. Try a different search or include closed restaurants.</p>}
    {results && <RecommendationCards rows={results.matches} add={add} busy={busy} menu={id => void showMenu(id)} />}
    {results && results.total > results.limit && <div className="pagination">
      <button disabled={page < 2} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page}</span>
      <button disabled={page * results.limit >= results.total} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
    {detail && <Modal title={detail.restaurant.name} close={() => setDetail(null)} closeLabel="Close menu">
      <p>{detail.restaurant.cuisine} · {detail.restaurant.hours} IST · {detail.restaurant.open ? 'Open' : 'Closed'}</p>
      {detail.restaurant.open && <button className="secondary" disabled={busy} onClick={() => createGroup(detail.restaurant.id)}>Start group order</button>}
      {!detail.matches.length && <p>No dishes match your current profile.</p>}
      {detail.matches.map(dish => <DishRow key={dish.id} dish={dish} add={add} busy={busy || !detail.restaurant.open} />)}
      <div className="pagination">
        <button disabled={detail.page < 2} onClick={() => void showMenu(detail.restaurant.id, detail.page - 1)}>Previous</button>
        <button disabled={detail.page * detail.limit >= detail.total} onClick={() => void showMenu(detail.restaurant.id, detail.page + 1)}>Next</button>
      </div>
    </Modal>}
  </section>
}
function ProfilePage({ profile, cities, save }: { profile: Profile; cities: string[]; save: (profile: Profile) => void }) {
  const [notice, setNotice] = useState('')
  return <section className="content-page"><p className="eyebrow">YOUR ACCOUNT</p><h1>Delivery preferences</h1>
    <form className="profile-form" onSubmit={async event => {
      event.preventDefault()
      try { save(await api('/api/profile', 'PUT', profileData(new FormData(event.currentTarget)))); setNotice('Preferences saved.') }
      catch (error) { setNotice(errorText(error)) }
    }}><FieldProfile profile={profile} cities={cities} /><button className="primary">Save preferences</button></form>
    <h2>Preference memory</h2><p className="muted">Genie can suggest meals based on completed orders.</p>
    <button className="secondary" onClick={async () => {
      try { await api('/api/preferences', 'DELETE'); setNotice('Preference history cleared.') }
      catch (error) { setNotice(errorText(error)) }
    }}>Clear preference history</button>
    {notice && <p role="status">{notice}</p>}
  </section>
}
function Guide({ trace }: { trace: Trace[] }) {
  return <section className="content-page guide"><p className="eyebrow">DEVELOPER TOOLS</p><h1>Connect an MCP client</h1>
    <p>Use Streamable HTTP and authenticate each request with a Twiggy bearer token.</p>
    <h2>MCP activity</h2>
    <p>Tool names, outcomes and timings from the latest Genie turn in this tab.</p>
    {trace.length ? <ol className="diagnostics">{trace.map(item => <li key={item.callId}>
      <code>{item.name}</code> <span>{item.state}{item.ms === undefined ? '' : ' · ' + item.ms + ' ms'}</span>
    </li>)}</ol> : <p>No activity yet. Send Genie a request to capture a trace.</p>}
    <h2>1. Get an evaluator token</h2><pre>{`curl -X POST ${location.origin}/api/eval/token \\\n  -H 'Content-Type: application/json' \\\n  -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":500}'`}</pre>
    <h2>2. Connect with MCP Inspector</h2><p>Choose Streamable HTTP, paste the endpoint below and enter the token as a Bearer authorization header.</p>
    <pre>{location.origin}/mcp</pre><button className="secondary" onClick={async event => {
      const button = event.currentTarget
      try { await navigator.clipboard.writeText(`${location.origin}/mcp`); button.textContent = 'Endpoint copied' }
      catch { button.textContent = 'Select and copy the endpoint above' }
    }}>Copy endpoint</button>
    <h2>3. Try the tools</h2><p>Call <code>search_restaurants</code>, <code>get_menu</code> and <code>view_cart</code>. Show the preview and obtain explicit user approval before placing a simulated order.</p>
  </section>
}
function Orders({ orders, cancel, selected, select, offset, loaded }: {
  orders: Order[]; cancel: (id: string) => void; selected?: string; select: (id?: string) => void; offset: number; loaded: boolean
}) {
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    if (!selected) return
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [selected])
  const remaining = (iso: string) => {
    const seconds = Math.max(0, Math.ceil((Date.parse(iso) - clock - offset) / 1000))
    return seconds < 60 ? (seconds ? 'under a minute' : 'due now') : Math.ceil(seconds / 60) + ' min left'
  }
  return <section className="content-page orders-page"><h1>Orders</h1>
    {!orders.length && (loaded ? <p className="empty">Your simulated orders will appear here after checkout.</p>
      : <p role="status">Loading orders…</p>)}
    <div className="order-list">{orders.map(order => {
      const expanded = selected === order.id
      const active = !['DELIVERED', 'CANCELLED'].includes(order.status)
      const stages = order.status === 'CANCELLED' ? order.timeline.map(entry => entry.status) : orderStages
      return <article className="restaurant order-card" key={order.id}>
        <header className="restaurant-title"><div><p><time dateTime={order.createdAt}>{orderDate.format(Date.parse(order.createdAt))} IST</time></p>
          <h3>{order.cart.restaurant?.name}</h3></div><span>{order.status.replaceAll('_', ' ')}</span>
        </header>
        <p className="order-summary"><span>{order.cart.items.map(item => `${item.quantity} × ${item.name}`).join(', ')}</span>
          <b>{rupees(order.cart.totalPaise)}</b></p>
        {expanded && <div className="order-tracking" id={`tracking-${order.id}`}>
          {order.arrivalAt && <div className="tracking-estimate"><div>
            <small>{active ? 'Simulated arrival' : 'Estimated arrival at checkout'}</small>
            <b>{orderClock.format(Date.parse(order.arrivalAt))} IST</b></div>
            {active && <span>{remaining(order.arrivalAt)}</span>}
          </div>}
          {order.tracking?.speed && order.tracking.speed > 1 ? <p>Accelerated demo · {order.tracking.speed}×</p> : null}
          {active && order.tracking && order.status !== 'OUT_FOR_DELIVERY' &&
            <p>{order.milestones.some(step => step.kind === 'PREPARATION_COMPLETE')
              ? 'Until dispatch · ' + remaining(order.tracking.dispatchAt)
              : 'Until food is ready · ' + remaining(order.tracking.readyAt)}</p>}
          <ol className="timeline" aria-label="Delivery timeline">{stages.map(stage => {
            const reached = order.timeline.find(entry => entry.status === stage)
            const current = stage === order.status
            return <li key={stage} data-state={current ? 'current' : reached ? 'completed' : 'upcoming'}
              aria-current={current ? 'step' : undefined}>
              <b>{stage.replaceAll('_', ' ')}</b>
              {reached ? <time dateTime={reached.at}>{orderClock.format(Date.parse(reached.at))} IST</time> : <small>Upcoming</small>}
            </li>
          })}</ol>
        </div>}
        <div className="order-actions">
          <button className="text-button" aria-expanded={expanded} aria-controls={expanded ? `tracking-${order.id}` : undefined}
            onClick={() => select(expanded ? undefined : order.id)}>{expanded ? 'Hide tracking' : 'Track order →'}</button>
          {['PLACED', 'ACCEPTED', 'PREPARING'].includes(order.status) && <button className="secondary" onClick={() => cancel(order.id)}>Cancel order</button>}
        </div>
      </article>
    })}</div>
  </section>
}
function App() {
  const [profile, setProfile] = useState<Profile | null | undefined>()
  const [cities, setCities] = useState<string[]>([])
  const [route, setRoute] = useState(readRoute)
  const [section, parameter] = route.split('/')
  const tab = section === 'join' ? 'Groups' : tabs.find(item => item.route === section)?.label ?? 'Genie'
  const navigate = (next: string) => { if (readRoute() !== next) location.hash = next; setRoute(next) }
  const setTab = (label: Tab) => navigate(tabs.find(item => item.label === label)!.route)
  const [cart, setCart] = useState<Cart | null>(null)
  const [cartUnavailable, setCartUnavailable] = useState(false)
  const [orders, setOrders] = useState<Order[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [deleteTarget, setDeleteTarget] = useState<Conversation>()
  const [deleting, setDeleting] = useState(false)
  const removedChats = useRef(new Set<string>())
  const [conversationId, setConversationId] = useState<string>()
  const [messages, setMessages] = useState<Message[]>([])
  const [trace, setTrace] = useState<Trace[]>([])
  const [suggestions, setSuggestions] = useState<Match[]>([])
  const [prompt, setPrompt] = useState('')
  const voiceBase = useRef('')
  const voice = useVoice(text => setPrompt([voiceBase.current.trimEnd(), text].filter(Boolean).join(' ').slice(0, 2000)))
  const [thinking, setThinking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [panel, setPanel] = useState<'cart' | 'notifications'>()
  const panelTrigger = useRef<HTMLButtonElement | null>(null)
  const [notificationReads, setNotificationReads] = useState<string[]>([])
  const [notificationsLoaded, setNotificationsLoaded] = useState(false)
  const [markingNotice, setMarkingNotice] = useState<string>()
  const [preview, setPreview] = useState<Preview | null>(null)
  const [previewSource, setPreviewSource] = useState<'manual' | 'genie'>('manual')
  const [highStep, setHighStep] = useState(false)
  const [highChallenge, setHighChallenge] = useState<string>()
  const [liveConnected, setLiveConnected] = useState(true)
  const [serverOffset, setServerOffset] = useState(0)
  const [ready, setReady] = useState<boolean>()
  const [menuOpen, setMenuOpen] = useState(false)
  const chatScroll = useRef<HTMLDivElement>(null)
  const followChat = useRef(true)
  const [awayFromLatest, setAwayFromLatest] = useState(false)
  const menuToggle = useRef<HTMLButtonElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  const chatRequest = useRef<AbortController | null>(null)
  const profileId = profile?.id
  const profileVersion = profile?.profile_version
  const account = useRef(profileId)
  account.current = profileId
  const stopVoice = voice.stop
  const { notices, observe, dismiss } = useOrderNotices(profileId)
  const notifications = orderNotices(orders)
  const unread = notifications.filter(notice => !notificationReads.includes(notice.key)).length
  const itemCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0

  function openPanel(kind: 'cart' | 'notifications', trigger: HTMLButtonElement) {
    panelTrigger.current = trigger
    setMenuOpen(false); setError(''); setPanel(kind)
  }
  function closePanel() {
    panelTrigger.current?.focus()
    setPanel(undefined)
  }
  function closeMenu() {
    setMenuOpen(false)
    menuToggle.current?.focus()
  }
  function jumpToLatest() {
    followChat.current = true
    setAwayFromLatest(false)
    if (chatScroll.current) chatScroll.current.scrollTop = chatScroll.current.scrollHeight
  }

  function acceptCart(next: Cart) {
    setCart(current => current && (current.version > next.version ||
      current.version === next.version && current.profileVersion > next.profileVersion) ? current : next)
  }

  useEffect(() => {
    const changed = () => { setRoute(readRoute()); setMenuOpen(false); setError('') }
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])

  useEffect(() => { if (tab !== 'Genie' || !profileId) stopVoice() }, [tab, profileId, stopVoice])

  useEffect(() => {
    void api<Profile>('/api/profile').then(setProfile).catch(() => setProfile(null))
    void api<string[]>('/api/cities').then(setCities).catch(() => undefined)
    void api<{ genie: boolean }>('/health').then(value => setReady(value.genie)).catch(() => setReady(false))
  }, [])
  useEffect(() => {
    if (!profileId) return
    const controller = new AbortController()
    void api<Cart>('/api/cart', 'GET', undefined, controller.signal).then(value => {
      if (!controller.signal.aborted && account.current === profileId) acceptCart(value)
    }).catch(() => { if (!controller.signal.aborted && account.current === profileId) setCartUnavailable(true) })
    return () => controller.abort()
  }, [profileId, profileVersion])
  useEffect(() => {
    if (!profileId) return
    void api<Conversation[]>('/api/conversations').then(value => {
      if (account.current === profileId) setConversations(value.filter(item => !removedChats.current.has(item.id)))
    }).catch(() => undefined)
    const source = new EventSource('/api/live')
    source.onopen = () => setLiveConnected(true)
    source.onerror = () => setLiveConnected(false)
    source.addEventListener('update', event => {
      if (account.current !== profileId) return
      const data = JSON.parse(event.data) as { orders: Order[]; cart: Cart; notificationReads: string[]; serverTime?: string }
      if (data.serverTime) setServerOffset(Date.parse(data.serverTime) - Date.now())
      observe(data.orders, true)
      setOrders(data.orders)
      acceptCart(data.cart)
      setNotificationReads(current => [...new Set([...current, ...data.notificationReads])])
      setNotificationsLoaded(true)
    })
    source.addEventListener('problem', event => {
      setLiveConnected(false)
      if (JSON.parse(event.data).code === 'UNAUTHENTICATED') source.close()
    })
    return () => source.close()
  }, [profileId, observe])
  useEffect(() => {
    if (!menuOpen) return
    sidebar.current?.querySelector<HTMLButtonElement>('nav button[aria-current="page"]')?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closeMenu() }
    const narrow = matchMedia('(max-width: 780px)')
    const onResize = () => { if (!narrow.matches) setMenuOpen(false) }
    window.addEventListener('keydown', onKey)
    narrow.addEventListener('change', onResize)
    return () => { window.removeEventListener('keydown', onKey); narrow.removeEventListener('change', onResize) }
  }, [menuOpen])
  useLayoutEffect(() => {
    if (followChat.current && (messages.length || thinking) && chatScroll.current) {
      chatScroll.current.scrollTop = chatScroll.current.scrollHeight
    }
  }, [messages, thinking, trace, suggestions, tab])

  function reset() {
    if (thinking) return
    followChat.current = true; setAwayFromLatest(false)
    if (chatScroll.current) chatScroll.current.scrollTop = 0
    setConversationId(undefined); setMessages([]); setTrace([]); setSuggestions([]); setPreview(null); setError(''); setTab('Genie')
  }
  async function openConversation(id: string) {
    if (thinking) return
    try {
      const data = await api<Conversation>(`/api/conversations/${id}`)
      if (account.current !== profileId || removedChats.current.has(id)) return
      jumpToLatest()
      setConversationId(id); setMessages(data.messages ?? []); setTrace([]); setSuggestions([]); setPreview(null); setTab('Genie')
      if (data.pending && 'confirmationId' in data.pending && Date.parse(data.pending.expiresAt) > Date.now()) {
        setPreviewSource('genie'); setPreview(data.pending); setHighStep(data.state === 'high_value_confirmation')
      }
    } catch (error) { setError(errorText(error)) }
  }
  async function send(text: string) {
    if (!text.trim() || thinking || voice.status !== 'idle') return
    jumpToLatest()
    const controller = new AbortController()
    chatRequest.current = controller
    setPrompt(''); setThinking(true); setError(''); setTrace([]); setSuggestions([]); setPreview(null)
    setMessages(current => [...current, { role: 'user', content: text }, { role: 'assistant', content: '' }])
    let pendingPreview: (Preview & { secondApproval?: boolean }) | null = null
    let openedId = conversationId
    try {
      await stream('/api/chat', { text, conversationId }, (name, value) => {
        if (controller.signal.aborted) return
        if (name === 'text') setMessages(current => [...current.slice(0, -1), { role: 'assistant', content: current.at(-1)!.content + String(value) }])
        if (name === 'conversation') { openedId = (value as { id: string }).id; setConversationId(openedId) }
        if (name === 'cart') acceptCart(value as Cart)
        if (name === 'preview') pendingPreview = value as Preview & { secondApproval?: boolean }
        if (name === 'order') {
          observe([value as Order])
          setOrders(current => [value as Order, ...current.filter(item => item.id !== (value as Order).id)])
        }
        if (name === 'catalogue') {
          const result = value as { name: string; data: Page<Match> }
          if (result.name === 'search_restaurants' && result.data.matches.length) setSuggestions(result.data.matches.slice(0, 3))
        }
        if (name === 'tool') {
          const { callId, name, state, ms } = value as Trace
          const tool = { callId, name, state, ms }
          setTrace(current => current.some(item => item.callId === tool.callId)
            ? current.map(item => item.callId === tool.callId ? { ...item, ...tool } : item) : [...current, tool])
        }
        if (name === 'problem') setError((value as { message: string }).message)
      }, controller.signal)
      if (controller.signal.aborted) return
      const received = pendingPreview as (Preview & { secondApproval?: boolean }) | null
      if (received) { setPreviewSource('genie'); setPreview(received); setHighStep(Boolean(received.secondApproval)) }
      const history = await api<Conversation[]>('/api/conversations')
      if (!controller.signal.aborted) setConversations(history.filter(item => !removedChats.current.has(item.id)))
    } catch (error) {
      if (controller.signal.aborted) return
      if (openedId) {
        const saved = await api<Conversation>(`/api/conversations/${openedId}`).catch(() => null)
        if (saved?.messages && !controller.signal.aborted) setMessages(saved.messages)
      }
      if (!controller.signal.aborted) setError(errorText(error))
    }
    finally {
      if (chatRequest.current === controller) { chatRequest.current = null; setThinking(false) }
    }
  }
  async function deleteChat() {
    if (!deleteTarget || thinking || deleting) return
    const id = deleteTarget.id
    setDeleting(true); setError('')
    try {
      await api('/api/conversations/' + id, 'DELETE')
      if (account.current !== profileId) return
      removedChats.current.add(id)
      setConversations(current => current.filter(item => item.id !== id))
      if (conversationId === id) { reset(); setPrompt('') }
      setDeleteTarget(undefined)
    } catch (problem) { setError(errorText(problem)) }
    finally { setDeleting(false) }
  }
  async function edit(change: Edit) {
    setBusy(true); setError('')
    try {
      const updated = await api<Cart>('/api/cart', 'PATCH', { edit: change, version: cart?.version })
      if (account.current === profileId) { acceptCart(updated); setPreview(null) }
    }
    catch (error) { setError(errorText(error)) }
    finally { setBusy(false) }
  }
  const add = (dish: Dish) => void edit({ operation: 'add', dishId: dish.id, quantity: 1 })
  async function review() {
    setBusy(true); setError('')
    try {
      const current = await api<Preview>('/api/orders/preview', 'POST', {})
      if (account.current !== profileId) return
      setPreview(current); setPreviewSource('manual'); setHighStep(false); setHighChallenge(undefined); setPanel(undefined)
    } catch (error) { setError(errorText(error)) }
    finally { setBusy(false) }
  }
  async function approve() {
    if (!preview) return
    setBusy(true); setError('')
    try {
      const { confirmationId } = preview
      if (previewSource === 'genie') {
        const result = await api<{ requiresHighValue?: boolean; order?: Order }>(
          `/api/conversations/${conversationId}/approve`, 'POST', { confirmationId, highValue: highStep },
        )
        if (account.current !== profileId) return
        if (result.requiresHighValue) { setHighStep(true); return }
      } else {
        const result = await api<{ requiresHighValue?: boolean; highValueChallenge?: string }>('/api/orders', 'POST', {
          confirmationId, ...(preview.highValue && !highStep ? { beginHighValue: true } : {}),
          ...(highStep ? { highValueAcknowledgement: 'I APPROVE THE HIGH-VALUE TOTAL', highValueChallenge: highChallenge } : {}),
        })
        if (account.current !== profileId) return
        if (result.requiresHighValue) { setHighChallenge(result.highValueChallenge); setHighStep(true); return }
      }
      setPreview(null); setTab('Orders')
      const [newOrders, newCart] = await Promise.all([api<Order[]>('/api/orders'), api<Cart>('/api/cart')])
      if (account.current !== profileId) return
      if (newOrders[0]) observe([newOrders[0]])
      setOrders(newOrders); acceptCart(newCart)
    } catch (error) { setError(errorText(error)) }
    finally { setBusy(false) }
  }
  async function markRead(notice: OrderNotice) {
    setMarkingNotice(notice.key); setError('')
    try {
      await api(`/api/orders/${notice.orderId}/notifications/${notice.kind}/read`, 'PUT', {})
      if (account.current === profileId) {
        setNotificationReads(current => current.includes(notice.key) ? current : [...current, notice.key])
        dismiss(notice.key)
      }
    } catch (problem) { if (account.current === profileId) setError(errorText(problem)) }
    finally { if (account.current === profileId) setMarkingNotice(undefined) }
  }
  async function logout() {
    try {
      await api('/api/auth/logout', 'POST', {})
      account.current = undefined
      chatRequest.current?.abort()
      chatRequest.current = null
      setThinking(false); setConversationId(undefined); setMessages([]); setTrace([]); setSuggestions([]); setPrompt('')
      setPreview(null); setPanel(undefined); setMenuOpen(false); setError('')
      setNotificationReads([]); setNotificationsLoaded(false); setMarkingNotice(undefined); setCartUnavailable(false)
      setProfile(null); setCart(null); setOrders([]); setConversations([])
      setDeleteTarget(undefined); removedChats.current.clear()
      history.replaceState(null, '', location.pathname); setRoute('')
    } catch (error) { setError(errorText(error)) }
  }
  if (profile === undefined) return <main className="loading"><Brand /><p role="status">Opening Twiggy Genie…</p></main>
  if (!profile || section === 'reset') return <AuthPage cities={cities} onLogin={setProfile}
    resetToken={section === 'reset' ? parameter : undefined} resetDone={() => {
      setProfile(null); history.replaceState(null, '', location.pathname); setRoute('')
    }} />

  const profileName = profile.name?.trim() ?? ''
  return <div className="workspace">
    <aside id="workspace-sidebar" ref={sidebar} className={`sidebar ${menuOpen ? 'menu-open' : ''}`}>
      <Brand /><button className="new-chat" disabled={thinking} onClick={() => { reset(); if (menuOpen) closeMenu() }}><span>＋</span> New chat</button>
      <nav aria-label="Workspace">{tabs.map(item => <button key={item.label} className={tab === item.label ? 'selected' : ''} onClick={() => {
        setTab(item.label); if (menuOpen) closeMenu(); setError('')
      }} aria-current={tab === item.label ? 'page' : undefined}><span aria-hidden="true">{item.icon}</span>{item.label}</button>)}</nav>
      <div className="recent"><h2>Recent chats</h2>{conversations.length ? conversations.map(item => <div className="recent-chat" key={item.id}>
        <button disabled={thinking || deleting} onClick={() => { void openConversation(item.id); setMenuOpen(false) }}>{item.title}</button>
        <button className="delete-chat" disabled={thinking || deleting} aria-label={'Delete chat: ' + item.title} title="Delete chat"
          onClick={() => setDeleteTarget(item)}>×</button>
      </div>) : <p>Your conversations appear here.</p>}</div>
      <div className="account"><span>{profileName.slice(0, 1).toUpperCase()}</span><div><b>{profileName}</b><small>{profile.city}</small></div><button aria-label="Sign out" title="Sign out" onClick={() => void logout()}>↗</button></div>
    </aside>
    {menuOpen && <button className="nav-scrim" aria-label="Close navigation" tabIndex={-1} onClick={closeMenu} />}
    <main className="main">
      <header className="topbar">
        <button className="icon mobile-only nav-toggle" ref={menuToggle} aria-label="Toggle navigation" aria-controls="workspace-sidebar"
          aria-expanded={menuOpen} onClick={() => menuOpen ? closeMenu() : setMenuOpen(true)}>☰</button>
        <div className="workspace-label"><b>{tab === 'Genie' ? 'Genie workspace' : tab}</b><small>⌖ {profile.city}, India</small></div>
        <div className="workspace-actions">
          <button className="icon workspace-action" aria-label={notificationsLoaded ? `Notifications, ${unread} unread` : 'Notifications, loading'} aria-haspopup="dialog"
            onClick={event => openPanel('notifications', event.currentTarget)}>
            <WorkspaceIcon kind="notifications" />{unread > 0 && <span className="action-count" aria-hidden="true">{unread}</span>}
          </button>
          <button className="icon workspace-action" aria-label={`Cart, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`} aria-haspopup="dialog"
            onClick={event => openPanel('cart', event.currentTarget)}>
            <WorkspaceIcon kind="cart" />{itemCount > 0 && <span className="action-count" aria-hidden="true">{itemCount}</span>}
          </button>
        </div>
      </header>
      {error && !panel && <div className="banner error" role="alert">{error}<button aria-label="Dismiss error" onClick={() => setError('')}>×</button></div>}
      {!liveConnected && <div className="banner" role="status">Reconnecting live updates…</div>}
      {notices.length > 0 && <div className="order-notices" aria-label="Order updates" aria-live="polite">
        {notices.slice(0, 3).map(notice => <div className="order-notice" key={notice.key}>
          <button onClick={() => setTab('Orders')}><b>{notice.label}</b><small>{notice.info}</small></button>
          <button aria-label={'Dismiss ' + notice.label} onClick={() => dismiss(notice.key)}>×</button>
        </div>)}
      </div>}
      {tab === 'Genie' && <div className="chat">
        <div className="chat-scroll" ref={chatScroll} onScroll={event => {
          const { scrollHeight, clientHeight, scrollTop } = event.currentTarget
          followChat.current = scrollHeight - clientHeight - scrollTop < 60
          setAwayFromLatest(!followChat.current)
        }}>
          {!messages.length && <>
            <section className="hero"><div className="hero-content"><h1>What are you<br />craving{profileName ? `, ${profileName}` : ''}?</h1><p>Tell Genie what sounds good. It’ll find dishes in {profile.city} that fit your preferences.</p></div></section>
            <div className="starter-title"><span>✦</span><h2>Try asking Genie</h2></div>
            <div className="starters">{starters.map(item => <button key={item.label} onClick={() => void send(item.text)} disabled={thinking || ready === false}>
              <span>{item.icon}</span><b>{item.label}</b><small>↗</small></button>)}</div>
            {ready === false && <div className="offline"><p>Genie is offline. You can still build and check out a cart.</p><button className="secondary" onClick={() => setTab('Explore')}>Explore the catalogue →</button></div>}
          </>}
          {messages.map((item, index) => item.content && <article key={index} className={`message ${item.role}`}
            aria-busy={thinking && index === messages.length - 1}>
            <small>{item.role === 'user' ? 'You' : '✦ Genie'}</small>
            {item.role === 'assistant' ? <div className="message-markdown"><Markdown skipHtml disallowedElements={['img']}>{item.content}</Markdown></div> : <p>{item.content}</p>}
          </article>)}
          {thinking && <p className="working" role="status">{progress[trace.findLast(tool => tool.state === 'running')?.name ?? ''] ?? 'Genie is working…'}</p>}
          <OrderActivity trace={trace} />
          {suggestions.length > 0 && <RecommendationCards rows={suggestions} add={add} busy={thinking || busy} numbered />}
          {orders[0] && <button className="track-strip" onClick={() => navigate('orders/' + orders[0].id)}>Latest order <b>{orders[0].status.replaceAll('_', ' ')}</b> →</button>}
        </div>
        {awayFromLatest && messages.length > 0 && <button className="secondary jump-latest" onClick={jumpToLatest}>Jump to latest ↓</button>}
        {voice.notice && <small className="voice-status" role="status">{voice.notice}</small>}
        <form className="composer" onSubmit={event => { event.preventDefault(); void send(prompt) }}>
          {voice.canSpeak && messages.some(message => message.role === 'assistant' && message.content) &&
            <button className="composer-voice" type="button" disabled={thinking}
              onClick={() => voice.speak(messages.findLast(message => message.role === 'assistant')?.content ?? '')}
              aria-label={voice.speaking ? 'Stop reading reply' : 'Read latest reply aloud'}>{voice.speaking ? '■' : '♫'}</button>}
          <textarea aria-label="Ask Genie" placeholder="Ask Genie to find your next meal…" rows={1} maxLength={2000} value={prompt}
            readOnly={voice.status !== 'idle'} onChange={event => setPrompt(event.target.value)} onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault(); void send(prompt)
              }
            }} />
          <button className="primary composer-mic" type="button" onClick={() => {
            if (voice.status === 'idle') voiceBase.current = prompt
            voice.listen()
          }} disabled={thinking || voice.status === 'processing'}
            aria-label={voice.status === 'listening' ? 'Stop microphone' : 'Start microphone'} aria-pressed={voice.status === 'listening'}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v2m-3 0h6" />
            </svg>
          </button>
          <button className="primary" aria-label="Send message" disabled={thinking || voice.status !== 'idle' || !prompt.trim()}>↑</button>
        </form>
      </div>}
      {tab === 'Explore' && <Explorer city={profile.city} add={add} busy={busy || thinking} createGroup={async restaurantId => {
        setBusy(true)
        try {
          const group = await api<{ id: string }>('/api/groups', 'POST', { restaurantId })
          if (account.current !== profileId) return
          navigate('groups/' + group.id)
        } catch (problem) { setError(errorText(problem)) }
        finally { setBusy(false) }
      }} />}
      {tab === 'Groups' && <GroupPage key={route} id={section === 'groups' ? parameter : undefined} invite={section === 'join' ? parameter ?? '' : undefined}
        leave={() => { if (account.current === profileId) navigate('groups') }}
        open={id => { if (account.current === profileId) navigate('groups/' + id) }} review={staged => {
          if (account.current === profileId) { acceptCart(staged); void review() }
        }} />}
      {tab === 'Orders' && <Orders orders={orders} loaded={notificationsLoaded} selected={parameter} offset={serverOffset} select={id => navigate(id ? 'orders/' + id : 'orders')} cancel={async id => {
        try {
          const updated = await api<Order>(`/api/orders/${id}/cancel`, 'POST', {})
          if (account.current !== profileId) return
          observe([updated])
          setOrders(current => current.map(order => order.id === id ? updated : order))
        } catch (error) { setError(errorText(error)) }
      }} />}
      {tab === 'Profile' && <ProfilePage profile={profile} cities={cities} save={value => {
        if (account.current === profile.id) { setProfile(value); setPreview(null) }
      }} />}
      {tab === 'MCP guide' && <Guide trace={trace} />}
    </main>
    <div className="cart-wrap">
      <CartPanel cart={cart} profile={profile} unavailable={cartUnavailable} edit={edit} onReview={review} busy={busy || thinking} />
    </div>
    {panel === 'cart' && <WorkspacePanel kind="cart" title="Your cart" close={closePanel}>
      {error && <p className="error" role="alert">{error}</p>}
      <CartPanel cart={cart} profile={profile} unavailable={cartUnavailable} edit={edit} onReview={review} busy={busy || thinking} inDrawer />
    </WorkspacePanel>}
    {panel === 'notifications' && <WorkspacePanel kind="notifications" title="Notifications" close={closePanel}>
      <p role="status">{notificationsLoaded ? `${unread} unread ${unread === 1 ? 'notification' : 'notifications'}`
        : liveConnected ? 'Loading notifications…' : 'Reconnecting notifications…'}</p>
      {error && <p className="error" role="alert">{error}</p>}
      {notificationsLoaded && !notifications.length && <p>Order updates appear here when your food is ready or out for delivery.</p>}
      <ul className="notification-list">{notifications.map(notice => {
        const read = notificationReads.includes(notice.key)
        return <li key={notice.key} className={read ? undefined : 'unread'}>
          <button className="notification-order" onClick={() => { setPanel(undefined); navigate('orders/' + notice.orderId) }}>
            <b>{notice.label}</b><span>{notice.restaurant}</span>
          </button>
          <time dateTime={notice.at}>{new Intl.DateTimeFormat('en-IN', {
            dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
          }).format(Date.parse(notice.at))} IST</time>
          <div className="notification-status"><span>{read ? 'Read' : 'Unread'}</span>
            {!read && <button className="text-button" disabled={Boolean(markingNotice)}
              aria-label={`Mark as read: ${notice.label}`} onClick={() => void markRead(notice)}>Mark as read</button>}
          </div>
        </li>
      })}</ul>
    </WorkspacePanel>}
    {preview && <Modal title={highStep ? 'Approve high-value order' : 'Review your order'} close={() => setPreview(null)} variant="checkout-dialog">
      <div className="checkout-body">
        <div className="checkout-destination">
          <p><b>{preview.restaurant?.name}</b><span>{preview.etaMinutes} min estimated delivery</span></p>
          <p>Deliver to {preview.address}</p>
          <small>Preview expires at <time dateTime={preview.expiresAt}>{orderClock.format(Date.parse(preview.expiresAt))} IST</time></small>
        </div>
        <ul className="checkout-items" aria-label="Order items">{preview.items.map(item =>
          <li key={item.id}><span>{item.quantity} × {item.name}</span><b>{rupees(item.lineTotalPaise)}</b></li>)}</ul>
        <Breakdown cart={preview} />
        <p className="checkout-safety"><WorkspaceIcon kind="shield" /> {preview.safety.allergyNotice}</p>
        {highStep && <p className="checkout-destination">Approve the high-value total of <b>{rupees(preview.totalPaise)}</b> to place this order.</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <footer className="checkout-actions">
        <small>Simulated delivery · No payment collected</small>
        <button className="primary" disabled={busy} onClick={() => void approve()}>{busy ? 'Confirming…' : highStep ? 'Approve high-value total' : 'Confirm simulated order'}</button>
        {previewSource === 'genie' && <button className="text-button" disabled={busy} onClick={() => setPreview(null)}>Reply in chat</button>}
        {error && <button className="text-button" disabled={busy} onClick={() => {
          if (previewSource === 'genie') { setPreview(null); void send('preview my order') }
          else void review()
        }}>Refresh preview</button>}
      </footer>
    </Modal>}
    {deleteTarget && <Modal title="Delete this chat?" close={() => { if (!deleting) setDeleteTarget(undefined) }}>
      <p>This permanently deletes “{deleteTarget.title}”.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="secondary" disabled={deleting} onClick={() => setDeleteTarget(undefined)}>Keep chat</button>
      <button className="primary" disabled={deleting} onClick={() => void deleteChat()}>{deleting ? 'Deleting…' : 'Delete chat'}</button>
    </Modal>}
  </div>
}
createRoot(document.getElementById('root')!).render(<App />)
