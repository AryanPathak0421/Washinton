import { useState } from 'react'
import { Button, Choice, Sheet, useFeedback } from './ui'
/** Why a stop did not work out. The office reads it and arranges a new time. */
export function ReasonSheet({ title, reasons, onClose, send }: { title: string; reasons: string[]; onClose: () => void; send: (reason: string) => Promise<unknown> }) {
  const [pick, setPick] = useState<string | null>(null), { attempt, busy } = useFeedback()
  return (
    <Sheet title={title} onClose={onClose}><div className="space-y-5">
      <Choice label="Reason" className="flex-col *:min-h-13 *:text-left" options={reasons.map((r) => ({ value: r, label: r }))} value={pick} onValue={setPick} />
      <div className="flex gap-3 *:flex-1"><Button look="plain" onClick={onClose}>Go back</Button><Button look="danger" busy={busy} disabled={!pick} onClick={async () => { if (await attempt(() => send(pick!), 'Saved. The office arranges a new time.')) onClose() }}>Save</Button></div>
    </div></Sheet>
  )
}
