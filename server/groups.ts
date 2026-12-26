import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { getProfile } from './auth.js'
import { dishCard, menu, restaurantById, restaurantCard } from './catalogue.js'
import type { Database, Sql } from './db.js'
import { Problem, type CartLine, type Constraints, type Dish, type Profile, type Restaurant } from './domain.js'
import { dishProblem, effective, isOpen, mergeConstraints } from './safety.js'

type Group = { id: string; host_id: string; restaurant_id: string; invite_digest: string; invite_expires_at: Date; staged_at: Date | null; placed_at: Date | null; version: number }
type Member = { user_id: string; items: CartLine[] }
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const newInviteDigest = () => hash(randomBytes(32).toString('base64url'))
const missing = () => new Problem('GROUP_NOT_FOUND', 'This group or invitation is unavailable.', 404)
const invalidInvite = () => new Problem('INVALID_INVITE', 'This invitation is invalid. Ask the group host for a fresh link.', 404)
function host(group: Group, userId: string) {
  if (group.host_id !== userId) throw new Problem('GROUP_HOST_ONLY', 'Only the group host can do that.', 403)
}
function editable(group: Group) {
  if (group.staged_at || group.placed_at) throw new Problem('GROUP_LOCKED', 'The host is reviewing this order or has placed it.', 409)
}

export async function memberGroup(sql: Sql, groupId: string, userId: string, lock = false) {
  const [group] = await sql.query<Group>(`SELECT g.* FROM order_groups g JOIN order_group_members m
    ON m.group_id=g.id AND m.user_id=$2 AND m.left_at IS NULL WHERE g.id=$1${lock ? ' FOR UPDATE OF g' : ''}`, [groupId, userId])
  if (!group) throw missing()
  // A concurrent leave can commit while the caller waits for the group row lock.
  if (lock && !(await sql.query('SELECT 1 FROM order_group_members WHERE group_id=$1 AND user_id=$2 AND left_at IS NULL', [groupId, userId])).length) {
    throw missing()
  }
  return group
}
export async function validateGroup(sql: Sql, group: Group, now: Date, lockProfiles = false, allowClosed = false) {
  const venue = await restaurantById(sql, group.restaurant_id)
  if (!venue.is_open) throw new Problem('GROUP_RESTAURANT', 'This restaurant is unavailable for group orders.', 409)
  if (!allowClosed && !isOpen(venue, now)) throw new Problem('RESTAURANT_CLOSED', 'The group restaurant is closed.', 409)
  const members = await sql.query<Member>('SELECT user_id,items FROM order_group_members WHERE group_id=$1 AND left_at IS NULL ORDER BY user_id', [group.id])
  const profiles = new Map<string, Profile>()
  for (const member of members) {
    profiles.set(member.user_id, await getProfile(sql, member.user_id, lockProfiles))
  }
  const totals = new Map<string, number>()
  for (const member of members) for (const item of member.items) totals.set(item.dishId, (totals.get(item.dishId) ?? 0) + item.quantity)
  const dishes = await sql.query<Dish>('SELECT * FROM dishes WHERE id=ANY($1::text[]) ORDER BY id', [[...totals.keys()]])
  if (dishes.length !== totals.size || dishes.some(dish => dish.restaurant_id !== group.restaurant_id)) {
    throw new Problem('GROUP_MENU_ONLY', 'Choose a dish from the group restaurant.', 409)
  }
  const byId = new Map(dishes.map(dish => [dish.id, dish]))
  const totalPaise = dishes.reduce((sum, dish) => sum + dish.price_paise * totals.get(dish.id)!, 0)
  if ([...totals.values()].some(count => count > 20) || [...totals.values()].reduce((sum, count) => sum + count, 0) > 30) {
    throw new Problem('QUANTITY_LIMIT', 'Limit each dish to 20 servings and the group cart to 30.', 409)
  }
  for (const member of members) {
    const profile = profiles.get(member.user_id)!
    if (profile.city !== venue.city) throw new Problem('CITY_CONFLICT', 'Members must use the group delivery city.', 409)
    if (dishes.some(dish => dishProblem(dish, effective(profile, {})))) {
      throw new Problem('GROUP_RESTRICTION', 'A dish conflicts with a group member’s food restrictions.', 409)
    }
    const subtotal = member.user_id === group.host_id ? totalPaise : member.items.reduce((sum, item) => sum + byId.get(item.dishId)!.price_paise * item.quantity, 0)
    if (profile.budget_paise !== null && subtotal > profile.budget_paise) {
      throw new Problem('OVER_BUDGET', 'The shared order exceeds a member’s budget limit.', 409)
    }
  }
  return { items: [...totals].map(([dishId, quantity]) => ({ dishId, quantity })), totalPaise }
}

export class Groups {
  constructor(readonly db: Database, readonly now: () => Date, private readonly inviteKey: string | Uint8Array) {}
  private link(id: string, digest: string) {
    const signature = createHmac('sha256', this.inviteKey).update('twiggy-group-invite:' + id + ':' + digest)
      .digest().subarray(0, 24).toString('base64url')
    return id.replaceAll('-', '') + signature
  }
  async restaurants(id: string) {
    const { city } = await getProfile(this.db, id)
    const rows = await this.db.query<Restaurant>('SELECT * FROM restaurants WHERE city=$1 AND is_open', [city])
    const now = this.now()
    return rows.map(row => restaurantCard(row, now))
      .sort((a, b) => Number(b.open) - Number(a.open) || a.name.localeCompare(b.name))
  }
  async list(id: string) {
    return this.db.query(`SELECT g.id,r.name AS restaurant,g.placed_at IS NOT NULL AS placed
      FROM order_group_members m JOIN order_groups g ON g.id=m.group_id JOIN restaurants r ON r.id=g.restaurant_id
      WHERE m.user_id=$1 AND m.left_at IS NULL ORDER BY g.created_at DESC LIMIT 20`, [id])
  }
  async create(id: string, restaurantId: string) {
    return this.db.transaction(async sql => {
      const profile = await getProfile(sql, id, true)
      const venue = await restaurantById(sql, restaurantId)
      if (profile.city !== venue.city || !venue.is_open) {
        throw new Problem('GROUP_RESTAURANT', 'Choose an available restaurant in your delivery city.', 409)
      }
      const groupId = randomUUID()
      const digest = newInviteDigest()
      await sql.query(`INSERT INTO order_groups(id,host_id,restaurant_id,invite_digest,invite_expires_at)
        VALUES($1,$2,$3,$4,now()+interval '24 hours')`, [groupId,id,restaurantId,digest])
      await sql.query('INSERT INTO order_group_members(group_id,user_id) VALUES($1,$2)', [groupId,id])
      return { id: groupId, invite: this.link(groupId, digest) }
    })
  }
  async join(userId: string, invite: string) {
    return this.db.transaction(async sql => {
      const parts = invite.match(/^([a-f\d]{8})([a-f\d]{4})([a-f\d]{4})([a-f\d]{4})([a-f\d]{12})[\w-]{32}$/)
      const groupId = parts?.slice(1).join('-')
      const [group] = await sql.query<Group & { expired: boolean }>(
        groupId ? 'SELECT *,invite_expires_at<=now() AS expired FROM order_groups WHERE id=$1 FOR UPDATE'
          : 'SELECT *,invite_expires_at<=now() AS expired FROM order_groups WHERE invite_digest=$1 FOR UPDATE',
        [groupId ?? hash(invite)],
      )
      if (!group || (groupId && !timingSafeEqual(Buffer.from(invite), Buffer.from(this.link(group.id, group.invite_digest))))) {
        throw invalidInvite()
      }
      if (group.expired) throw new Problem('EXPIRED_INVITE', 'This invitation has expired. Ask the group host for a fresh link.', 410)
      const existing = await sql.query('SELECT 1 FROM order_group_members WHERE group_id=$1 AND user_id=$2 AND left_at IS NULL', [group.id,userId])
      if (existing.length) return { id: group.id }
      editable(group)
      const [capacity] = await sql.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM order_group_members WHERE group_id=$1 AND left_at IS NULL', [group.id])
      if (capacity.count >= 15) throw new Problem('GROUP_FULL', 'This group already has 15 members.', 409)
      await sql.query(`INSERT INTO order_group_members(group_id,user_id) VALUES($1,$2)
        ON CONFLICT (group_id,user_id) DO UPDATE SET left_at=NULL`, [group.id,userId])
      await validateGroup(sql, group, this.now(), false, true)
      await sql.query('UPDATE order_groups SET version=version+1 WHERE id=$1', [group.id])
      return { id: group.id }
    })
  }
  async view(userId: string, groupId: string) {
    return this.db.transaction(async sql => {
      const group = await memberGroup(sql, groupId, userId, true)
      const venue = await restaurantById(sql, group.restaurant_id)
      const members = await sql.query<Member & { name: string }>(`
        SELECT m.user_id,m.items,u.name FROM order_group_members m JOIN users u ON u.id=m.user_id
        WHERE m.group_id=$1 AND m.left_at IS NULL ORDER BY (m.user_id=$2) DESC,u.name,m.user_id`, [groupId, group.host_id])
      const contributions = new Map<string, { quantity: number; mine: number; contributors: { memberId: string; quantity: number }[] }>()
      for (const member of members) for (const item of member.items) {
        const line = contributions.get(item.dishId) ?? { quantity: 0, mine: 0, contributors: [] }
        line.quantity += item.quantity
        if (member.user_id === userId) line.mine += item.quantity
        line.contributors.push({ memberId: member.user_id, quantity: item.quantity })
        contributions.set(item.dishId, line)
      }
      const dishes = await sql.query<Dish>('SELECT * FROM dishes WHERE id=ANY($1::text[]) ORDER BY name,id', [[...contributions.keys()]])
      const items = dishes.map(dish => ({ ...dishCard(dish, 0), ...contributions.get(dish.id)! }))
      return { id: group.id, host: group.host_id === userId, restaurant: restaurantCard(venue, this.now()), items,
        totalPaise: items.reduce((sum, dish) => sum + dish.quantity * dish.pricePaise, 0), members: members.length, version: group.version,
        participants: members.map(member => ({
          id: member.user_id, name: member.name, host: member.user_id === group.host_id, me: member.user_id === userId,
        })),
        status: group.placed_at ? 'placed' : group.staged_at ? 'reviewing' : 'open' }
    })
  }
  async leave(userId: string, groupId: string) {
    await this.db.transaction(async sql => {
      const group = await memberGroup(sql, groupId, userId, true)
      if (group.host_id === userId) throw new Problem('GROUP_HOST_CANNOT_LEAVE', 'The host must remain in the group.', 403)
      editable(group)
      await sql.query(`UPDATE order_group_members SET left_at=now(),items='[]'::jsonb
        WHERE group_id=$1 AND user_id=$2 AND left_at IS NULL`, [groupId, userId])
      await sql.query('UPDATE order_groups SET version=version+1 WHERE id=$1', [groupId])
    })
  }
  async menu(userId: string, groupId: string, page: number) {
    return this.db.transaction(async sql => {
      const group = await memberGroup(sql, groupId, userId, true)
      const users = await sql.query<{ user_id: string }>('SELECT user_id FROM order_group_members WHERE group_id=$1 AND left_at IS NULL', [groupId])
      let constraints: Constraints = {}
      const viewer = await getProfile(sql, userId)
      for (const row of users) {
        const profile = row.user_id === userId ? viewer : await getProfile(sql, row.user_id)
        constraints = mergeConstraints(constraints, { diet: profile.diet, allergens: profile.allergens })
      }
      const owner = group.host_id === userId ? viewer : await getProfile(sql, group.host_id)
      const budget = Math.min(viewer.budget_paise ?? Infinity, owner.budget_paise ?? Infinity)
      return menu(sql, { ...viewer, city: owner.city, lat: owner.lat, lng: owner.lng }, group.restaurant_id, {
        ...constraints, ...(Number.isFinite(budget) ? { budget: budget / 100 } : {}), openOnly: false, limit: 12, page,
      }, this.now())
    })
  }
  async change(userId: string, groupId: string, dishId: string, change: { quantity: number; version: number } | { delta: number }) {
    await this.db.transaction(async sql => {
      const group = await memberGroup(sql, groupId, userId, true)
      editable(group)
      if ('version' in change && change.version !== group.version) throw new Problem('STALE_GROUP', 'The shared cart changed. Refresh before editing it.', 409)
      const [member] = await sql.query<Member>('SELECT items FROM order_group_members WHERE group_id=$1 AND user_id=$2 AND left_at IS NULL', [groupId,userId])
      const previous = member.items.find(line => line.dishId === dishId)?.quantity ?? 0
      const quantity = 'delta' in change ? previous + change.delta : change.quantity
      if (quantity < 0 || quantity > 20) throw new Problem('QUANTITY_LIMIT', 'Choose between zero and 20 servings from your contribution.', 409)
      const items = member.items.filter(line => line.dishId !== dishId)
      if (quantity) items.push({ dishId, quantity })
      await sql.query('UPDATE order_group_members SET items=$3 WHERE group_id=$1 AND user_id=$2 AND left_at IS NULL', [groupId,userId,JSON.stringify(items)])
      if (quantity > previous) await validateGroup(sql, group, this.now(), false, true)
      await sql.query('UPDATE order_groups SET version=version+1 WHERE id=$1', [groupId])
    })
    return this.view(userId, groupId)
  }
  async currentInvite(userId: string, groupId: string) {
    const group = await memberGroup(this.db, groupId, userId)
    host(group, userId)
    editable(group)
    if (group.invite_expires_at.getTime() <= Date.now()) {
      return { invite: null, version: group.version }
    }
    return { invite: this.link(groupId, group.invite_digest), version: group.version }
  }
  async rotate(userId: string, groupId: string) {
    return this.db.transaction(async sql => {
      const group = await memberGroup(sql, groupId, userId, true)
      host(group, userId)
      editable(group)
      const digest = newInviteDigest()
      await sql.query("UPDATE order_groups SET invite_digest=$2,invite_expires_at=now()+interval '24 hours',version=version+1 WHERE id=$1", [groupId,digest])
      return { invite: this.link(groupId, digest), version: group.version + 1 }
    })
  }
}
