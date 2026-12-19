import clsx from 'clsx'
import { AlertTriangle, CheckCircle2, Info, Loader2, type LucideIcon } from 'lucide-react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { Link } from 'react-router-dom'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const buttonStyles: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 border-brand-700 hover:border-brand-800',
  secondary: 'bg-white text-ink hover:bg-brand-50 border-line-strong',
  ghost: 'bg-transparent text-ink-soft hover:bg-brand-50 hover:text-ink border-transparent',
  danger: 'bg-white text-red-700 hover:bg-red-50 border-red-200',
}
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; icon?: LucideIcon; size?: 'sm' | 'md'; to?: string }
export function Button({ variant = 'secondary', icon: Icon, size = 'md', className, children, to, type = 'button', ...rest }: ButtonProps) {
  const cls = clsx('inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45', size === 'sm' ? 'min-h-8 px-2.5 text-[13px]' : 'min-h-10 px-3.5 md:min-h-9', buttonStyles[variant], className)
  const body = <>{Icon && <Icon className="size-4 shrink-0" aria-hidden />}{children}</>
  if (to) return <Link to={to} className={cls}>{body}</Link>
  return <button type={type} className={cls} {...rest}>{body}</button>
}
export function IconButton({ icon: Icon, label, className, ...rest }: { icon: LucideIcon; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" aria-label={label} title={label} className={clsx('relative inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-brand-50 hover:text-ink disabled:opacity-40 md:size-9', className)} {...rest}><Icon className="size-[18px]" aria-hidden /></button>
}

const control = 'w-full min-h-10 md:min-h-9 rounded-lg border border-line-strong bg-white px-3 text-base md:text-sm text-ink placeholder:text-ink-mute/70 hover:border-brand-300 focus:border-brand-500 focus:outline-2 focus:outline-offset-0 focus:outline-brand-200 disabled:bg-canvas disabled:text-ink-mute aria-invalid:border-red-500'
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input className={clsx(control, className)} {...p} />
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} className={clsx(control, 'py-2', className)} {...p} />
export type Option = string | { value: string; label: string; disabled?: boolean }
export function Select({ className, options, placeholder, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { options: Option[]; placeholder?: string }) {
  return (
    <select className={clsx(control, 'appearance-none bg-[url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2716%27%20height=%2716%27%20fill=%27none%27%20stroke=%27%23647085%27%20stroke-width=%272%27%3E%3Cpath%20d=%27m4%206%204%204%204-4%27/%3E%3C/svg%3E")] bg-[position:right_0.6rem_center] bg-no-repeat pr-8', className)} {...p}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>))}
    </select>
  )
}
export function Checkbox({ label, className, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return <label className={clsx('flex min-h-8 cursor-pointer items-start gap-2.5 py-1.5 has-disabled:cursor-not-allowed has-disabled:opacity-55', className)}><input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-700" {...p} /><span className="min-w-0">{label}</span></label>
}
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className={clsx('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50', checked ? 'bg-brand-700' : 'bg-line-strong')}>
      <span className={clsx('size-[18px] rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[22px]' : 'translate-x-[3px]')} />
    </button>
  )
}
export function Field({ label, error, help, required, children, className, htmlFor }: { label: string; error?: string; help?: string; required?: boolean; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={clsx('min-w-0', className)}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-ink-soft">{label}{required && <span className="text-red-600" aria-hidden> *</span>}</label>
      {children}
      {error ? <p role="alert" className="mt-1 text-xs text-red-700">{error}</p> : help ? <p className="mt-1 text-xs text-ink-mute">{help}</p> : null}
    </div>
  )
}

export function Card({ title, description, actions, children, className, flush }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={clsx('min-w-0 rounded-xl border bg-white shadow-card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-4 pb-3 sm:px-5">
          <div className="min-w-0"><h2 className="text-[15px] font-semibold">{title}</h2>{description && <p className="mt-0.5 text-[13px] text-ink-mute">{description}</p>}</div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={clsx(!flush && 'px-4 pb-4 sm:px-5 sm:pb-5', !flush && !title && !actions && 'pt-4 sm:pt-5')}>{children}</div>
    </section>
  )
}

const noticeStyles = { info: ['border-brand-200 bg-brand-50 text-brand-900', Info], warning: ['border-amber-200 bg-amber-50 text-amber-950', AlertTriangle], success: ['border-emerald-200 bg-emerald-50 text-emerald-950', CheckCircle2], danger: ['border-red-200 bg-red-50 text-red-900', AlertTriangle] } as const
export function Notice({ tone = 'info', children, action, className }: { tone?: keyof typeof noticeStyles; children: ReactNode; action?: ReactNode; className?: string }) {
  const [style, Icon] = noticeStyles[tone]
  return <div className={clsx('flex flex-wrap items-start gap-x-3 gap-y-2 rounded-lg border px-3.5 py-2.5 text-[13px]', style, className)}><Icon className="mt-px size-4 shrink-0" aria-hidden /><div className="min-w-0 flex-1 basis-52">{children}</div>{action}</div>
}
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-col items-center gap-1.5 px-6 py-12 text-center"><p className="font-medium">{title}</p>{children && <p className="max-w-sm text-[13px] text-ink-mute">{children}</p>}{action && <div className="mt-3">{action}</div>}</div>
}
export function Progress({ value, max, tone = 'brand', label }: { value: number; max: number; tone?: 'brand' | 'good' | 'warn' | 'bad'; label: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  const bar = { brand: 'bg-brand-600', good: 'bg-emerald-600', warn: 'bg-amber-500', bad: 'bg-red-600' }[tone]
  return <div role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-full overflow-hidden rounded-full bg-line"><div className={clsx('h-full rounded-full', bar)} style={{ width: `${pct}%` }} /></div>
}
export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  return <span aria-hidden className={clsx('inline-flex shrink-0 items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-800', { sm: 'size-7 text-[11px]', md: 'size-8 text-xs', lg: 'size-12 text-base' }[size])}>{name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('')}</span>
}
export function DescriptionList({ items, columns = 2 }: { items: [string, ReactNode][]; columns?: 1 | 2 | 3 }) {
  return (
    <dl className={clsx('grid gap-x-6 gap-y-3.5', { 1: '', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 lg:grid-cols-3' }[columns])}>
      {items.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-ink-mute">{k}</dt><dd className="mt-0.5 font-medium break-words">{v === '' || v === null || v === undefined ? '—' : v}</dd></div>)}
    </dl>
  )
}
export interface TabItem { value: string; label: string; count?: number }
export function Tabs({ items, value, onChange, className }: { items: TabItem[]; value: string; onChange: (v: string) => void; className?: string }) {
  return (
    <div role="tablist" className={clsx('scroll-none flex gap-1 overflow-x-auto border-b', className)}>
      {items.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={t.value === value} onClick={() => onChange(t.value)} className={clsx('flex min-h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 font-medium transition-colors', t.value === value ? 'border-brand-700 text-brand-800' : 'border-transparent text-ink-mute hover:text-ink')}>
          {t.label}{t.count !== undefined && <span className={clsx('tnum rounded-full px-1.5 py-px text-[11px]', t.value === value ? 'bg-brand-100 text-brand-800' : 'bg-canvas text-ink-mute')}>{t.count}</span>}
        </button>
      ))}
    </div>
  )
}
export const Spinner = () => <div className="flex items-center justify-center gap-2 py-24 text-ink-mute" role="status"><Loader2 className="size-5 animate-spin" aria-hidden />Loading</div>
