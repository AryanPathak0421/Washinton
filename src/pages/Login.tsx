import { ArrowLeft, ShieldCheck } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import logo from '@/assets/logo-mark.svg'
import { EntityForm } from '@/components/data/EntityForm'
import { OtpInput } from '@/components/ui/OtpInput'
import { Button, Notice } from '@/components/ui/primitives'
import { sessionStore, useSession, type LoginStep } from '@/services/session'

export function Login() {
  const [step, setStep] = useState<{ status: 'password' } | Exclude<LoginStep, { status: 'signed-in' }>>({ status: 'password' })
  const [code, setCode] = useState(''), [failure, setFailure] = useState(''), [busy, setBusy] = useState(false)
  const { status } = useSession(), from = (useLocation().state as { from?: string } | null)?.from ?? '/'
  if (status !== 'signed-out') return <Navigate to={from} replace />
  const back = () => { setStep({ status: 'password' }); setCode(''); setFailure('') }
  const verify = async () => {
    if (step.status === 'password' || busy) return
    setBusy(true); setFailure('')
    try { await sessionStore.verify(step.challenge, code) } catch (e) { setFailure((e as Error).message); setCode('') } finally { setBusy(false) }
  }
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-brand-900 p-12 text-white lg:flex">
        <div className="flex items-center gap-3"><img src={logo} alt="" className="size-10 rounded-xl ring-1 ring-white/25" /><span className="text-lg font-bold tracking-tight">Washinton</span></div>
        <svg viewBox="0 0 400 300" className="my-8 w-full max-w-lg self-center" aria-hidden>
          {[[70, 60], [330, 70], [60, 235], [335, 230], [205, 30]].map(([x, y]) => <g key={`${x}${y}`}><line x1="200" y1="150" x2={x} y2={y} stroke="#5591d3" strokeWidth="1.5" strokeDasharray="4 5" /><circle cx={x} cy={y} r="17" fill="#173f73" stroke="#8db7e5" strokeWidth="1.5" /><circle cx={x} cy={y} r="4" fill="#dce9f8" /></g>)}
          <circle cx="200" cy="150" r="46" fill="#1f5fae" stroke="#dce9f8" strokeWidth="2" /><path d="M176 134l12 32 12-25 12 25 12-32" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <p className="max-w-md text-2xl leading-snug font-semibold">One Hub in every city. Every garment traced from collection to handover.</p>
      </section>
      <section className="flex items-center justify-center bg-white px-5 py-10">
        <div className="w-full max-w-sm">
          <img src={logo} alt="Washinton" className="mb-8 size-11 lg:hidden" />
          {step.status === 'password' ? (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
              <p className="mt-1 mb-6 text-ink-mute">Use your own employee account. Shared logins are not allowed.</p>
              <EntityForm columns={1} fields={[{ name: 'email', label: 'Work email', type: 'email', required: true, autoComplete: 'username' }, { name: 'password', label: 'Password', type: 'password', required: true, autoComplete: 'current-password' }]} onSubmit={async (v) => { const r = await sessionStore.signIn(v.email, v.password); if (r.status !== 'signed-in') setStep(r) }}><Button type="submit" variant="primary" className="w-full">Sign in</Button></EntityForm>
              <p className="mt-6 text-[13px] text-ink-mute">Forgot your password? Ask the Owner to reset your access.</p>
            </>
          ) : (
            <>
              <button type="button" onClick={back} className="mb-5 flex items-center gap-1.5 text-[13px] font-medium text-ink-soft hover:text-ink"><ArrowLeft className="size-4" aria-hidden />Back</button>
              {step.status === 'mfa-setup' ? (
                <>
                  <h1 className="text-2xl font-semibold tracking-tight">Set up your authenticator</h1>
                  <p className="mt-1 mb-5 text-ink-mute">Scan this with Google Authenticator, Microsoft Authenticator or a similar app. Then enter the code it shows.</p>
                  <div className="mb-3 w-fit rounded-xl border p-3"><QRCodeSVG value={step.otpauthUrl} size={176} title="Authenticator setup" /></div>
                  <p className="mb-6 text-[13px] text-ink-mute">Cannot scan? Type this key: <span className="font-mono break-all text-ink select-all">{step.secret}</span></p>
                </>
              ) : (
                <>
                  <h1 className="text-2xl font-semibold tracking-tight">Verify it’s you</h1>
                  <p className="mt-1 mb-6 text-ink-mute">Enter the 6-digit code from your authenticator app.</p>
                </>
              )}
              <form onSubmit={(e) => { e.preventDefault(); void verify() }}>
                <OtpInput value={code} onChange={setCode} label="Authenticator code" />
                {failure && <Notice tone="danger" className="mt-4">{failure}</Notice>}
                <Button type="submit" variant="primary" icon={ShieldCheck} className="mt-6 w-full" disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Verify and sign in'}</Button>
              </form>
            </>
          )}
        </div>
      </section>
    </main>
  )
}
