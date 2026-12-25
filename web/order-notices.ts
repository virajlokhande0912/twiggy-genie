import { useCallback, useEffect, useRef, useState } from 'react'
import type { Order } from '../server/commerce.js'

const labels = {
  PREPARATION_COMPLETE: 'Your food is ready',
  OUT_FOR_DELIVERY: 'Your order is out for delivery',
}
type Notice = { key: string; label: string; info: string; at: number }

export function useOrderNotices(profileId: string | undefined) {
  const seen = useRef(new Set<string>())
  const initialized = useRef(false)
  const [notices, setNotices] = useState<Notice[]>([])
  const storageKey = profileId ? 'twiggy.order-milestones.' + profileId : undefined
  useEffect(() => { seen.current.clear(); initialized.current = false; setNotices([]) }, [storageKey])
  const observe = useCallback((orders: Order[], snapshot = false) => {
    if (!storageKey) return
    let stored: string[] | null = null
    try {
      const value = localStorage.getItem(storageKey)
      if (value) stored = JSON.parse(value)
    } catch { /* The in-memory ledger still handles SSE reconnects. */ }
    for (const key of stored ?? []) seen.current.add(key)
    const silent = snapshot && !initialized.current && stored === null
    if (snapshot) initialized.current = true
    const next = orders.flatMap(order => (order.milestones ?? []).flatMap(step => {
      const key = order.id + ':' + step.kind
      if (seen.current.has(key)) return []
      seen.current.add(key)
      return silent ? [] : [{
        key, label: labels[step.kind], info: order.cart.restaurant?.name ?? 'Simulated delivery',
        at: Date.parse(step.at),
      }]
    })).sort((a, b) => b.at - a.at)
    if (snapshot || next.length) {
      try { localStorage.setItem(storageKey, JSON.stringify([...seen.current].slice(-256))) } catch { /* Storage can be blocked. */ }
    }
    if (next.length) setNotices(current => [...next, ...current].slice(0, 8))
  }, [storageKey])
  return { notices, observe, dismiss: (key: string) => setNotices(current => current.filter(notice => notice.key !== key)) }
}
