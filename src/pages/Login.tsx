import { ArrowLeft, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import logo from '@/assets/logo-mark.svg'
import { EntityForm } from '@/components/data/EntityForm'
import { OtpInput } from '@/components/ui/OtpInput'
import { Button, Notice } from '@/components/ui/primitives'

/** Sign-in and MFA screens only. Nothing is sent or checked: authentication arrives with the backend. */
export function Login() {
  const [step, setStep] = useState<'password' | 'mfa'>('password')
  const [code, setCode] = useState('')
  const navigate = useNavigate()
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
          {step === 'password' ? (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
              <p className="mt-1 mb-6 text-ink-mute">Use your own employee account. Shared logins are not allowed.</p>
              <EntityForm columns={1} fields={[{ name: 'email', label: 'Work email', type: 'email', required: true }]} onSubmit={() => setStep('mfa')}><Button type="submit" variant="primary" className="w-full">Continue</Button></EntityForm>
              <Notice className="mt-6">Authentication is not connected in this phase, so there is no password to enter.</Notice>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setStep('password')} className="mb-5 flex items-center gap-1.5 text-[13px] font-medium text-ink-soft hover:text-ink"><ArrowLeft className="size-4" aria-hidden />Back</button>
              <h1 className="text-2xl font-semibold tracking-tight">Verify it’s you</h1>
              <p className="mt-1 mb-6 text-ink-mute">Enter the 6-digit code from your authenticator app.</p>
              <OtpInput value={code} onChange={setCode} label="Authenticator code" />
              <Button variant="primary" icon={ShieldCheck} className="mt-6 w-full" disabled={code.length < 6} onClick={() => navigate('/')}>Open demo</Button>
              <p className="mt-4 text-[13px] text-ink-mute">Any six digits work. The code is not checked or stored.</p>
            </>
          )}
        </div>
      </section>
    </main>
  )
}
