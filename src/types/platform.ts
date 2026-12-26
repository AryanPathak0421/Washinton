export interface AppNotification {
  id: string
  event: string
  title: string
  body: string
  audience: 'Staff' | 'Customer'
  recipient: string
  channel: 'In-app' | 'WhatsApp' | 'Push'
  status: 'Delivered' | 'Queued' | 'Retrying' | 'Sent' | 'Failed' | 'Not sent'
  retries: number
  error: string
  /** Sent to the signed-in person. */
  mine: boolean
  at: string
  read: boolean
  link: string
}

export interface NotificationRule { id: string; event: string; audience: 'Staff' | 'Customer'; whatsapp: boolean; push: boolean; template: string; fields: string[] }

export interface AuditLog {
  id: string
  at: string
  actor: string
  action: string
  area: 'Financial' | 'Pricing' | 'Employee' | 'Permission' | 'Customer' | 'Location' | 'Configuration' | 'Stock' | 'Order' | 'Export' | 'Security'
  entity: string
  reason: string
  before: string
  after: string
  cityId: string | null
}

export interface Session { id: string; employeeId: string; device: string; signedInAt: string; lastSeenAt: string; current: boolean; status: 'Active' | 'Revoked' }
export interface LoginEvent { id: string; employeeId: string; at: string; result: 'Success' | 'Wrong password' | 'MFA failed'; device: string }

/** null = not yet specified by the business. The UI must say so instead of guessing. */
export interface SlaRule { id: string; stage: string; targetMins: number | null; warningMins: number | null }

export type SlaState = 'On track' | 'Approaching limit' | 'Overdue' | 'No limit set'
/** One pending piece of work, with its age, place, owner, reason and next action. Worked out by the server. */
export interface WorkItem { id: string; stage: string; state: SlaState; ref: string; link: string; orderId: string | null; cityId: string; locationId: string; since: string; dueAt: string | null; responsible: string; reason: string; action: string }
