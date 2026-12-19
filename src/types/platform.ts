export interface AppNotification {
  id: string
  event: string
  title: string
  body: string
  audience: 'Staff' | 'Customer'
  recipient: string
  channel: 'In-app' | 'WhatsApp' | 'Push'
  status: 'Delivered' | 'Queued' | 'Failed' | 'Retrying'
  retries: number
  at: string
  read: boolean
  link: string
}

export interface NotificationRule { id: string; event: string; audience: 'Staff' | 'Customer'; whatsapp: boolean; push: boolean; template: string }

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

export interface Session { id: string; employeeId: string; app: 'Owner/Admin Panel' | 'Store Panel' | 'Rider App'; device: string; place: string; signedInAt: string; lastSeenAt: string; current: boolean; status: 'Active' | 'Revoked' }
export interface LoginEvent { id: string; employeeId: string; at: string; result: 'Success' | 'Wrong password' | 'MFA failed'; device: string }
export interface BackupRun { id: string; kind: 'Full backup' | 'Transaction log' | 'Restore test'; startedAt: string; durationMin: number; sizeMb: number; status: 'Success' | 'Failed' }

/** null = not yet specified by the business. The UI must say so instead of guessing. */
export interface SlaRule { id: string; stage: string; targetMins: number | null; warningMins: number | null }

export interface Integration { id: 'whatsapp' | 'payment' | 'maps'; name: string; status: 'Not configured' | 'Configuration saved'; values: Record<string, string>; updatedAt: string | null }
export interface SystemSetting { id: string; group: string; label: string; help: string; kind: 'toggle' | 'number' | 'select'; value: string; options?: string[]; unit?: string; locked?: boolean }
export interface ExportJob { id: string; name: string; format: 'XLSX' | 'PDF'; filters: string; rows: number; requestedBy: string; requestedAt: string; status: 'Awaiting backend' }
