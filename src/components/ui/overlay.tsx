import clsx from 'clsx'
import { AlertTriangle, CheckCircle2, X } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useSaving } from '@/hooks/useData'
import { RuleError } from '@/services/store'
import { Button, Field, IconButton, Textarea } from './primitives'

function useOverlay(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const node = ref.current!
    const first = node.querySelector<HTMLElement>('[data-autofocus], input:not([disabled]), select:not([disabled]), textarea:not([disabled])')
    ;(first ?? node).focus()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      const open = document.querySelectorAll('[data-overlay]')
      if (open[open.length - 1] !== node) return
      if (e.key === 'Escape') { e.stopPropagation(); close.current() }
      if (e.key !== 'Tab') return
      const list = [...node.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]')]
      if (!list.length) return
      const edge = e.shiftKey ? list[0] : list[list.length - 1]
      if (document.activeElement === edge || !node.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? list[list.length - 1] : list[0]).focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; previous?.focus?.() }
  }, [])
  return ref
}

interface PanelProps { title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' }
function Head({ id, title, subtitle, onClose }: { id: string } & Pick<PanelProps, 'title' | 'subtitle' | 'onClose'>) {
  return <header className="flex items-start justify-between gap-4 border-b px-4 py-3.5 sm:px-5"><div className="min-w-0"><h2 id={id} className="text-base font-semibold">{title}</h2>{subtitle && <div className="mt-0.5 text-[13px] text-ink-mute">{subtitle}</div>}</div><IconButton icon={X} label="Close" onClick={onClose} className="-mt-1 -mr-2" /></header>
}
export function Modal({ title, subtitle, onClose, children, footer, size = 'md' }: PanelProps) {
  const ref = useOverlay(onClose)
  const id = useId()
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-brand-950/35 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} data-overlay role="dialog" aria-modal aria-labelledby={id} tabIndex={-1} className={clsx('anim-rise flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-white shadow-pop outline-none sm:rounded-2xl', { sm: 'sm:max-w-md', md: 'sm:max-w-2xl', lg: 'sm:max-w-4xl' }[size])}>
        <Head {...{ id, title, subtitle, onClose }} />
        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t px-4 py-3 sm:px-5">{footer}</footer>}
      </div>
    </div>, document.body)
}
export function Drawer({ title, subtitle, onClose, children, footer, size = 'md' }: PanelProps) {
  const ref = useOverlay(onClose)
  const id = useId()
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end bg-brand-950/35" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} data-overlay role="dialog" aria-modal aria-labelledby={id} tabIndex={-1} className={clsx('anim-slide flex h-dvh w-full flex-col bg-white shadow-pop outline-none', { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' }[size])}>
        <Head {...{ id, title, subtitle, onClose }} />
        <div className="scroll-slim min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t px-4 py-3 sm:px-5">{footer}</footer>}
      </div>
    </div>, document.body)
}

/* ---------- Toasts and confirmation ---------- */
interface Toast { id: number; tone: 'success' | 'error'; text: string }
interface ConfirmOptions { title: string; body?: ReactNode; confirmLabel: string; danger?: boolean; reason?: 'required' | 'optional'; reasonLabel?: string }
interface Feedback {
  toast: (text: string, tone?: Toast['tone']) => void
  confirm: (o: ConfirmOptions) => Promise<{ ok: boolean; reason: string }>
  /** Runs an action, reports why it was refused, and tells whether it worked. A second click waits for the first. */
  attempt: (action: () => unknown, success?: string) => Promise<boolean>
}
const FeedbackContext = createContext<Feedback | null>(null)
export const useFeedback = () => useContext(FeedbackContext)!

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (v: { ok: boolean; reason: string }) => void }) | null>(null)
  const seq = useRef(0), running = useRef(false), saving = useSaving()
  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id))
  const toast = useCallback<Feedback['toast']>((text, tone = 'success') => {
    const id = ++seq.current
    setToasts((t) => [...t.slice(-2), { id, tone, text }])
    setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 4000)
  }, [])
  const confirm = useCallback<Feedback['confirm']>((o) => new Promise((resolve) => setPending({ ...o, resolve })), [])
  const attempt = useCallback<Feedback['attempt']>(async (action, success) => {
    if (running.current) return false
    running.current = true
    try { await action(); if (success) toast(success); return true } catch (e) {
      if (!(e instanceof RuleError)) throw e
      toast(e.message, 'error'); return false
    } finally { running.current = false }
  }, [toast])
  const value = useMemo(() => ({ toast, confirm, attempt }), [toast, confirm, attempt])
  return (
    <FeedbackContext.Provider value={value}>
      {children}
      {saving && <div role="progressbar" aria-label="Saving" className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-1 animate-pulse bg-brand-500" />}
      {pending && <ConfirmDialog options={pending} onDone={(v) => { pending.resolve(v); setPending(null) }} />}
      {createPortal(
        <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col items-end gap-2 sm:left-auto sm:w-96">
          {toasts.map((t) => (
            <div key={t.id} className="anim-rise pointer-events-auto flex w-full items-start gap-2.5 rounded-xl border bg-white px-3.5 py-3 shadow-pop">
              {t.tone === 'success' ? <CheckCircle2 className="mt-px size-[18px] shrink-0 text-emerald-600" aria-label="Done" /> : <AlertTriangle className="mt-px size-[18px] shrink-0 text-red-600" aria-label="Not done" />}
              <p className="flex-1">{t.text}</p><button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="text-ink-mute hover:text-ink"><X className="size-4" /></button>
            </div>
          ))}
        </div>, document.body)}
    </FeedbackContext.Provider>
  )
}
function ConfirmDialog({ options: o, onDone }: { options: ConfirmOptions; onDone: (v: { ok: boolean; reason: string }) => void }) {
  const [reason, setReason] = useState('')
  const id = useId()
  return (
    <Modal size="sm" title={o.title} onClose={() => onDone({ ok: false, reason: '' })} footer={<><Button onClick={() => onDone({ ok: false, reason: '' })}>Cancel</Button><Button variant={o.danger ? 'danger' : 'primary'} disabled={o.reason === 'required' && !reason.trim()} onClick={() => onDone({ ok: true, reason })}>{o.confirmLabel}</Button></>}>
      {o.body && <div className="text-ink-soft">{o.body}</div>}
      {o.reason && <Field htmlFor={id} className="mt-4" label={o.reasonLabel ?? 'Reason'} required={o.reason === 'required'}><Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
    </Modal>
  )
}

export function Menu({ trigger, children, align = 'right', width = 'w-60', label }: { trigger: (p: { open: boolean; toggle: () => void }) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; width?: string; label: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', out); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', key) }
  }, [open])
  return <div ref={ref} className="relative">{trigger({ open, toggle: () => setOpen(!open) })}{open && <div aria-label={label} className={clsx('anim-rise absolute top-full z-40 mt-1.5 max-w-[calc(100vw-1.5rem)] rounded-xl border bg-white p-1.5 shadow-pop', width, align === 'right' ? 'right-0' : 'left-0')}>{children(() => setOpen(false))}</div>}</div>
}
export function MenuItem({ children, onClick, selected }: { children: ReactNode; onClick: () => void; selected?: boolean }) {
  return <button type="button" onClick={onClick} className={clsx('flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-brand-50', selected && 'bg-brand-50 font-medium text-brand-800')}>{children}</button>
}
