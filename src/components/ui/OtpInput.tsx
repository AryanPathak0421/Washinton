import { useRef } from 'react'
export function OtpInput({ value, onChange, label, length = 6 }: { value: string; onChange: (v: string) => void; label: string; length?: number }) {
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const focus = (i: number) => refs.current[Math.max(0, Math.min(length - 1, i))]?.focus()
  return (
    <div role="group" aria-label={label} className="flex gap-2">
      {Array.from({ length }, (_, i) => (
        <input key={i} ref={(el) => { refs.current[i] = el }} inputMode="numeric" autoComplete={i ? 'off' : 'one-time-code'} aria-label={`Digit ${i + 1}`} value={value[i] ?? ''}
          onFocus={(e) => e.target.select()}
          onChange={(e) => { const d = e.target.value.replace(/\D/g, ''); const next = (value.slice(0, i) + d + value.slice(i + 1)).slice(0, length); onChange(next); if (d) focus(i + d.length) }}
          onKeyDown={(e) => { if (e.key === 'Backspace' && !value[i]) { e.preventDefault(); onChange(value.slice(0, Math.max(0, i - 1))); focus(i - 1) } if (e.key === 'ArrowLeft') focus(i - 1); if (e.key === 'ArrowRight') focus(i + 1) }}
          className="tnum h-12 w-full max-w-12 min-w-0 rounded-lg border border-line-strong text-center text-lg font-semibold focus:border-brand-500 focus:outline-2 focus:outline-offset-0 focus:outline-brand-200" />
      ))}
    </div>
  )
}
