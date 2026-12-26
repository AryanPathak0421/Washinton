import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Scanner } from '@/components/Scanner'
import { Loading, Notice, Page } from '@/components/ui'
import { call } from '@/lib/api'
import { useCan } from '@/lib/data'
import type { List } from '@/lib/types'

/** Finds whatever carries the code: a garment label, an order, a transfer, a bag or a wash batch. */
export function Scan() {
  const navigate = useNavigate(), can = useCan(), [state, setState] = useState<{ code: string; error?: string } | null>(null)
  const find = async (code: string) => {
    setState({ code })
    const places: [string, string, string][] = [['Garments', 'garments', 'garments'], ['Orders', 'orders', 'orders'], ['Transfers', 'transfers', 'transfers'], ['Production', 'batches', 'batches'], ['Pickups', 'pickups', 'pickups']]
    const first = code.startsWith('G-') ? 'garments' : code.startsWith('WB-') ? 'batches' : ''
    try {
      for (const [module, path, screen] of places.sort((a, b) => Number(b[1] === first) - Number(a[1] === first))) {
        if (!can(module)) continue
        const { rows } = await call<List<{ id: string; code: string | null; bag?: { code: string } | null }>>('GET', `/${path}?limit=20&q=${encodeURIComponent(code)}`)
        const hit = rows.find((r) => r.code?.toLowerCase() === code.toLowerCase() || r.bag?.code.toLowerCase() === code.toLowerCase())
        if (hit) return navigate(`/${screen}/${hit.id}`, { replace: true })
      }
      setState({ code, error: `Nothing here has the code ${code}. It may belong to another location.` })
    } catch (e) { setState({ code, error: (e as Error).message }) }
  }
  return (
    <Page title="Scan" back="/">
      <Scanner label="Hold the QR label inside the frame" onCode={(c) => { if (!state || state.error) void find(c) }} />
      {state && (state.error ? <Notice tone="red">{state.error}</Notice> : <div aria-live="polite"><p className="mb-2 text-ink-soft">Looking for {state.code}…</p><Loading rows={1} retry={() => {}} /></div>)}
      {!state && <p className="text-center text-sm text-ink-mute">Works with garment labels, and with order, transfer, bag and batch codes.</p>}
    </Page>
  )
}
