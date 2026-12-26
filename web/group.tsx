import { useEffect, useRef, useState } from 'react'
import { api, rupees } from './api'
import type { Cart } from '../server/commerce.js'

type Participant = { id: string; name: string; host: boolean; me: boolean }
type Group = { id: string; host: boolean; members: number; participants: Participant[]; version: number; status: string; totalPaise: number;
  restaurant: { id: string; name: string; open: boolean };
  items: { id: string; name: string; quantity: number; mine: number; pricePaise: number;
    contributors: { memberId: string; quantity: number }[] }[] }
type Dish = { id: string; name: string; pricePaise: number }
type ListedGroup = { id: string; restaurant: string; placed: boolean }
type Venue = { id: string; name: string; open: boolean; hours: string; cuisine: string }
type Share = { invite: string | null; version: number }
const message = (error: unknown) => error instanceof Error ? error.message : 'Please try again.'
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]?.toUpperCase()).join('')

export function GroupPage({ id, invite, open, leave, review }: {
  id?: string; invite?: string; open: (id: string) => void; leave: () => void; review: (cart: Cart) => void
}) {
  const [group, setGroup] = useState<Group>()
  const [list, setList] = useState<ListedGroup[]>([])
  const [menu, setMenu] = useState<Dish[]>([])
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [venues, setVenues] = useState<Venue[]>()
  const [venueId, setVenueId] = useState('')
  const [share, setShare] = useState<Share>()
  const [confirmLeaving, setConfirmLeaving] = useState(false)
  const [membershipChange, setMembershipChange] = useState<{ text: string; sequence: number }>()
  const previousMembers = useRef<Map<string, string> | undefined>(undefined)
  useEffect(() => {
    setError(''); setGroup(undefined); setPage(1); setCopied(false)
    let active = true
    void api<ListedGroup[]>('/api/groups').then(value => { if (active) setList(value) }).catch(problem => { if (active) setError(message(problem)) })
    if (!id) return () => { active = false }
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      try {
        const current = await api<Group>('/api/groups/' + id)
        if (active) setGroup(previous => !previous || previous.version <= current.version ? current : previous)
      } catch (problem) { if (active) setError(message(problem)) }
      finally { if (active) timer = setTimeout(() => void load(), 3500) }
    }
    void load()
    return () => { active = false; clearTimeout(timer) }
  }, [id, invite])
  useEffect(() => {
    if (!group) return
    const previous = previousMembers.current
    const current = new Map(group.participants.map(member => [member.id, member.name]))
    previousMembers.current = current
    if (!previous) return
    const joined = [...current].filter(([key]) => !previous.has(key)).map(([, name]) => `${name} joined.`)
    const left = [...previous].filter(([key]) => !current.has(key)).map(([, name]) => `${name} left.`)
    if (joined.length || left.length) {
      setMembershipChange(change => ({ text: [...joined, ...left].join(' '), sequence: (change?.sequence ?? 0) + 1 }))
    }
  }, [group])
  const menuVersion = group?.version
  const canInvite = group?.host && group.status === 'open'
  useEffect(() => {
    if (!canInvite || !id) return
    let active = true
    void api<Share>('/api/groups/' + id + '/invite')
      .then(result => { if (active) setShare(current => !current || result.version >= current.version ? result : current) })
      .catch(problem => { if (active) {
        setError(message(problem))
        setShare(current => current ?? { invite: null, version: -1 })
      } })
    return () => { active = false }
  }, [canInvite, id, menuVersion])
  useEffect(() => {
    if (!id || menuVersion === undefined) { setMenu([]); return }
    let active = true
    void api<{ matches: Dish[]; total: number }>('/api/groups/' + id + '/menu?page=' + page)
      .then(result => {
        if (active) { setMenu(result.matches); setMore(page * 12 < result.total) }
      }).catch(problem => { if (active) setError(message(problem)) })
    return () => { active = false }
  }, [id, menuVersion, page])
  async function action(work: () => Promise<void>) {
    setBusy(true); setError('')
    try { await work() } catch (problem) { setError(message(problem)) }
    finally { setBusy(false) }
  }
  const update = (dishId: string, delta: number) => {
    if (!group) return
    void action(async () => {
      const result = await api<Group>('/api/groups/' + group.id, 'PATCH', { dishId, delta })
      setGroup(current => !current || (current.id === result.id && current.version <= result.version) ? result : current)
    })
  }
  const shared = share?.invite ? location.origin + '/#join/' + share.invite : ''
  const participants = new Map(group?.participants.map(member => [member.id, member]))
  return <section className="content-page group-page">
    <h1>Group orders</h1>
    {error && <p role="alert" className="error">{error}</p>}
    {invite !== undefined && <div className="group-card"><h2>Join a group order</h2><p>Use your own account to add food. The host reviews and confirms the order.</p>
      {!/^(?:[\w-]{32}|[a-f\d]{32}[\w-]{32})$/.test(invite) ? <p role="alert">This invitation is invalid. Ask the group host for a fresh link.</p> :
      <button className="primary" disabled={busy} onClick={() => void action(async () => open((await api<{ id: string }>('/api/groups/join', 'POST', { invite })).id))}>Join group</button>}</div>}
    {!id && invite === undefined && <div className="group-card">
      {!creating ? <button className="primary" onClick={() => {
        setCreating(true)
        void action(async () => setVenues(await api('/api/groups/restaurants')))
      }}>New group order</button> : <form onSubmit={event => {
        event.preventDefault()
        if (venueId) void action(async () => open((await api<{ id: string }>('/api/groups', 'POST', { restaurantId: venueId })).id))
      }}>
        <label>Group restaurant<select required value={venueId} onChange={event => setVenueId(event.target.value)}>
          <option value="">Choose a restaurant</option>
          {venues?.map(venue => <option key={venue.id} value={venue.id}>
            {venue.name} · {venue.cuisine} · {venue.open ? 'Open now' : 'Closed'}
          </option>)}
        </select></label>
        {busy && !venues && <p role="status">Loading restaurants…</p>}
        {venues?.length === 0 && <p>No restaurants are listed in your delivery city.</p>}
        <p>You can collect dishes before a restaurant opens. Checkout is available during its opening hours.</p>
        <button className="primary" disabled={busy || !venueId}>Create group</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => { setCreating(false); setError('') }}>Cancel</button>
      </form>}
    </div>}
    {id && !group && !error && <p role="status">Loading group…</p>}
    {group && <>
      <div className="group-card">
        <h2>{group.restaurant.name}</h2><p>{group.members} {group.members === 1 ? 'member' : 'members'} · {group.status === 'reviewing' ? 'Host reviewing' : group.status === 'placed' ? 'Order placed' : 'Open for additions'}</p>
        {group.host && group.status === 'open' && <button className="secondary" disabled={busy || !share} onClick={() => void action(async () => {
          const result = await api<Share>('/api/groups/' + group.id + '/invite', 'POST', {})
          setShare(current => !current || result.version >= current.version ? result : current); setCopied(false)
        })}>{!share ? 'Loading invite…' : shared ? 'Replace invite link' : 'Create invite link'}</button>}
        {group.host && shared && group.status === 'open' && <div className="invite"><label>Invite link<input readOnly value={shared} onFocus={event => event.target.select()} /></label>
          <button className="secondary" onClick={() => {
            if (!navigator.clipboard) { setError('Select and copy the link.'); return }
            void navigator.clipboard.writeText(shared).then(() => setCopied(true)).catch(() => setError('Select and copy the link.'))
          }}>{copied ? 'Copied' : 'Copy link'}</button></div>}
      </div>
      <section className="group-card" aria-labelledby="group-members-heading">
        <h3 id="group-members-heading">Members <span className="group-count">{group.members}</span></h3>
        <ul className="group-members">{group.participants.map(member => <li key={member.id}>
          <span className="group-avatar" aria-hidden="true">{initials(member.name)}</span>
          <span><b>{member.name}</b><small>{member.host ? 'Host' : 'Member'}{member.me ? ' · You' : ''}</small></span>
        </li>)}</ul>
        <div role="status">{membershipChange && <p className="membership-change" key={membershipChange.sequence}>{membershipChange.text}</p>}</div>
        {!group.host && group.status === 'open' && (confirmLeaving ? <div className="group-leave">
          <p>Leaving removes the items you added.</p>
          <button className="secondary" disabled={busy} onClick={() => void action(async () => {
            await api('/api/groups/' + group.id + '/membership', 'DELETE')
            leave()
          })}>Confirm leave</button>
          <button className="text-button" onClick={() => setConfirmLeaving(false)}>Stay in group</button>
        </div> : <button className="text-button" onClick={() => setConfirmLeaving(true)}>Leave group</button>)}
      </section>
      <section className="group-card" aria-labelledby="group-cart-heading">
        <h3 id="group-cart-heading">Shared cart</h3>
        {!group.items.length && <p>The group cart is empty.</p>}
        {group.items.map(item => <article className="group-item" key={item.id}>
          <div className="group-line"><div><b>{item.quantity} × {item.name}</b><small>{rupees(item.pricePaise)} each</small></div>
            <b>{rupees(item.quantity * item.pricePaise)}</b></div>
          <ul className="group-contributors" aria-label={`Contributions for ${item.name}`}>{item.contributors.map(contribution => {
            const member = participants.get(contribution.memberId)
            return <li key={contribution.memberId}><span className="group-avatar" aria-hidden="true">{initials(member?.name ?? '')}</span>
              <span>{member?.name}{member?.me ? ' (you)' : ''} · {contribution.quantity}</span>
            </li>
          })}</ul>
          {item.mine > 0 && group.status === 'open' && <button className="secondary" disabled={busy} onClick={() => update(item.id, -1)}
            aria-label={'Remove one ' + item.name}>− Remove one of yours</button>}
        </article>)}
        <p className="group-total"><b>Total {rupees(group.totalPaise)}</b></p>
      </section>
      {group.status !== 'placed' && <section className="group-card" aria-labelledby="group-checkout-heading">
        <h3 id="group-checkout-heading">Checkout</h3>
        {!group.restaurant.open && group.status !== 'placed' && <p>This restaurant is closed. Its group checkout will be available when it opens.</p>}
        {group.host && group.status === 'open' && <button className="primary" disabled={busy || !group.items.length || !group.restaurant.open} onClick={() => void action(async () => {
          review(await api('/api/groups/' + group.id + '/review', 'POST', { version: group.version }))
          setGroup(await api('/api/groups/' + group.id))
        })}>Review group order</button>}
        {group.host && group.status === 'reviewing' && <><button className="primary" disabled={busy} onClick={() => void action(async () => {
          const cart = await api<Cart>('/api/cart')
          if (cart.groupId !== group.id) throw new Error('This group no longer has an active review.')
          review(cart)
        })}>Continue group checkout</button><p>Clear the checkout cart to reopen group editing.</p></>}
        {!group.host && <p>The host reviews and confirms the shared order.</p>}
      </section>}
      {group.status === 'open' && <div className="group-card">
        <h3>Add from the menu</h3>{!menu.length && <p>No menu items match the group’s restrictions.</p>}
        {menu.map(dish => <div className="group-line" key={dish.id}><span>{dish.name}</span><b>{rupees(dish.pricePaise)}</b>
          <button className="secondary" disabled={busy || (group.items.find(item => item.id === dish.id)?.quantity ?? 0) >= 20}
            aria-label={'Add ' + dish.name + ' to group'} onClick={() => update(dish.id, 1)}>Add</button></div>)}
        {(more || page > 1) && <div className="pagination"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page}</span><button disabled={!more} onClick={() => setPage(page + 1)}>Next</button></div>}
      </div>}
    </>}
    {list.length > 0 && <div className="group-card"><h3>Your groups</h3>{list.map(item => <button className="text-button" key={item.id} onClick={() => open(item.id)}>{item.restaurant}{item.placed ? ' · placed' : ''}</button>)}</div>}
  </section>
}
