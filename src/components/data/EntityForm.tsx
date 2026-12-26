import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button, Checkbox, Field, Input, Notice, Select, Textarea, type Option } from '@/components/ui/primitives'
import { Drawer, Modal, useFeedback } from '@/components/ui/overlay'
import { RuleError } from '@/services/store'

// Values are keyed by field name; each field's own zod schema gives the runtime type.
export type FormValues = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
export interface FieldDef {
  name: string
  label: string
  type?: 'text' | 'password' | 'email' | 'tel' | 'number' | 'date' | 'time' | 'datetime-local' | 'textarea' | 'select' | 'multi' | 'checkbox'
  options?: Option[] | ((v: FormValues) => Option[])
  required?: boolean
  /** Extra zod rule, applied when the field has a value. */
  schema?: z.ZodType
  help?: string | ((v: FormValues) => string | undefined)
  placeholder?: string
  wide?: boolean
  show?: (v: FormValues) => boolean
  min?: number
  max?: number
  maxLength?: number
  step?: number
  disabled?: boolean
  autoComplete?: string
}

export const rules = {
  mobile: z.string().regex(/^(\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$/, 'Enter a 10-digit mobile number.'),
  pin: z.string().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code.'),
  email: z.email('Enter a valid email address.'),
  gstin: z.string().regex(/^(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])$/, 'Enter a valid 15-character GSTIN.'),
}

const isEmpty = (v: unknown) => v === '' || v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v)) || (Array.isArray(v) && !v.length)
/** One zod schema for the whole form. Hidden fields are skipped. */
export function buildSchema(fields: FieldDef[]) {
  return z.record(z.string(), z.any()).superRefine((v, ctx) => {
    for (const f of fields) {
      if (f.show && !f.show(v)) continue
      const value = v[f.name]
      const fail = (message: string) => ctx.addIssue({ code: 'custom', path: [f.name], message })
      if (isEmpty(value)) { if (f.required) fail(f.type === 'select' || f.type === 'multi' ? `Choose ${f.label.toLowerCase()}.` : `Enter ${f.label.toLowerCase()}.`); continue }
      if (f.type === 'number') {
        if (f.min !== undefined && value < f.min) { fail(`Must be ${f.min} or more.`); continue }
        if (f.max !== undefined && value > f.max) { fail(`Must be ${f.max} or less.`); continue }
      }
      const schema = f.schema ?? (f.type === 'email' ? rules.email : f.type === 'tel' ? rules.mobile : undefined)
      const result = schema?.safeParse(value)
      if (result && !result.success) fail(result.error.issues[0].message)
    }
  })
}

interface FormProps { fields: FieldDef[]; defaults?: FormValues; onSubmit: (v: FormValues) => unknown; onBusy?: (busy: boolean) => void; formId?: string; children?: ReactNode; /** Above the fields. It can read and set their values. */ top?: (v: FormValues, set: (patch: FormValues) => void) => ReactNode; onChangeValues?: (v: FormValues) => void; columns?: 1 | 2 }
export function EntityForm({ fields, defaults, onSubmit, onBusy, formId, children, top, onChangeValues, columns = 2 }: FormProps) {
  const uid = useId()
  const schema = useMemo(() => buildSchema(fields), [fields])
  const initial = useMemo(() => Object.fromEntries(fields.map((f) => [f.name, defaults?.[f.name] ?? (f.type === 'multi' ? [] : f.type === 'checkbox' ? false : '')])), []) // eslint-disable-line react-hooks/exhaustive-deps
  const { register, handleSubmit, watch, control, setValue, formState: { errors } } = useForm<FormValues>({ defaultValues: { ...defaults, ...initial }, resolver: zodResolver(schema) })
  const [failure, setFailure] = useState('')
  const values = watch(), now = JSON.stringify(values)
  useEffect(() => { onChangeValues?.(JSON.parse(now) as FormValues) }, [now]) // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false)
  const submit = handleSubmit(async (v) => {
    if (busy) return
    const mark = (on: boolean) => { setBusy(on); onBusy?.(on) }
    mark(true); setFailure('')
    try { await onSubmit(v) } catch (e) { if (e instanceof RuleError) setFailure(e.message); else throw e } finally { mark(false) }
  })
  return (
    <form id={formId} onSubmit={submit} noValidate className="space-y-4">
      {failure && <Notice tone="danger">{failure}</Notice>}
      {top?.(values, (patch) => { for (const [k, x] of Object.entries(patch)) setValue(k, x, { shouldValidate: !!errors[k] }) })}
      <div className={columns === 2 ? 'grid gap-4 sm:grid-cols-2' : 'grid gap-4'}>
        {fields.filter((f) => !f.show || f.show(values)).map((f) => {
          const id = `${uid}-${f.name}`
          const error = errors[f.name]?.message as string | undefined
          const help = typeof f.help === 'function' ? f.help(values) : f.help
          const options = typeof f.options === 'function' ? f.options(values) : (f.options ?? [])
          const wide = f.wide || f.type === 'textarea' || f.type === 'multi' ? 'sm:col-span-2' : undefined
          const common = { id, disabled: f.disabled, 'aria-invalid': !!error, placeholder: f.placeholder, autoComplete: f.autoComplete, ...(f.maxLength && { maxLength: f.maxLength }) }
          if (f.type === 'checkbox') return <div key={f.name} className={wide}><Checkbox label={<>{f.label}{help && <span className="block text-xs text-ink-mute">{help}</span>}</>} disabled={f.disabled} {...register(f.name)} />{error && <p className="text-xs text-red-700">{error}</p>}</div>
          return (
            <Field key={f.name} htmlFor={id} label={f.label} required={f.required} error={error} help={help} className={wide}>
              {f.type === 'select' ? <Select {...common} placeholder={f.placeholder ?? 'Choose'} options={options} {...register(f.name)} />
                : f.type === 'textarea' ? <Textarea {...common} {...register(f.name)} />
                  : f.type === 'multi' ? (
                    <Controller control={control} name={f.name} render={({ field }) => (
                      <div role="group" aria-label={f.label} className="flex flex-wrap gap-1.5">
                        {options.map((o) => {
                          const { value, label } = typeof o === 'string' ? { value: o, label: o } : o
                          const on = field.value.includes(value)
                          return <button key={value} type="button" aria-pressed={on} onClick={() => field.onChange(on ? field.value.filter((x: string) => x !== value) : [...field.value, value])} className={`min-h-9 rounded-full border px-3 text-[13px] font-medium transition-colors ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-line-strong bg-white hover:bg-brand-50'}`}>{label}</button>
                        })}
                      </div>
                    )} />
                  ) : <Input {...common} type={f.type ?? 'text'} inputMode={f.type === 'number' ? 'decimal' : undefined} min={f.min} max={f.max} step={f.step ?? 'any'} {...register(f.name, f.type === 'number' ? { valueAsNumber: true } : {})} />}
            </Field>
          )
        })}
      </div>
      {children && <fieldset disabled={busy} className="contents">{children}</fieldset>}
    </form>
  )
}

export function FormDialog({ title, subtitle, submitLabel, onClose, onSubmit, success, as = 'drawer', size, ...form }: Omit<FormProps, 'formId' | 'onBusy'> & { title: string; subtitle?: ReactNode; submitLabel: string; onClose: () => void; success?: string; as?: 'modal' | 'drawer'; size?: 'sm' | 'md' | 'lg' }) {
  const id = useId()
  const { toast } = useFeedback()
  const [busy, setBusy] = useState(false)
  const Panel = as === 'modal' ? Modal : Drawer
  return (
    <Panel size={size} title={title} subtitle={subtitle} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" form={id} variant="primary" disabled={busy}>{busy ? 'Saving…' : submitLabel}</Button></>}>
      <EntityForm {...form} formId={id} onBusy={setBusy} onSubmit={async (v) => { await onSubmit(v); if (success) toast(success); onClose() }} />
    </Panel>
  )
}
