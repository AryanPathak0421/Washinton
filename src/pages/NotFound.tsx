import { Button, EmptyState } from '@/components/ui/primitives'
export const NotFound = () => <div className="rounded-xl border bg-white"><EmptyState title="This page does not exist" action={<Button to="/">Back to dashboard</Button>}>The link may be out of date, or the record was created before the demo data was reset.</EmptyState></div>
