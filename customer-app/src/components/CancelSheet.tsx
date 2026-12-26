import { useState } from 'react'
import { Button, Choice, Sheet, TextArea, useFeedback } from './ui'
/** The server needs a reason. `send` returns what to tell the customer. */
export function CancelSheet({ title, note, reasons, button, optional, onClose, send }: { title: string; note: string; reasons: string[]; button: string; optional?: boolean; onClose: () => void; send: (reason: string) => Promise<string> }) {
  const [pick, setPick] = useState<string | null>(null), [text, setText] = useState(''), { attempt, say, busy } = useFeedback(), reason = [pick, text.trim()].filter(Boolean).join('. ')
  return (
    <Sheet title={title} onClose={onClose}><div className="space-y-4">
      <p className="text-ink-soft">{note}</p>
      <Choice label="Reason" className="flex-wrap" options={reasons.map((r) => ({ value: r, label: r }))} value={pick} onValue={setPick} />
      <TextArea label="Anything else (optional)" maxLength={300} value={text} onValue={setText} />
      <div className="flex gap-3 *:flex-1"><Button look="plain" onClick={onClose}>Go back</Button><Button look="danger" busy={busy} disabled={!optional && !reason} onClick={async () => { let done = ''; if (await attempt(async () => { done = await send(reason) })) { say(done); onClose() } }}>{button}</Button></div>
    </div></Sheet>
  )
}
