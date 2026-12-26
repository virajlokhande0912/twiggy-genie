import { useEffect, useRef, type ReactNode } from 'react'
import type { Order } from '../server/commerce.js'

const labels = {
  PREPARATION_COMPLETE: 'Your food is ready',
  OUT_FOR_DELIVERY: 'Your order is out for delivery',
}
type Milestone = Order['milestones'][number]
export type OrderNotice = Milestone & { orderId: string; key: string; label: string; restaurant: string }

export function orderNotices(orders: Order[]): OrderNotice[] {
  return orders.flatMap(order => (order.milestones ?? []).map(step => ({
    ...step, orderId: order.id, key: order.id + ':' + step.kind,
    label: labels[step.kind], restaurant: order.cart.restaurant?.name ?? 'Simulated delivery',
  }))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

export function WorkspaceIcon({ kind }: { kind: 'notifications' | 'cart' | 'shield' }) {
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor"
    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'notifications' ? <><path d="M6 9a6 6 0 0 1 12 0v4l2 3H4l2-3z" /><path d="M10 20a2 2 0 0 0 4 0" /></>
      : kind === 'cart' ? <><path d="M2 3h3l3 12h10l3-8H6" /><circle cx="9" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></>
        : <><path d="M12 22c-5-3-8-6-8-11V5l8-3 8 3v6c0 5-3 8-8 11Z" /><path d="m9 12 2 2 4-4" /></>}
  </svg>
}

export function WorkspacePanel({ title, kind, close, children }: {
  title: string; kind: 'notifications' | 'cart'; close: () => void; children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const panel = dialog.current
    panel?.showModal()
    return () => panel?.close()
  }, [])
  return <dialog className="workspace-panel" ref={dialog} aria-labelledby="workspace-panel-title" onClose={close}>
    <header className="panel-title"><span className="icon-box"><WorkspaceIcon kind={kind} /></span>
      <h2 id="workspace-panel-title">{title}</h2>
      <button className="icon" aria-label={`Close ${kind}`} onClick={() => dialog.current?.close()}>×</button>
    </header>
    {children}
  </dialog>
}
