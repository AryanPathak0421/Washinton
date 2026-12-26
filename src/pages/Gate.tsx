import { EntityForm } from '@/components/data/EntityForm'
import { Button, EmptyState } from '@/components/ui/primitives'
import { sessionStore } from '@/services/session'
import { rule } from '@/services/api'

export function PasswordForm({ onDone }: { onDone?: () => void }) {
  return (
    <EntityForm columns={1} fields={[{ name: 'current', label: 'Current password', type: 'password', required: true, autoComplete: 'current-password' }, { name: 'next', label: 'New password', type: 'password', required: true, autoComplete: 'new-password', help: 'At least 10 characters.' }, { name: 'again', label: 'New password again', type: 'password', required: true, autoComplete: 'new-password' }]}
      onSubmit={async (v) => { rule(v.next.length >= 10, 'Use at least 10 characters.'); rule(v.next === v.again, 'The two new passwords are not the same.'); await sessionStore.changePassword(v.current, v.next); onDone?.() }}>
      <Button type="submit" variant="primary">Change password</Button>
    </EntityForm>
  )
}
/** A temporary password must be replaced before anything else opens. */
export function NewPassword() {
  return (
    <main className="grid min-h-dvh place-items-center bg-white px-5 py-10">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-semibold tracking-tight">Choose your own password</h1>
        <p className="mt-1 mb-6 text-ink-mute">You signed in with a temporary password. Replace it to continue.</p>
        <PasswordForm />
        <Button variant="ghost" className="mt-4" onClick={() => void sessionStore.signOut()}>Sign out</Button>
      </div>
    </main>
  )
}
export function ServerError({ message }: { message: string }) {
  return <main className="grid min-h-dvh place-items-center"><EmptyState title="The panel could not load" action={<div className="flex gap-2"><Button variant="primary" onClick={() => void sessionStore.enter()}>Try again</Button><Button onClick={() => void sessionStore.signOut()}>Sign out</Button></div>}>{message}</EmptyState></main>
}
