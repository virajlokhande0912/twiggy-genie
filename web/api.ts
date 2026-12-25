export async function api<T>(path: string, method = 'GET', payload?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method, headers: payload === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload), signal,
  })
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}))
    throw new Error(failure.error?.message ?? 'The request could not be completed.')
  }
  return response.status === 204 ? undefined as T : response.json()
}
export async function stream(path: string, payload: unknown, onEvent: (name: string, data: unknown) => void, signal?: AbortSignal) {
  const response = await fetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(65_000)]) : AbortSignal.timeout(65_000),
  })
  if (!response.ok || !response.body) {
    const failure = await response.json().catch(() => ({}))
    throw new Error(failure.error?.message ?? 'Genie could not connect.')
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffered = ''
  let finished = false
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      buffered += chunk.value
      const frames = buffered.split('\n\n')
      buffered = frames.pop() ?? ''
      for (const frame of frames) {
        const [event, data] = frame.split('\n')
        if (event?.startsWith('event: ') && data?.startsWith('data: ')) {
          const name = event.slice(7)
          if (name === 'done') finished = true
          onEvent(name, JSON.parse(data.slice(6)))
        }
      }
    }
    if (!finished) throw new Error('The connection ended before Genie finished. Your saved conversation and cart will reload.')
  } finally {
    reader.releaseLock()
  }
}
export const rupees = (paise: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: paise % 100 ? 2 : 0,
}).format(paise / 100)
