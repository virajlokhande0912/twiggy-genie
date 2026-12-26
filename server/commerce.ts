import { randomUUID } from 'node:crypto'
import type { Database, Sql } from './db.js'
import { estimateLocation, getProfile } from './auth.js'
import { dishCard, restaurantById, restaurantCard } from './catalogue.js'
import { memberGroup, validateGroup } from './groups.js'
import { Problem, toPaise, type CartLine, type Constraints, type Dish, type Edit, type Profile } from './domain.js'
import { allergyNotice, dishProblem, effective, highValuePaise, isOpen, mergeConstraints, travelMinutes } from './safety.js'

type CartRow = { id: string; version: number; items: CartLine[]; constraints: Constraints; group_id?: string | null }
type Confirmation = {
  cart_id: string; cart_version: number; profile_version: number
  total_paise: number; address: string; expires_at: Date; consumed_at: Date | null
  high_value_challenge: string | null
}
const stages = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const
export const notificationKinds = ['PREPARATION_COMPLETE', 'OUT_FOR_DELIVERY'] as const
type NotificationKind = typeof notificationKinds[number]
type Stage = typeof stages[number]
type OrderStatus = Stage | 'CANCELLED'
type TimelineEntry = { status: OrderStatus; at: string; readyAt?: string; speed?: number }
type OrderRow = {
  id: string; snapshot: Cart; address: string; status: OrderStatus; created_at: Date
  status_at: Date; arrival_at: Date; schedule: TimelineEntry[]
}
export const highValueAcknowledgement = 'I APPROVE THE HIGH-VALUE TOTAL'
const orderMissing = () => new Problem('ORDER_NOT_FOUND', 'Order not found.', 404)

function requireRestaurant(cart: Cart, requestedRestaurant?: string) {
  if (requestedRestaurant && cart.restaurant?.id !== requestedRestaurant) {
    throw new Problem('REQUESTED_RESTAURANT_MISMATCH', 'Choose items from the requested restaurant, or ask before switching.', 409)
  }
}

async function cartRow(sql: Sql, id: string) {
  const [cart] = await sql.query<CartRow>('SELECT id,version,items,constraints,group_id FROM carts WHERE user_id=$1', [id])
  if (!cart) throw new Problem('CART_NOT_FOUND', 'Cart not found.', 404)
  return cart
}
async function checkStagedGroup(sql: Sql, row: CartRow, userId: string, now: Date) {
  if (!row.group_id) return
  const { items } = await validateGroup(sql, await memberGroup(sql, row.group_id, userId, true), now, true)
  const quantities = new Map(items.map(line => [line.dishId, line.quantity]))
  if (quantities.size !== row.items.length || row.items.some(line => quantities.get(line.dishId) !== line.quantity)) {
    throw new Problem('STALE_GROUP', 'Group membership or items changed. Clear this review and reopen the group.', 409)
  }
}

async function hydrate(sql: Sql, profile: Profile, cart: CartRow, now: Date) {
  const rules = effective(profile, cart.constraints)
  const rows = cart.items.length
    ? await sql.query<Dish>('SELECT * FROM dishes WHERE id=ANY($1::text[])', [cart.items.map(line => line.dishId)])
    : []
  const byId = new Map(rows.map(row => [row.id, row]))
  const restaurant = rows.length ? await restaurantById(sql, rows[0].restaurant_id) : null
  const travel = restaurant ? travelMinutes(restaurant, await estimateLocation(sql, profile)) : 0
  const issues: { code: string; message: string }[] = []
  const items = cart.items.flatMap(line => {
    const dish = byId.get(line.dishId)
    if (!dish) {
      issues.push({ code: 'DISH_NOT_FOUND', message: 'A dish is no longer available.' })
      return []
    }
    const issue = dishProblem(dish, rules)
    if (issue) issues.push({ code: issue.code, message: issue.message })
    return [{ ...dishCard(dish, travel), quantity: line.quantity, lineTotalPaise: dish.price_paise * line.quantity }]
  })
  if (restaurant && rows.some(row => row.restaurant_id !== restaurant.id)) {
    issues.push({ code: 'RESTAURANT_CONFLICT', message: 'A cart can contain dishes from one restaurant. Clear your cart to switch.' })
  }
  if (restaurant && restaurant.city !== profile.city) issues.push({ code: 'CITY_CONFLICT', message: 'This restaurant is outside your delivery city.' })
  if (restaurant && !isOpen(restaurant, now)) issues.push({ code: 'RESTAURANT_CLOSED', message: 'The restaurant is currently closed.' })
  if (items.reduce((sum, item) => sum + item.quantity, 0) > 30 || cart.items.some(item => item.quantity > 20)) {
    issues.push({ code: 'QUANTITY_LIMIT', message: 'Limit each dish to 20 servings and the cart to 30 servings.' })
  }
  const subtotalPaise = items.reduce((sum, item) => sum + item.lineTotalPaise, 0)
  const etaMinutes = items.length ? Math.max(...items.map(item => item.etaMinutes)) : null
  if (rules.maxPaise !== undefined && subtotalPaise > rules.maxPaise) issues.push({ code: 'OVER_BUDGET', message: 'This cart exceeds your budget.' })
  if (rules.maxEta !== undefined && etaMinutes !== null && etaMinutes > rules.maxEta) {
    issues.push({ code: 'ETA_LIMIT', message: 'This cart exceeds the requested delivery time.' })
  }
  return {
    version: cart.version, profileVersion: profile.profile_version, items, restaurant: restaurant ? restaurantCard(restaurant, now) : null,
    ...(cart.group_id ? { groupId: cart.group_id } : {}),
    subtotalPaise, deliveryPaise: 0, taxPaise: 0, totalPaise: subtotalPaise, etaMinutes,
    etaLocation: (profile.lat === null ? 'city-centre' : 'provided-coordinates') as 'city-centre' | 'provided-coordinates',
    safety: {
      diet: rules.diet, allergens: rules.allergens, maxBudgetPaise: rules.maxPaise ?? null, maxEta: rules.maxEta ?? null,
      ...(rules.minSpice === undefined ? {} : { minSpice: rules.minSpice }),
      ...(rules.maxSpice === undefined ? {} : { maxSpice: rules.maxSpice }),
      issues, allergyNotice,
    },
  }
}
export type Cart = Awaited<ReturnType<typeof hydrate>>
export type Preview = Cart & { address: string; confirmationId: string; expiresAt: string; highValue: boolean }

function validateCart(cart: Cart, needsItems = false) {
  if (needsItems && !cart.items.length) throw new Problem('EMPTY_CART', 'Add a dish before checkout.', 409)
  const issue = cart.safety.issues[0]
  if (issue) throw new Problem(issue.code, issue.message, 409)
}

function editCart(previous: CartRow, edit: Edit, keepConstraints: boolean): CartRow {
  const items = new Map(previous.items.map(line => [line.dishId, line.quantity]))
  let constraints = previous.constraints
  if (edit.operation === 'clear') {
    items.clear()
    if (!keepConstraints || edit.resetPreferences) constraints = {}
  } else if (edit.operation === 'constraints') {
    constraints = mergeConstraints(constraints, edit.constraints)
    if (edit.revise) {
      for (const key of ['budget', 'maxEta'] as const) {
        if (edit.constraints[key] !== undefined) constraints[key] = edit.constraints[key]
      }
      if (edit.constraints.minSpice !== undefined || edit.constraints.maxSpice !== undefined) {
        constraints.minSpice = edit.constraints.minSpice
        constraints.maxSpice = edit.constraints.maxSpice
      }
    }
    if ((constraints.minSpice ?? 0) > (constraints.maxSpice ?? 5)) {
      throw new Problem('CONSTRAINT_CONFLICT', 'The spice limits conflict. Specify a new spice preference.', 409)
    }
  } else if (edit.operation === 'set_items') {
    items.clear()
    for (const line of edit.items) items.set(line.dishId, (items.get(line.dishId) ?? 0) + line.quantity)
  } else if (edit.operation === 'add') {
    items.set(edit.dishId, (items.get(edit.dishId) ?? 0) + edit.quantity)
  } else {
    const current = items.get(edit.dishId)
    if (current === undefined) throw new Problem('ITEM_NOT_IN_CART', 'That dish is not in the cart.', 404)
    if (edit.operation === 'set') items.set(edit.dishId, edit.quantity)
    if (edit.operation === 'remove') items.delete(edit.dishId)
    if (edit.operation === 'replace') {
      items.delete(edit.dishId)
      items.set(edit.replacementId, (items.get(edit.replacementId) ?? 0) + (edit.quantity ?? current))
    }
  }
  return { ...previous, version: previous.version + 1, constraints, items: [...items].map(([dishId, quantity]) => ({ dishId, quantity })) }
}

function snapshot(cart: Cart) {
  return {
    items: cart.items.map(({ id, quantity, pricePaise }) => ({ id, quantity, pricePaise })),
    etaMinutes: cart.etaMinutes, totalPaise: cart.totalPaise, safety: cart.safety,
  }
}
function createSchedule(now: Date, cart: Cart, speed: number): TimelineEntry[] {
  const prep = Math.max(...cart.items.map(item => item.prepMinutes)) * 60
  const eta = cart.etaMinutes! * 60
  // Acceptance and handoff are included in the existing travel allowance.
  const at = (seconds: number) => new Date(now.getTime() + seconds * 1000 / speed).toISOString()
  return [
    { status: 'PLACED', at: at(0), speed },
    { status: 'ACCEPTED', at: at(30) },
    { status: 'PREPARING', at: at(45), readyAt: at(45 + prep) },
    { status: 'OUT_FOR_DELIVERY', at: at(75 + prep) },
    { status: 'DELIVERED', at: at(eta) },
  ]
}
function representOrder(row: OrderRow, now: Date) {
  const preparation = row.schedule.find(entry => entry.status === 'PREPARING')
  const dispatchAt = row.schedule.find(entry => entry.status === 'OUT_FOR_DELIVERY')!.at
  const readyAt = preparation?.readyAt ?? dispatchAt
  const reachedAt = (row.status === 'CANCELLED' ? row.status_at : now).getTime()
  return {
    id: row.id, status: row.status, createdAt: row.created_at.toISOString(), statusAt: row.status_at.toISOString(),
    arrivalAt: row.status === 'CANCELLED' ? null : row.arrival_at.toISOString(),
    tracking: { preparationStartsAt: preparation?.at ?? null, readyAt, dispatchAt, speed: row.schedule[0]?.speed ?? null },
    milestones: [
      { kind: 'PREPARATION_COMPLETE' as const, at: readyAt },
      { kind: 'OUT_FOR_DELIVERY' as const, at: dispatchAt },
    ].filter(milestone => Date.parse(milestone.at) <= reachedAt),
    timeline: [
      ...row.schedule.filter(entry => Date.parse(entry.at) <= reachedAt).map(({ status, at }) => ({ status, at })),
      ...(row.status === 'CANCELLED' ? [{ status: 'CANCELLED' as const, at: row.status_at.toISOString() }] : []),
    ],
    cart: row.snapshot, simulated: true as const,
  }
}
export type Order = ReturnType<typeof representOrder>

export class Commerce {
  constructor(
    readonly db: Database,
    readonly now = () => new Date(),
    readonly confirmationSeconds = 300,
    readonly simulationSpeed = 1,
  ) {}
  async cart(id: string) {
    return this.db.transaction(async sql => {
      const profile = await getProfile(sql, id, true)
      return hydrate(sql, profile, await cartRow(sql, id), this.now())
    })
  }
  async edit(id: string, edit: Edit, expectedVersion?: number, keepConstraints = false, requestedRestaurant?: string) {
    return this.db.transaction(async sql => {
      const profile = await getProfile(sql, id, true)
      const previous = await cartRow(sql, id)
      if (previous.group_id && edit.operation !== 'clear') {
        throw new Problem('GROUP_CART_LOCKED', 'Review the shared cart or clear it to return to group editing.', 409)
      }
      if (expectedVersion !== undefined && previous.version !== expectedVersion) {
        throw new Problem('STALE_CART', 'Reload the cart before editing it again.', 409)
      }
      const next = editCart(previous, edit, keepConstraints)
      if (previous.group_id) {
        await sql.query('UPDATE order_groups SET staged_at=NULL,version=version+1 WHERE id=$1 AND placed_at IS NULL', [previous.group_id])
        next.group_id = null
      }
      const current = await hydrate(sql, profile, next, this.now())
      if (edit.operation === 'add' || edit.operation === 'replace' || edit.operation === 'set_items') requireRestaurant(current, requestedRestaurant)
      if (edit.operation === 'replace' || (edit.operation === 'set_items' && previous.items.length)) {
        const existing = await hydrate(sql, profile, previous, this.now())
        if (existing.restaurant?.id !== current.restaurant?.id) {
          throw new Problem('RESTAURANT_CONFLICT', 'Clear the cart explicitly before switching restaurants.', 409)
        }
        if (edit.operation === 'replace' && edit.lessSpicy) {
          const from = existing.items.find(item => item.id === edit.dishId)
          const to = current.items.find(item => item.id === edit.replacementId)
          if (from && to && to.spice >= from.spice) {
            throw new Problem('SPICE_LIMIT', 'Choose a replacement with a lower spice level.', 409)
          }
        }
      }
      if (edit.operation === 'constraints' && edit.revise && edit.constraints.budget !== undefined &&
          profile.budget_paise !== null && toPaise(edit.constraints.budget) > profile.budget_paise) {
        throw new Problem('PROFILE_BUDGET_LIMIT', 'This budget exceeds your profile limit. Change it explicitly in Profile.', 409)
      }
      if (edit.operation !== 'constraints') validateCart(current)
      await sql.query('UPDATE carts SET version=$2,items=$3,constraints=$4,group_id=$5 WHERE id=$1', [
        next.id, next.version, JSON.stringify(next.items), JSON.stringify(next.constraints), next.group_id ?? null,
      ])
      return current
    })
  }
  async stageGroup(id: string, groupId: string, version: number) {
    return this.db.transaction(async sql => {
      const profile = await getProfile(sql, id, true)
      const group = await memberGroup(sql, groupId, id, true)
      if (group.host_id !== id) throw new Problem('GROUP_HOST_ONLY', 'Only the host can review the group order.', 403)
      if (group.version !== version) throw new Problem('STALE_GROUP', 'The shared cart changed. Refresh before reviewing it.', 409)
      if (group.staged_at || group.placed_at) throw new Problem('GROUP_LOCKED', 'This group has already been submitted for review.', 409)
      const row = await cartRow(sql, id)
      if (row.items.length) throw new Problem('PERSONAL_CART_NOT_EMPTY', 'Clear your personal cart before reviewing the group order.', 409)
      const now = this.now()
      const { items } = await validateGroup(sql, group, now, true)
      const result = await hydrate(sql, profile, { ...row, version: row.version + 1, items, group_id: groupId }, now)
      validateCart(result, true)
      await sql.query('UPDATE carts SET version=version+1,items=$2,group_id=$3 WHERE id=$1', [row.id, JSON.stringify(items), groupId])
      await sql.query('UPDATE order_groups SET staged_at=$2,version=version+1 WHERE id=$1', [groupId, now])
      return result
    })
  }
  async preview(id: string, requestedRestaurant?: string): Promise<Preview> {
    return this.db.transaction(async sql => {
      const profile = await getProfile(sql, id, true)
      const row = await cartRow(sql, id)
      const now = this.now()
      await checkStagedGroup(sql, row, id, now)
      const cart = await hydrate(sql, profile, row, now)
      validateCart(cart, true)
      requireRestaurant(cart, requestedRestaurant)
      const confirmationId = randomUUID()
      const expiresAt = new Date(now.getTime() + this.confirmationSeconds * 1000)
      await sql.query(`INSERT INTO confirmations
        (id,user_id,cart_id,cart_version,profile_version,snapshot,total_paise,address,expires_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [
        confirmationId, id, row.id, row.version, profile.profile_version, JSON.stringify(snapshot(cart)),
        cart.totalPaise, profile.address, expiresAt,
      ])
      return { ...cart, address: profile.address, expiresAt: expiresAt.toISOString(), confirmationId, highValue: cart.totalPaise > highValuePaise }
    })
  }
  async discardPreview(id: string, confirmationId: string) {
    await this.db.query('UPDATE confirmations SET expires_at=LEAST(expires_at,$3) WHERE user_id=$1 AND id=$2 AND consumed_at IS NULL',
      [id, confirmationId, this.now()])
    return { discarded: true as const }
  }
  async place(id: string, confirmationId: string, acknowledgement?: string, challenge?: string, beginHighValue = false) {
    return this.db.transaction(async sql => {
      const profile = await getProfile(sql, id, true)
      const row = await cartRow(sql, id)
      const now = this.now()
      const [confirmation] = await sql.query<Confirmation>(
        'SELECT * FROM confirmations WHERE id=$1 AND user_id=$2 FOR UPDATE', [confirmationId, id],
      )
      if (!confirmation) throw new Problem('INVALID_CONFIRMATION', 'Preview this cart before placing an order.', 404)
      if (confirmation.consumed_at) throw new Problem('CONFIRMATION_USED', 'This confirmation has already been used.', 409)
      if (confirmation.expires_at <= now) throw new Problem('CONFIRMATION_EXPIRED', 'That preview expired. Request a fresh preview.', 409)
      if (confirmation.cart_id !== row.id || confirmation.cart_version !== row.version ||
          confirmation.profile_version !== profile.profile_version || confirmation.address !== profile.address) {
        throw new Problem('STALE_CONFIRMATION', 'The cart or delivery profile changed. Preview again.', 409)
      }
      await checkStagedGroup(sql, row, id, now)
      const cart = await hydrate(sql, profile, row, now)
      validateCart(cart, true)
      const [unchanged] = await sql.query('SELECT id FROM confirmations WHERE id=$1 AND snapshot=$2::jsonb AND total_paise=$3', [
        confirmationId, JSON.stringify(snapshot(cart)), cart.totalPaise,
      ])
      if (!unchanged) throw new Problem('STALE_CONFIRMATION', 'The catalogue changed. Preview again.', 409)
      if (beginHighValue) {
        if (cart.totalPaise <= highValuePaise || acknowledgement || challenge) {
          throw new Problem('INVALID_APPROVAL_STAGE', 'Start the second approval only after reviewing a high-value preview.', 409)
        }
        const highValueChallenge = confirmation.high_value_challenge ?? randomUUID()
        await sql.query('UPDATE confirmations SET high_value_challenge=$2 WHERE id=$1', [confirmationId, highValueChallenge])
        return { requiresHighValue: true as const, highValueChallenge, confirmationId, totalPaise: cart.totalPaise }
      }
      if (cart.totalPaise > highValuePaise && (acknowledgement !== highValueAcknowledgement ||
          !challenge || challenge !== confirmation.high_value_challenge)) {
        throw new Problem('HIGH_VALUE_ACK_REQUIRED', 'Start and explicitly confirm the separate high-value approval.', 409)
      }
      const schedule = createSchedule(now, cart, this.simulationSpeed)
      const [order] = await sql.query<OrderRow>(`INSERT INTO orders
        (id,user_id,confirmation_id,snapshot,address,status,created_at,status_at,arrival_at,schedule)
        VALUES ($1,$2,$3,$4,$5,'PLACED',$6,$6,$7,$8) RETURNING *`, [
        randomUUID(), id, confirmationId, JSON.stringify(cart), profile.address, now,
        new Date(schedule.at(-1)!.at), JSON.stringify(schedule),
      ])
      await sql.query('UPDATE confirmations SET consumed_at=$2 WHERE id=$1', [confirmationId, now])
      if (row.group_id) await sql.query('UPDATE order_groups SET placed_at=$2,version=version+1 WHERE id=$1', [row.group_id, now])
      await sql.query("UPDATE carts SET version=version+1,items='[]',constraints='{}',group_id=NULL WHERE id=$1", [row.id])
      return representOrder(order, now)
    })
  }

  private async syncOrder(sql: Sql, row: OrderRow, now: Date) {
    if (row.status === 'CANCELLED' || row.status === 'DELIVERED') return row
    const latest = row.schedule.findLast(entry => Date.parse(entry.at) <= now.getTime())
    if (!latest || latest.status === row.status) return row
    const [updated] = await sql.query<OrderRow>('UPDATE orders SET status=$2,status_at=$3 WHERE id=$1 RETURNING *', [
      row.id, latest.status, new Date(latest.at),
    ])
    return updated
  }
  async order(id: string, orderId: string, cancel = false) {
    return this.db.transaction(async sql => {
      const [row] = await sql.query<OrderRow>('SELECT * FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE', [orderId, id])
      if (!row) throw orderMissing()
      const now = this.now()
      const current = await this.syncOrder(sql, row, now)
      if (!cancel) return representOrder(current, now)
      if (current.status === 'CANCELLED') return representOrder(current, now)
      if (current.status === 'OUT_FOR_DELIVERY' || current.status === 'DELIVERED') {
        throw new Problem('CANCEL_WINDOW_CLOSED', 'Cancellation is available until the order goes out for delivery.', 409)
      }
      const [updated] = await sql.query<OrderRow>(
        "UPDATE orders SET status='CANCELLED',status_at=$2 WHERE id=$1 RETURNING *", [orderId, now],
      )
      return representOrder(updated, now)
    })
  }
  async history(id: string) {
    return this.db.transaction(async sql => {
      const orders = await sql.query<OrderRow>(`SELECT * FROM orders WHERE user_id=$1
        ORDER BY created_at DESC,id DESC LIMIT 50 FOR UPDATE`, [id])
      const now = this.now()
      const result: Order[] = []
      for (const row of orders) result.push(representOrder(await this.syncOrder(sql, row, now), now))
      return result
    })
  }
  async notificationReads(id: string, orders: Order[]) {
    if (!orders.length) return []
    const rows = await this.db.query<{ id: string; notification_reads: NotificationKind[] }>(
      `SELECT id,notification_reads FROM orders WHERE user_id=$1 AND id=ANY($2::uuid[]) ORDER BY id`,
      [id, orders.map(order => order.id)],
    )
    return rows.flatMap(row => row.notification_reads.map(kind => row.id + ':' + kind))
  }
  async markNotificationRead(id: string, orderId: string, kind: NotificationKind) {
    const order = await this.order(id, orderId)
    if (!order.milestones.some(step => step.kind === kind)) {
      throw new Problem('NOTIFICATION_NOT_FOUND', 'This order update is not available.', 404)
    }
    await this.db.query(`UPDATE orders SET notification_reads=array_append(notification_reads,$3::text)
      WHERE id=$1 AND user_id=$2 AND NOT ($3::text=ANY(notification_reads))`, [orderId, id, kind])
  }
  async preferences(id: string) {
    const [user] = await this.db.query<{ memory_since: Date | null }>('SELECT memory_since FROM users WHERE id=$1', [id])
    const orders = (await this.history(id)).filter(order => order.status === 'DELIVERED' &&
      (!user?.memory_since || new Date(order.createdAt) >= user.memory_since))
    const dishes = new Map<string, { id: string; name: string; count: number }>()
    const cuisines = new Map<string, number>()
    const restaurants = new Map<string, number>()
    const spices = new Map<number, number>()
    for (const order of orders) {
      const restaurant = order.cart.restaurant
      if (restaurant) {
        cuisines.set(restaurant.cuisine, (cuisines.get(restaurant.cuisine) ?? 0) + 1)
        restaurants.set(restaurant.name, (restaurants.get(restaurant.name) ?? 0) + 1)
      }
      for (const dish of order.cart.items) {
        dishes.set(dish.id, { id: dish.id, name: dish.name, count: (dishes.get(dish.id)?.count ?? 0) + dish.quantity })
        spices.set(dish.spice, (spices.get(dish.spice) ?? 0) + dish.quantity)
      }
    }
    const profile = await getProfile(this.db, id)
    const repeat = await hydrate(this.db, profile, {
      id: '', version: 0, constraints: {}, items: orders[0]?.cart.items.map(item => ({ dishId: item.id, quantity: item.quantity })) ?? [],
    }, this.now())
    return {
      dishes: [...dishes.values()].sort((a, b) => b.count - a.count).slice(0, 5),
      cuisines: [...cuisines].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name]) => name),
      restaurants: [...restaurants].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name]) => name),
      spice: [...spices].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      repeat: repeat.items.length && !repeat.safety.issues.length ? repeat : null,
    }
  }
}
