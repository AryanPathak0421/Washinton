import { useRef } from 'react'
/** One real field under six boxes, so that pasting and the phone's own suggestion work. */
export function Otp({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <div className="group relative" onClick={() => ref.current?.focus()}>
      <input ref={ref} autoFocus aria-label={label} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} className="absolute inset-0 z-10 w-full cursor-pointer rounded-xl opacity-0" />
      <div className="grid grid-cols-6 gap-2" aria-hidden>{Array.from({ length: 6 }, (_, i) => <span key={i} className={`tnum grid h-14 place-items-center rounded-xl border bg-white text-2xl font-bold ${i === Math.min(value.length, 5) ? 'border-line-strong group-focus-within:border-brand-500 group-focus-within:ring-3 group-focus-within:ring-brand-200' : 'border-line-strong'}`}>{value[i] ?? ''}</span>)}</div>
    </div>
  )
}
