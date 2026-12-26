import { ArrowLeft } from 'lucide-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Otp } from '@/components/Otp'
import { Button, Input, Notice, useFeedback } from '@/components/ui'
import { call, refresh, signIn, signOut } from '@/lib/api'
import type { Me } from '@/lib/types'

type Answer = { status: 'signed-in'; token: string } | { status: 'mfa'; challenge: string } | { status: 'mfa-setup' }
/** Three garments on the rail, each with its label. */
const RailArt = () => (
  <svg viewBox="0 0 320 240" className="absolute inset-x-0 bottom-0 mx-auto h-full max-h-72 w-full" aria-hidden>
    <path d="M14 52H306" stroke="#1b4d8e" strokeWidth="10" strokeLinecap="round" />
    {[[70, '#fff'], [160, '#8db7e5'], [250, '#fff']].map(([x, fill], i) => (
      <g key={i} transform={`translate(${x} 0)`}>
        <path d="M0 78V66c0-6 9-6 9-14a9 9 0 0 0-18 0" fill="none" stroke="#bcd5f1" strokeWidth="4" strokeLinecap="round" />
        <path d="M-12 80 0 90l12-10 24 14-9 26-11-5v99h-32v-99l-11 5-9-26z" fill={fill as string} strokeLinejoin="round" />
        <g transform="translate(-2 150)"><rect width="34" height="42" rx="6" fill="#34d399" /><circle cx="17" cy="7" r="2.500" fill="#12305a" /><path d="M8 15h7v7H8zM19 15h7v7h-7zM8 26h7v7H8zM19 26h3v3h-3zM23 30h3v3h-3z" fill="#12305a" /></g>
      </g>
    ))}
  </svg>
)
function Shell({ art, line, children }: { art?: boolean; line: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-brand-900 text-white">
      <div className="safe-top flex flex-1 flex-col px-6 pb-7"><div className="relative min-h-6 flex-1 overflow-hidden">{art && <RailArt />}</div><p className="mt-5 max-w-72 text-[28px] leading-tight font-bold tracking-tight">{line}</p></div>
      <main className="safe-bottom rounded-t-3xl bg-canvas text-ink"><div className="px-6 pt-7 pb-8">{children}</div></main>
    </div>
  )
}
function useRun() {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  return { error, setError, busy, run: async (work: () => Promise<void>) => { if (busy) return; setBusy(true); setError(''); try { await work() } catch (e) { setError((e as Error).message) } finally { setBusy(false) } } }
}
export function SignIn() {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [checked, setChecked] = useState(false), [challenge, setChallenge] = useState(''), [code, setCode] = useState(''), { error, setError, busy, run } = useRun()
  useEffect(() => { document.title = 'Sign in · Staff' }, [])
  const badEmail = !email.trim() ? 'Enter your work email.' : /^\S+@\S+\.\S+$/.test(email.trim()) ? '' : 'Enter a full email address, like name@company.com.', badPassword = password ? '' : 'Enter your password.'
  const take = (r: Answer) => { if (r.status === 'signed-in') signIn(r.token); else if (r.status === 'mfa') { setCode(''); setChallenge(r.challenge) } else throw new Error('Set up your authenticator in the staff panel first. Then sign in here.') }
  const enter = (e: FormEvent) => { e.preventDefault(); setChecked(true); if (!badEmail && !badPassword) void run(async () => take(await call<Answer>('POST', '/auth/login', { email: email.trim(), password }))) }
  const verify = (c: string) => run(async () => { try { take(await call<Answer>('POST', '/auth/mfa', { challenge, code: c })) } catch (e) { setCode(''); throw e } })
  return (
    <Shell art={!challenge} line="From the counter to the last fold.">
      {!challenge ? <form noValidate onSubmit={enter} className="space-y-5">
        <div><h1 className="text-xl font-bold">Staff sign in</h1><p className="mt-1 text-ink-soft">For store and production teams. Use your own account.</p></div>
        <Input label="Work email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" value={email} onValue={(v) => { setEmail(v); setError('') }} error={checked ? badEmail : ''} />
        <Input label="Password" type="password" autoComplete="current-password" value={password} onValue={(v) => { setPassword(v); setError('') }} error={checked ? badPassword : ''} />
        {error && <Notice tone="red">{error}</Notice>}
        <Button type="submit" className="w-full" busy={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        <p className="text-center text-sm text-ink-mute">Forgot your password? Ask your manager.</p>
      </form> : <form onSubmit={(e) => { e.preventDefault(); void verify(code) }} className="space-y-5">
        <div><button type="button" onClick={() => { setChallenge(''); setError('') }} className="-ml-1 mb-3 flex min-h-9 items-center gap-1.5 text-sm font-semibold text-brand-600"><ArrowLeft className="size-4" aria-hidden />Back</button><h1 className="text-xl font-bold">Enter the code</h1><p className="mt-1 text-ink-soft">From your authenticator app.</p></div>
        <Otp label="6-digit code" value={code} onChange={(v) => { setCode(v); setError(''); if (v.length === 6) void verify(v) }} />
        {error && <Notice tone="red">{error}</Notice>}
        <Button type="submit" className="w-full" busy={busy} disabled={code.length < 6}>Continue</Button>
      </form>}
    </Shell>
  )
}
/** Shown in the account, and before anything else while the password is a temporary one. */
export function PasswordForm({ onDone }: { onDone: () => void }) {
  const [now, setNow] = useState(''), [next, setNext] = useState(''), [again, setAgain] = useState(''), [checked, setChecked] = useState(false), { say } = useFeedback(), { error, busy, run } = useRun()
  const short = next.length < 10 ? 'Use at least 10 characters.' : '', differs = again !== next ? 'The two new passwords are not the same.' : ''
  const send = (e: FormEvent) => { e.preventDefault(); setChecked(true); if (now && !short && !differs) void run(async () => { await call('POST', '/auth/change-password', { currentPassword: now, newPassword: next }); say('Password changed.'); refresh(); onDone() }) }
  return (
    <form noValidate onSubmit={send} className="space-y-5">
      <Input label="Current password" type="password" autoComplete="current-password" value={now} onValue={setNow} error={checked && !now ? 'Enter your current password.' : ''} />
      <Input label="New password" type="password" autoComplete="new-password" value={next} onValue={setNext} error={checked ? short : ''} help="At least 10 characters." />
      <Input label="New password again" type="password" autoComplete="new-password" value={again} onValue={setAgain} error={checked ? differs : ''} />
      {error && <Notice tone="red">{error}</Notice>}
      <Button type="submit" className="w-full" busy={busy}>Change password</Button>
    </form>
  )
}
export const FirstPassword = () => <Shell line="Choose your own password."><p className="mb-5 text-ink-soft">The one you got is only for the first time.</p><PasswordForm onDone={() => {}} /><Button look="quiet" className="mt-3 w-full" onClick={() => void signOut()}>Sign out</Button></Shell>
export const OtherRole = ({ me }: { me: Me }) => {
  const rider = me.roles.includes('Rider')
  return <Shell line="This app is for store and production teams."><p className="mb-5 text-ink-soft">{me.name}, your account has neither of these roles. {rider ? 'Your stops are in the rider app.' : 'Your work is in the staff panel.'}</p><div className="grid gap-3"><Button href={`${location.origin}/${rider ? 'rider/' : ''}`}>{rider ? 'Open the rider app' : 'Open the staff panel'}</Button><Button look="plain" onClick={() => void signOut()}>Sign out</Button></div></Shell>
}
