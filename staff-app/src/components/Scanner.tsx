import { CameraOff, Keyboard } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, Input } from './ui'

interface Detector { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
type Read = (v: HTMLVideoElement) => Promise<string | null>
/** Android reads QR codes by itself. Other phones, iPhones among them, use a small library that loads only then. */
async function reader(): Promise<Read> {
  const B = (window as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats: () => Promise<string[]> } }).BarcodeDetector
  if (B && (await B.getSupportedFormats().catch(() => [] as string[])).includes('qr_code')) { const d = new B({ formats: ['qr_code'] }); return async (v) => (await d.detect(v))[0]?.rawValue ?? null }
  const jsQR = (await import('jsqr')).default, canvas = document.createElement('canvas'), c = canvas.getContext('2d', { willReadFrequently: true })!
  return async (v) => {
    const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight))
    canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale)
    c.drawImage(v, 0, 0, canvas.width, canvas.height)
    return jsQR(c.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' })?.data || null
  }
}
const why = (e: unknown) => {
  if (!navigator.mediaDevices) return 'The camera works only on a secure (https) address. Type the code instead.'
  const name = (e as Error).name
  return name === 'NotAllowedError' ? 'The camera is blocked. Allow it for this site in the settings of your browser, or type the code.' : name === 'NotFoundError' ? 'This device has no camera. Type the code instead.' : 'The camera did not start. Type the code instead.'
}
/** The camera with a field below it. The same label is not read again until another one was, or three seconds have passed. */
export function Scanner({ label, onCode }: { label: string; onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null), send = useRef(onCode), [problem, setProblem] = useState(''), [typed, setTyped] = useState(''), [typing, setTyping] = useState(false)
  useEffect(() => { send.current = onCode })
  useEffect(() => {
    let stop = false, stream: MediaStream | undefined, timer = 0, last = '', at = 0
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } })
        const v = video.current
        if (stop || !v) { stream.getTracks().forEach((t) => t.stop()); return }
        v.srcObject = stream; await v.play()
        const read = await reader()
        const look = async () => {
          if (stop) return
          const code = v.readyState >= 2 && document.visibilityState === 'visible' ? (await read(v).catch(() => null))?.trim() : null
          if (stop) return
          if (code) { if (code !== last || Date.now() - at > 3000) { navigator.vibrate?.(60); send.current(code) } last = code; at = Date.now() }
          timer = window.setTimeout(look, 180)
        }
        void look()
      } catch (e) { if (!stop) setProblem(why(e)) }
    })()
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()) }
  }, [])
  const enter = (e: FormEvent) => { e.preventDefault(); if (typed.trim()) { onCode(typed.trim().toUpperCase()); setTyped('') } }
  return (
    <div className="space-y-3">
      {problem ? <div className="flex items-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-line"><CameraOff className="size-6 shrink-0 text-ink-mute" aria-hidden /><p>{problem}</p></div> : (
        <div className="relative aspect-[4/3] max-h-[46dvh] w-full overflow-hidden rounded-2xl bg-brand-950">
          <video ref={video} muted playsInline className="size-full object-cover" aria-label="Camera" />
          <span aria-hidden className="absolute top-1/2 left-1/2 aspect-square h-3/5 -translate-1/2 rounded-3xl border-4 border-emerald-400" />
          <p className="absolute inset-x-0 bottom-3 text-center text-sm font-semibold text-white [text-shadow:0_1px_4px_#000]">{label}</p>
        </div>
      )}
      {typing || problem ? <form onSubmit={enter} className="flex items-end gap-2"><div className="flex-1"><Input label="Code on the label" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="G-1042-01" value={typed} onValue={setTyped} /></div><Button type="submit" disabled={!typed.trim()}>Find</Button></form> : <Button look="quiet" icon={Keyboard} className="w-full" onClick={() => setTyping(true)}>Type the code instead</Button>}
    </div>
  )
}
