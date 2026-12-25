import { useEffect, useState } from 'react'
import { api, rupees } from './api'
import type { Cart } from '../server/commerce.js'

type Group = { id: string; host: boolean; members: number; version: number; status: string; totalPaise: number;
  restaurant: { id: string; name: string; open: boolean };
  items: { id: string; name: string; quantity: number; mine: number; pricePaise: number }[] }
type Dish = { id: string; name: string; pricePaise: number }
type ListedGroup = { id: string; restaurant: string; placed: boolean }
const message = (error: unknown) => error instanceof Error ? error.message : 'Please try again.'

export function GroupPage({ id, invite, open, explore, review, share }: {
  id?: string; invite?: string; open: (id: string) => void; explore: () => void; review: (cart: Cart) => void;
  share: string
}) {
  const [group, setGroup] = useState<Group>()
  const [list, setList] = useState<ListedGroup[]>([])
  const [menu, setMenu] = useState<Dish[]>([])
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    setError(''); setGroup(undefined); setPage(1); setLink(''); setCopied(false)
    let active = true
    void api<ListedGroup[]>('/api/groups').then(value => { if (active) setList(value) }).catch(problem => { if (active) setError(message(problem)) })
    if (!id) return () => { active = false }
    const load = async () => {
      try {
        const current = await api<Group>('/api/groups/' + id)
        if (active) setGroup(previous => !previous || previous.version <= current.version ? current : previous)
      } catch (problem) { if (active) setError(message(problem)) }
    }
    void load()
    const timer = setInterval(() => void load(), 3500)
    return () => { active = false; clearInterval(timer) }
  }, [id])
  const venue = group?.restaurant.id
  useEffect(() => {
    if (!venue) { setMenu([]); return }
    let active = true
    void api<{ matches: Dish[]; total: number }>('/api/restaurants/' + venue + '/menu?openOnly=true&limit=12&page=' + page)
      .then(result => {
        if (active) { setMenu(result.matches); setMore(page * 12 < result.total) }
      }).catch(problem => { if (active) setError(message(problem)) })
    return () => { active = false }
  }, [venue, page])
  async function action(work: () => Promise<void>) {
    setBusy(true); setError('')
    try { await work() } catch (problem) { setError(message(problem)) }
    finally { setBusy(false) }
  }
  const update = (dishId: string, quantity: number) => {
    if (!group) return
    void action(async () => setGroup(await api('/api/groups/' + group.id, 'PATCH', { dishId, quantity, version: group.version })))
  }
  const shared = link || share
  return <section className="content-page group-page">
    <h1>Group orders</h1>
    {error && <p role="alert" className="error">{error}</p>}
    {invite && <div className="group-card"><h2>Join a group order</h2><p>Use your own account to add food. The host reviews and confirms the order.</p>
      <button className="primary" disabled={busy} onClick={() => void action(async () => open((await api<{ id: string }>('/api/groups/join', 'POST', { invite })).id))}>Join group</button></div>}
    {!group && !invite && <div className="group-card">
      {id && !error ? <p role="status">Loading group…</p> : <p>Start a group from an open restaurant’s menu in Explore.</p>}
      <button className="secondary" onClick={explore}>Choose a restaurant</button>
    </div>}
    {group && <>
      <div className="group-card">
        <h2>{group.restaurant.name}</h2><p>{group.members} {group.members === 1 ? 'member' : 'members'} · {group.status === 'reviewing' ? 'Host reviewing' : group.status === 'placed' ? 'Order placed' : 'Open for additions'}</p>
        {group.host && group.status === 'open' && <button className="secondary" disabled={busy} onClick={() => void action(async () => {
          const result = await api<{ invite: string }>('/api/groups/' + group.id + '/invite', 'POST', {})
          setLink(location.origin + '/#join/' + result.invite); setCopied(false)
        })}>{shared ? 'Replace invite link' : 'Create invite link'}</button>}
        {group.host && shared && group.status === 'open' && <div className="invite"><label>Invite link<input readOnly value={shared} onFocus={event => event.target.select()} /></label>
          <button className="secondary" onClick={() => void navigator.clipboard.writeText(shared).then(() => setCopied(true)).catch(() => setError('Select and copy the link.'))}>{copied ? 'Copied' : 'Copy link'}</button></div>}
        <h3>Shared cart</h3>
        {!group.items.length && <p>The group cart is empty.</p>}
        {group.items.map(item => <div className="group-line" key={item.id}><span>{item.quantity} × {item.name}{item.mine ? ' · yours: ' + item.mine : ''}</span><b>{rupees(item.quantity * item.pricePaise)}</b>
          {item.mine > 0 && group.status === 'open' && <button className="secondary" disabled={busy} onClick={() => update(item.id, item.mine - 1)} aria-label={'Remove one ' + item.name}>−</button>}</div>)}
        <p><b>Total {rupees(group.totalPaise)}</b></p>
        {group.host && group.status === 'open' && <button className="primary" disabled={busy || !group.items.length} onClick={() => void action(async () => {
          review(await api('/api/groups/' + group.id + '/review', 'POST', { version: group.version }))
          setGroup(await api('/api/groups/' + group.id))
        })}>Review group order</button>}
        {group.host && group.status === 'reviewing' && <p>Continue in your checkout cart. Clear that review to reopen group editing.</p>}
      </div>
      {group.status === 'open' && <div className="group-card">
        <h3>Add from the menu</h3>{!menu.length && <p>No open menu items match your profile.</p>}
        {menu.map(dish => <div className="group-line" key={dish.id}><span>{dish.name}</span><b>{rupees(dish.pricePaise)}</b>
          <button className="secondary" disabled={busy} aria-label={'Add ' + dish.name + ' to group'} onClick={() => update(dish.id, (group.items.find(item => item.id === dish.id)?.mine ?? 0) + 1)}>Add</button></div>)}
        {(more || page > 1) && <div className="pagination"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page}</span><button disabled={!more} onClick={() => setPage(page + 1)}>Next</button></div>}
      </div>}
    </>}
    {list.length > 0 && <div className="group-card"><h3>Your groups</h3>{list.map(item => <button className="text-button" key={item.id} onClick={() => open(item.id)}>{item.restaurant}{item.placed ? ' · placed' : ''}</button>)}</div>}
  </section>
}
