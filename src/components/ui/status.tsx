import clsx from 'clsx'

type Tone = 'neutral' | 'blue' | 'green' | 'amber' | 'red' | 'violet'
const tones: Record<Tone, [string, string]> = {
  neutral: ['bg-slate-100 text-slate-700', 'bg-slate-400'],
  blue: ['bg-brand-50 text-brand-800', 'bg-brand-500'],
  green: ['bg-emerald-50 text-emerald-800', 'bg-emerald-500'],
  amber: ['bg-amber-50 text-amber-900', 'bg-amber-500'],
  red: ['bg-red-50 text-red-800', 'bg-red-500'],
  violet: ['bg-violet-50 text-violet-800', 'bg-violet-500'],
}
const groups: Record<Tone, string[]> = {
  green: ['Active', 'Approved', 'Paid', 'Delivered', 'Completed', 'Received', 'Passed', 'Closed cash', 'Ready', 'Converted', 'Handed over at Hub', 'Success', 'On duty', 'Available', 'Issued credit', 'Ready for Launch', 'Received at Hub', 'Configuration saved', 'On track', 'In stock', 'Verified', 'Matched', 'Enabled'],
  blue: ['In Production', 'Sent', 'Issued', 'Scheduled', 'Assigned', 'On the way', 'Picked up', 'Out for Delivery', 'Out for delivery', 'In transit', 'Dispatched', 'Ordered', 'Running', 'Washing', 'Drying', 'Finishing / Ironing', 'Sorting', 'Folding / Packing', 'Packing', 'In Transit to Hub', 'New', 'Arrived', 'Setup in Progress', 'Collected', 'At Spoke', 'Hub', 'Building', 'Queued', 'Processing'],
  amber: ['Pending', 'Requested', 'Awaiting Approval', 'Awaiting Owner', 'Part paid', 'Part received', 'Follow-up', 'Under review', 'Temporarily Suspended', 'To schedule', 'Held', 'Discrepancy', 'Low stock', 'Retrying', 'Suspended', 'Maintenance', 'Approaching limit', 'Review access', 'Inspection', 'Over limit', 'Awaiting backend', 'Not configured', 'Emergency closure', 'Damaged', 'Expired'],
  red: ['Failed', 'Failed attempt', 'Rejected', 'Blacklisted', 'Count mismatch', 'Overdue', 'Out of stock', 'Wrong password', 'MFA failed', 'Missing', 'Returned Unprocessed', 'Revoked', 'Escalated'],
  violet: ['QC', 'Quality Control', 'B2B', 'Spoke'],
  neutral: [],
}
const toneOf = new Map(Object.entries(groups).flatMap(([tone, list]) => list.map((s) => [s, tone as Tone])))

export function StatusBadge({ status, tone, label, className }: { status: string; tone?: Tone; label?: string; className?: string }) {
  const [box, dot] = tones[tone ?? toneOf.get(status) ?? 'neutral']
  return <span className={clsx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', box, className)}><span className={clsx('size-1.5 rounded-full', dot)} aria-hidden />{label ?? status}</span>
}

/** IDs are drawn as laundry tags: a punched hole and a mono number. */
export function TagId({ children, muted }: { children: string | null | undefined; muted?: boolean }) {
  if (!children) return <span className="text-ink-mute">—</span>
  return <span className={clsx('inline-flex items-center gap-1.5 rounded-r-[5px] rounded-l-[9px] border py-px pr-1.5 pl-1.5 font-mono text-xs whitespace-nowrap', muted ? 'border-line bg-canvas text-ink-soft' : 'border-brand-200 bg-brand-50/70 text-brand-900')}><span className={clsx('size-[5px] rounded-full border bg-white', muted ? 'border-line-strong' : 'border-brand-300')} aria-hidden />{children}</span>
}
