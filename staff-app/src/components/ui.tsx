import clsx from 'clsx'
import { AlertCircle, ArrowLeft, CheckCircle2, ChevronRight, Info, Search as SearchIcon, X, type LucideIcon } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError } from '@/lib/api'

/* ---------- Buttons ---------- */
const looks = { primary: 'bg-brand-600 text-white shadow-card active:bg-brand-700', plain: 'border border-line-strong bg-white text-ink active:bg-canvas', danger: 'border border-red-200 bg-white text-red-700 active:bg-red-50', quiet: 'text-brand-600 active:bg-brand-50' }
interface ButtonProps { look?: keyof typeof looks; icon?: LucideIcon; to?: string; href?: string; busy?: boolean; disabled?: boolean; type?: 'button' | 'submit'; onClick?: () => void; className?: string; children: ReactNode }
export function Button({ look = 'primary', icon: Icon, to, href, busy, disabled, type = 'button', onClick, className, children }: ButtonProps) {
  const cls = clsx('inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-center font-semibold transition active:scale-[0.98] disabled:opacity-45', looks[look], className), inside = <>{Icon && <Icon className="size-5 shrink-0" aria-hidden />}{children}</>
  if (to) return <Link to={to} className={cls}>{inside}</Link>
  if (href) return <a href={href} className={cls} {...(href.startsWith('http') && { target: '_blank', rel: 'noopener noreferrer' })}>{inside}</a>
  return <button type={type} disabled={disabled || busy} aria-busy={busy} onClick={onClick} className={cls}>{inside}</button>
}

/* ---------- Page ---------- */
/** A screen with its title. `back` is where the arrow goes if the app was opened on this very screen. `hero` is the one thing to know here, on navy. */
export function Page({ title, back, action, hero, foot, children }: { title: string; back?: string; action?: ReactNode; hero?: ReactNode; foot?: ReactNode; children: ReactNode }) {
  const navigate = useNavigate()
  useEffect(() => { document.title = `${title} · Staff` }, [title])
  return (
    <>
      <header className={clsx('safe-top sticky top-0 z-20', hero ? 'bg-brand-900 text-white' : 'bg-canvas/95 backdrop-blur')}>
        <div className={clsx('flex min-h-15 items-center gap-1 pr-4', back ? 'pl-1.5' : 'pl-5')}>
          {back && <button type="button" aria-label="Back" onClick={() => ((window.history.state as { idx?: number } | null)?.idx ? navigate(-1) : navigate(back, { replace: true }))} className={clsx('grid size-11 place-items-center rounded-full', hero ? 'active:bg-white/15' : 'active:bg-line')}><ArrowLeft className="size-5.5" aria-hidden /></button>}
          <h1 className={clsx('min-w-0 flex-1 truncate font-bold tracking-tight', back ? 'text-lg' : 'text-2xl')}>{title}</h1>{action}
        </div>
      </header>
      {hero && <div className="-mt-px rounded-b-[1.75rem] bg-brand-900 px-5 pt-1 pb-5 text-white">{hero}</div>}
      <div className={clsx('space-y-4 px-5', hero ? 'pt-5' : 'pt-1', foot ? 'pb-28' : 'pb-8')}>{children}</div>
      {foot && <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 mx-auto frame rounded-t-3xl bg-white shadow-[0_-8px_24px_-12px_rgb(12_32_62/0.25)]"><div className="flex gap-3 px-5 py-3 *:flex-1">{foot}</div></div>}
    </>
  )
}
export const Card = ({ title, action, className, children }: { title?: string; action?: ReactNode; className?: string; children: ReactNode }) => (
  <section className={clsx('rounded-2xl bg-white p-4 shadow-card', className)}>{title && <div className="mb-3 flex items-center justify-between gap-3"><h2 className="font-bold">{title}</h2>{action}</div>}{children}</section>
)
export function Row({ icon: Icon, title, note, end, to, onClick }: { icon?: LucideIcon; title: ReactNode; note?: ReactNode; end?: ReactNode; to?: string; onClick?: () => void }) {
  const inside = <>{Icon && <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600"><Icon className="size-5" aria-hidden /></span>}<span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span>{note && <span className="block text-sm text-ink-mute">{note}</span>}</span>{end}{(to || onClick) && <ChevronRight className="size-5 shrink-0 text-ink-mute" aria-hidden />}</>, cls = 'flex w-full items-center gap-3 px-4 py-3.5 text-left'
  return <li>{to ? <Link to={to} className={clsx(cls, 'active:bg-canvas')}>{inside}</Link> : onClick ? <button type="button" onClick={onClick} className={clsx(cls, 'active:bg-canvas')}>{inside}</button> : <div className={cls}>{inside}</div>}</li>
}
export const Rows = ({ children }: { children: ReactNode }) => <ul className="divide-y overflow-hidden rounded-2xl bg-white shadow-card">{children}</ul>
export const Fact = ({ label, strong, children }: { label: string; strong?: boolean; children: ReactNode }) => <div className={clsx('flex justify-between gap-4', strong && 'text-lg font-bold')}><dt className={strong ? '' : 'text-ink-mute'}>{label}</dt><dd className="tnum text-right">{children}</dd></div>

export type Tone = 'blue' | 'green' | 'amber' | 'red' | 'grey'
const tones: Record<Tone, string> = { blue: 'bg-brand-50 text-brand-700', green: 'bg-emerald-50 text-emerald-800', amber: 'bg-amber-100 text-amber-900', red: 'bg-red-50 text-red-700', grey: 'bg-slate-100 text-slate-700' }
export const Badge = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={clsx('inline-block rounded-md px-2 py-0.5 text-[13px] font-semibold', tones[tone])}>{children}</span>
export function Notice({ tone = 'blue', children, action }: { tone?: 'blue' | 'green' | 'amber' | 'red'; children: ReactNode; action?: ReactNode }) {
  const Icon = tone === 'green' ? CheckCircle2 : tone === 'blue' ? Info : AlertCircle
  return <div role={tone === 'red' ? 'alert' : undefined} className={clsx('flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm', tone === 'blue' ? 'bg-brand-100 text-brand-900' : tone === 'green' ? 'bg-emerald-100 text-emerald-950' : tones[tone])}><Icon className="mt-px size-4.5 shrink-0" aria-hidden /><div className="min-w-0 flex-1">{children}{action && <div className="mt-2">{action}</div>}</div></div>
}
export function Empty({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-col items-center px-6 py-14 text-center"><span className="mb-5 grid size-20 rotate-[-5deg] place-items-center rounded-3xl bg-white text-brand-600 shadow-card"><Icon className="size-9" strokeWidth={1.75} aria-hidden /></span><h2 className="text-lg font-bold">{title}</h2>{children && <p className="mt-1 max-w-72 text-ink-soft">{children}</p>}{action && <div className="mt-5">{action}</div>}</div>
}
/** What stands in for data that is not here yet, or could not come. */
export function Loading({ error, retry, rows = 3 }: { error?: Error; retry: () => void; rows?: number }) {
  if (error) return <Empty icon={AlertCircle} title="This could not load" action={<Button look="plain" onClick={retry}>Try again</Button>}>{error.message}</Empty>
  return <div role="status" aria-label="Loading" className="space-y-3">{Array.from({ length: rows }, (_, i) => <div key={i} className="anim-shimmer h-24 rounded-2xl bg-line" />)}</div>
}

/* ---------- Form ---------- */
const box = 'w-full rounded-xl border border-line-strong bg-white px-3.5 focus:border-brand-500 focus:outline-2 focus:outline-offset-0 focus:outline-brand-200 aria-invalid:border-red-500 disabled:border-line disabled:bg-transparent disabled:text-ink-soft'
interface Common { label: string; help?: ReactNode; error?: string }
function Labelled({ label, help, error, id, children }: Common & { id: string; children: ReactNode }) {
  return <div><label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>{children}{(error || help) && <p id={`${id}-help`} className={clsx('mt-1.5 text-sm', error ? 'text-red-700' : 'text-ink-mute')}>{error || help}</p>}</div>
}
export function Input({ label, help, error, onValue, prefix, ...rest }: Common & { onValue: (v: string) => void; prefix?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return <Labelled label={label} help={help} error={error} id={id}><div className="relative">{prefix && <span className="absolute inset-y-0 left-3.5 flex items-center text-base text-ink-soft">{prefix}</span>}<input id={id} aria-invalid={!!error} aria-describedby={error || help ? `${id}-help` : undefined} onChange={(e) => onValue(e.target.value)} className={clsx(box, 'h-12', prefix && 'pl-13')} {...rest} /></div></Labelled>
}
export function TextArea({ label, help, error, onValue, ...rest }: Common & { onValue: (v: string) => void } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId()
  return <Labelled label={label} help={help} error={error} id={id}><textarea id={id} rows={3} aria-invalid={!!error} onChange={(e) => onValue(e.target.value)} className={clsx(box, 'py-3')} {...rest} /></Labelled>
}
export function Select({ label, help, error, onValue, options, empty = 'Choose', value, disabled }: Common & { onValue: (v: string) => void; options: (string | { value: string; label: string; off?: boolean })[]; empty?: string; value: string; disabled?: boolean }) {
  const id = useId()
  return <Labelled label={label} help={help} error={error} id={id}><select id={id} value={value} disabled={disabled} aria-invalid={!!error} onChange={(e) => onValue(e.target.value)} className={clsx(box, 'h-12')}><option value="">{empty}</option>{options.map((o) => (typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.value} value={o.value} disabled={o.off}>{o.label}</option>))}</select></Labelled>
}
export function Search({ label, value, onValue, autoFocus }: { label: string; value: string; onValue: (v: string) => void; autoFocus?: boolean }) {
  return <div className="relative"><SearchIcon className="pointer-events-none absolute top-3.5 left-3.5 size-5 text-ink-mute" aria-hidden /><input type="search" autoFocus={autoFocus} aria-label={label} placeholder={label} autoComplete="off" value={value} onChange={(e) => onValue(e.target.value)} className={clsx(box, 'h-12 !rounded-full pl-11')} /></div>
}
export const Tick = ({ checked, onValue, label, note }: { checked: boolean; onValue: (v: boolean) => void; label: string; note?: string }) => (
  <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" checked={checked} onChange={(e) => onValue(e.target.checked)} className="mt-0.5 size-5.5 shrink-0 accent-brand-600" /><span><span className="block font-medium">{label}</span>{note && <span className="block text-sm text-ink-mute">{note}</span>}</span></label>
)
/** One choice out of a few, as buttons. */
export function Choice<T extends string | number>({ label, options, value, onValue, className }: { label: string; options: { value: T; label: ReactNode; off?: boolean }[]; value: T | null; onValue: (v: T) => void; className?: string }) {
  return <div role="radiogroup" aria-label={label} className={clsx('flex gap-2', className?.includes('flex-col') && '*:rounded-2xl', className)}>{options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} disabled={o.off} onClick={() => onValue(o.value)} className={clsx('min-h-11 shrink-0 rounded-full border px-4 font-medium transition-colors disabled:text-ink-mute disabled:line-through disabled:opacity-50', o.value === value ? 'border-brand-600 bg-brand-600 text-white' : 'border-line-strong bg-white')}>{o.label}</button>)}</div>
}

/** Buttons in a row that slides sideways on a small phone. */
export const Tabs = <T extends string>(p: { label: string; options: { value: T; label: ReactNode }[]; value: T; onValue: (v: T) => void }) => <Choice {...p} className="scroll-none -mx-5 overflow-x-auto px-5 pb-1" />
/** Asks once more before something that cannot be taken back. */
export function Confirm({ title, children, yes, danger, onClose, run }: { title: string; children?: ReactNode; yes: string; danger?: boolean; onClose: () => void; run: () => Promise<boolean> }) {
  const { busy } = useFeedback()
  return <Sheet title={title} onClose={onClose}>{children && <div className="mb-5 text-ink-soft">{children}</div>}<div className="flex gap-3 *:flex-1"><Button look="plain" onClick={onClose}>Go back</Button><Button look={danger ? 'danger' : 'primary'} busy={busy} onClick={async () => { if (await run()) onClose() }}>{yes}</Button></div></Sheet>
}
/** Asks for a reason in the person's own words. */
export function ReasonSheet({ title, label, help, yes, onClose, run }: { title: string; label: string; help?: ReactNode; yes: string; onClose: () => void; run: (reason: string) => Promise<boolean> }) {
  const [text, setText] = useState(''), { busy } = useFeedback()
  return <Sheet title={title} onClose={onClose}><div className="space-y-5">{help && <p className="text-ink-soft">{help}</p>}<TextArea label={label} value={text} onValue={setText} maxLength={500} /><div className="flex gap-3 *:flex-1"><Button look="plain" onClick={onClose}>Go back</Button><Button look="danger" busy={busy} disabled={!text.trim()} onClick={async () => { if (await run(text.trim())) onClose() }}>{yes}</Button></div></div></Sheet>
}

/* ---------- Sheet and messages ---------- */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => { if (e.target === ref.current) onClose() }} className="anim-rise safe-bottom m-0 mx-auto mt-auto max-h-[88dvh] w-full frame overflow-y-auto rounded-t-3xl bg-white p-0 text-ink backdrop:bg-brand-950/55">
      <div className="px-5 pt-3 pb-5"><span className="mx-auto mb-3 block h-1 w-10 rounded-full bg-line-strong" aria-hidden /><div className="mb-3 flex items-start justify-between gap-3"><h2 id={id} className="text-xl font-bold tracking-tight">{title}</h2><button type="button" aria-label="Close" onClick={onClose} className="-mt-1.5 -mr-2 grid size-11 shrink-0 place-items-center rounded-full active:bg-canvas"><X className="size-5" aria-hidden /></button></div>{children}</div>
    </dialog>
  )
}
interface Feedback { say: (text: string, bad?: boolean) => void; attempt: (work: () => Promise<unknown>, done?: string) => Promise<boolean>; busy: boolean }
const FeedbackContext = createContext<Feedback | null>(null)
export const useFeedback = () => useContext(FeedbackContext)!
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<{ text: string; bad?: boolean; id: number } | null>(null), [busy, setBusy] = useState(false), running = useRef(false), box = useRef<HTMLDivElement>(null)
  const say = useCallback((text: string, bad?: boolean) => setMessage({ text, bad, id: Date.now() }), [])
  useEffect(() => { if (!message) return; const t = setTimeout(() => setMessage(null), message.bad ? 7000 : 3500); return () => clearTimeout(t) }, [message])
  // A popover is drawn above an open sheet, too.
  useEffect(() => { const b = box.current; if (!b?.showPopover) return; if (b.matches(':popover-open')) b.hidePopover(); if (message) b.showPopover() }, [message])
  /** Runs a change and tells how it went. A second tap waits for the first. */
  const attempt = useCallback(async (work: () => Promise<unknown>, done?: string) => {
    if (running.current) return false
    running.current = true; setBusy(true)
    try { await work(); if (done) say(done); return true } catch (e) { if (!(e instanceof ApiError)) console.error(e); say(e instanceof ApiError ? e.message : 'Something went wrong. Try again.', true); return false } finally { running.current = false; setBusy(false) }
  }, [say])
  const value = useMemo(() => ({ say, attempt, busy }), [say, attempt, busy])
  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div ref={box} popover="manual" role="status" className="fixed inset-auto top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 m-0 w-[min(100%-2rem,26rem)] -translate-x-1/2 bg-transparent p-0">
        {message && <div className={clsx('anim-fade flex items-start gap-2.5 rounded-2xl px-4 py-3 font-medium shadow-xl', message.bad ? 'bg-red-700 text-white' : 'bg-white text-ink ring-1 ring-line')}>{message.bad ? <AlertCircle className="mt-0.5 size-5 shrink-0" aria-hidden /> : <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />}<p>{message.text}</p></div>}
      </div>
    </FeedbackContext.Provider>
  )
}
