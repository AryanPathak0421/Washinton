import { Component, type ReactNode } from 'react'
import { Button, EmptyState } from '@/components/ui/primitives'

/** Keeps navigation usable when one screen fails. Resets when the route changes. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <div data-screen-error className="rounded-xl border bg-white"><EmptyState title="This screen could not load" action={<Button onClick={() => this.setState({ failed: false })}>Try again</Button>}>The rest of the application still works.</EmptyState></div>
  }
}
