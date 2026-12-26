import { ArrowLeft } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Otp } from '@/components/Otp'
import { Button, Input, Notice, Tick } from '@/components/ui'
import { call, signIn, useApi } from '@/lib/api'
import { tel } from '@/lib/format'
import type { About } from '@/lib/types'

/** Digits only, ten at most. A pasted +91 or 0 in front is dropped. */
const tenDigits = (v: string) => { const d = v.replace(/\D/g, ''); return (d.length > 10 ? d.replace(/^(0091|91|0)/, '') : d.replace(/^0+/, '')).slice(0, 10) }
const mobileError = (d: string) => (d && !/^[6-9]/.test(d) ? 'A mobile number starts with 6, 7, 8 or 9.' : d.length < 10 ? `Enter all 10 digits.${d ? ` ${10 - d.length} more to go.` : ''}` : '')
type Answer = { status: 'signed-in'; token: string } | { status: 'new'; signup: string }
/** The paper tag that every order in the app looks like, hanging on its string. */
const TagArt = () => (
  <svg viewBox="0 0 320 300" className="absolute inset-x-0 bottom-0 mx-auto h-full max-h-72 w-full overflow-visible" preserveAspectRatio="xMidYMax meet" aria-hidden>
    <path d="M160-900V58" stroke="#8db7e5" strokeWidth="2.5" /><g transform="rotate(-5 160 58)">
      <path d="M124 40h72l34 34v182a14 14 0 0 1-14 14H104a14 14 0 0 1-14-14V74z" fill="#fff" /><circle cx="160" cy="64" r="9" fill="#12305a" /><circle cx="160" cy="64" r="13.5" fill="none" stroke="#bcd5f1" strokeWidth="2.5" />
      <path d="M124.500 112 138 146l15-28.500L168 146l13.500-34" transform="translate(7 0)" fill="none" stroke="#1f5fae" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" /><circle cx="160" cy="101" r="5.500" fill="#5591d3" />
      <path d="M92 176h136" stroke="#c6d0dc" strokeWidth="2.5" strokeDasharray="7 6" />
      {[196, 219, 242].map((y, i) => <g key={y}><circle cx="112" cy={y} r="7" fill={i < 2 ? '#2cc48a' : '#dce9f8'} />{i < 2 && <path d={`M108.500 ${y}l2.500 2.500 4.500-5`} fill="none" stroke="#0c203e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}<rect x="128" y={y - 4} width={[72, 54, 82][i]} height="8" rx="4" fill={i < 2 ? '#bcd5f1' : '#e0e6ee'} /></g>)}
    </g>
  </svg>
)
export function SignIn() {
  const { data: about } = useApi<About>('/customer/about')
  const [step, setStep] = useState<'mobile' | 'code' | 'profile'>('mobile'), [digits, setDigits] = useState(''), [checked, setChecked] = useState(false), [code, setCode] = useState(''), [signup, setSignup] = useState('')
  const [name, setName] = useState(''), [email, setEmail] = useState(''), [consent, setConsent] = useState(false)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [wait, setWait] = useState(0)
  useEffect(() => { document.title = 'Sign in · Washinton' }, [])
  useEffect(() => { if (!wait) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t) }, [wait])
  const run = async (work: () => Promise<void>) => { if (busy) return; setBusy(true); setError(''); try { await work() } catch (e) { setError((e as Error).message) } finally { setBusy(false) } }
  // A wrong first digit is told at once, a short number only after leaving the field or tapping the button.
  const wrong = mobileError(digits), shown = checked || (digits && !/^[6-9]/.test(digits)) ? wrong : ''
  const send = () => run(async () => { await call('POST', '/customer/code', { mobile: digits }); setCode(''); setStep('code'); setWait(30) })
  const verify = (c: string) => run(async () => {
    try { const r = await call<Answer>('POST', '/customer/verify', { mobile: digits, code: c }); if (r.status === 'signed-in') signIn(r.token); else { setSignup(r.signup); setStep('profile') } } catch (e) { setCode(''); throw e }
  })
  const register = () => run(async () => { const r = await call<Answer>('POST', '/customer/register', { signup, name: name.trim(), email: email.trim(), whatsappConsent: consent }); if (r.status === 'signed-in') signIn(r.token) })
  const submit = (f: () => void) => (e: FormEvent) => { e.preventDefault(); f() }
  return (
    <div className="flex min-h-dvh flex-col bg-brand-900 text-white">
      <div className="safe-top flex flex-1 flex-col px-6 pb-7">
        <div className="relative min-h-6 flex-1 overflow-hidden">{step !== 'profile' && <TagArt />}</div>
        <p className="mt-5 text-[30px] leading-[1.15] font-bold tracking-tight text-balance">{step === 'profile' ? 'Welcome to Washinton' : 'Fresh laundry, picked up from your door.'}</p>
      </div>
      <main className="safe-bottom rounded-t-3xl bg-canvas text-ink"><div className="px-6 pt-7 pb-8">
        {step === 'mobile' && <form noValidate onSubmit={submit(() => { setChecked(true); if (!wrong) void send() })} className="space-y-5">
          <div><h1 className="text-xl font-bold">Sign in or join</h1><p className="mt-1 text-ink-soft">We send a code to your WhatsApp.</p></div>
          <Input label="Mobile number" prefix="+91" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="9876543210" value={digits} onValue={(v) => { setDigits(tenDigits(v)); setError('') }} onBlur={() => { if (digits) setChecked(true) }} error={shown} />
          {error && <Notice tone="red">{error}</Notice>}
          <Button type="submit" className="w-full" busy={busy}>{busy ? 'Sending…' : 'Send code'}</Button>
        </form>}
        {step === 'code' && <form onSubmit={submit(() => verify(code))} className="space-y-5">
          <div><button type="button" onClick={() => { setStep('mobile'); setError('') }} className="-ml-1 mb-3 flex min-h-9 items-center gap-1.5 text-sm font-semibold text-brand-600"><ArrowLeft className="size-4" aria-hidden />Change number</button><h1 className="text-xl font-bold">Enter the code</h1><p className="mt-1 text-ink-soft">Sent on WhatsApp to +91 {digits.slice(0, 5)} {digits.slice(5)}</p></div>
          <Otp label="6-digit code" value={code} onChange={(v) => { setCode(v); setError(''); if (v.length === 6) void verify(v) }} />
          {error && <Notice tone="red">{error}</Notice>}
          <Button type="submit" className="w-full" busy={busy} disabled={code.length < 6}>{busy ? 'Checking…' : 'Continue'}</Button>
          <Button look="quiet" className="w-full" disabled={wait > 0 || busy} onClick={send}>{wait ? `Send again in ${wait} s` : 'Send the code again'}</Button>
        </form>}
        {step === 'profile' && <form onSubmit={submit(register)} className="space-y-5">
          <div><h1 className="text-xl font-bold">Tell us your name</h1><p className="mt-1 text-ink-soft">So our rider knows who to ask for.</p></div>
          <Input label="Full name" autoComplete="name" autoFocus maxLength={120} value={name} onValue={setName} />
          <Input label="Email (optional)" type="email" autoComplete="email" maxLength={200} value={email} onValue={setEmail} />
          <Tick checked={consent} onValue={setConsent} label="Send me updates on WhatsApp" note="Pickup times, quotations and delivery OTPs" />
          {error && <Notice tone="red">{error}</Notice>}
          <Button type="submit" className="w-full" busy={busy} disabled={!name.trim()}>Start</Button>
        </form>}
        {about?.support?.phone && <p className="mt-6 text-center text-sm text-ink-mute">Trouble signing in? <a className="font-semibold text-brand-600" href={tel(about.support.phone)}>Call us</a></p>}
      </div></main>
    </div>
  )
}
