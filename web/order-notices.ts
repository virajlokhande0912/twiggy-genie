import { useCallback, useEffect, useRef, useState } from 'react'
import type { Order } from '../server/commerce.js'

const statusLabels: Record<Order['status'], string> = {
  PLACED: 'Order placed', ACCEPTED: 'Restaurant accepted your order', PREPARING: 'Your order is being prepared',
  OUT_FOR_DELIVERY: 'Your order is out for delivery', DELIVERED: 'Your order was delivered', CANCELLED: 'Order cancelled',
}

export function useOrderNotices(profileId: string | undefined) {
  const seen = useRef(new Set<string>())
  const initial = useRef(true)
  const [notices, setNotices] = useState<{ key: string; label: string; info: string }[]>([])
  useEffect(() => { seen.current.clear(); initial.current = true; setNotices([]) }, [profileId])
  const observe = useCallback((orders: Order[], snapshot = false) => {
    const silent = snapshot && initial.current
    if (snapshot) initial.current = false
    const next = orders.flatMap(order => order.timeline.flatMap(step => {
      const key = order.id + ':' + step.status
      if (seen.current.has(key)) return []
      seen.current.add(key)
      return silent ? [] : [{
        key, label: statusLabels[step.status], info: order.cart.restaurant?.name ?? 'Simulated delivery',
        at: Date.parse(step.at),
      }]
    })).sort((a, b) => b.at - a.at)
    if (next.length) setNotices(current => [...next, ...current].slice(0, 8))
  }, [])
  return { notices, observe, dismiss: (key: string) => setNotices(current => current.filter(notice => notice.key !== key)) }
}
