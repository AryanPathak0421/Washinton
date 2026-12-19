import type { AppNotification, AuditLog, BackupRun, ExportJob, Integration, LoginEvent, NotificationRule, Session, SlaRule, SystemSetting } from '@/types'
import { employees } from './administration.data'
import { customers, orders } from './customers.data'
import { hoursAgo } from './seed-utils'

const STAFF_NOTES: [string, string, string, string][] = [
  ['Quotation approved', 'Order {o} is ready for QR labelling.', '/production/qr', 'Quotation approval'],
  ['Low stock at a Hub', 'An item has fallen to its minimum level.', '/inventory/stock', 'Low stock'],
  ['Refund awaiting your decision', 'A refund request needs Owner approval.', '/finance/refunds', 'Approval required'],
  ['Delivery attempt failed', 'Customer not available. Reschedule needed.', '/delivery/failed', 'Failed delivery'],
  ['QC failed twice', 'A garment was escalated to the City Manager.', '/production/reprocessing', 'QC escalation'],
  ['Transfer arrived at Hub', 'Bags are waiting for count and acknowledgement.', '/production/handover', 'Transfer arrival'],
]
const CUSTOMER_EVENTS = ['Pickup confirmed', 'Quotation sent', 'Order ready', 'Out for delivery', 'Delivered']
export const notifications: AppNotification[] = [
  ...STAFF_NOTES.map(([title, body, link, event], i): AppNotification => ({ id: `n${i + 1}`, event, title, body: body.replace('{o}', orders[14].code), audience: 'Staff', recipient: i % 2 ? 'Anjali Menon' : 'Rohan Washinton', channel: 'In-app', status: 'Delivered', retries: 0, at: hoursAgo(0.3 + i * 1.7), read: i > 3, link })),
  ...Array.from({ length: 40 }, (_, i): AppNotification => {
    const status = i % 13 === 5 ? 'Failed' : i % 17 === 3 ? 'Retrying' : i === 0 ? 'Queued' : 'Delivered'
    const order = orders[i + 10]
    return { id: `nc${i + 1}`, event: CUSTOMER_EVENTS[i % 5], title: CUSTOMER_EVENTS[i % 5], body: `Update for ${order.code}.`, audience: 'Customer', recipient: customers.find((c) => c.id === order.customerId)!.name, channel: i % 3 === 2 ? 'Push' : 'WhatsApp', status, retries: status === 'Failed' ? 3 : status === 'Retrying' ? 1 : 0, at: hoursAgo(0.5 + i * 3.1), read: true, link: `/orders/${order.id}` }
  }),
]

const RULES: [string, NotificationRule['audience'], string][] = [
  ['Pickup confirmed', 'Customer', 'Your pickup {{pickup_id}} is confirmed for {{slot}}.'], ['Quotation sent', 'Customer', 'Your quotation for {{order_id}} is ready to review: {{secure_link}}'], ['Order ready', 'Customer', 'Order {{order_id}} is ready.'],
  ['Out for delivery', 'Customer', 'Order {{order_id}} is on the way. Share the OTP only when you receive it.'], ['Delivered', 'Customer', 'Order {{order_id}} has been delivered. Thank you.'], ['Payment reminder', 'Customer', 'Statement {{invoice_id}} has an outstanding balance.'],
  ['Approval required', 'Staff', '{{item}} is waiting for your decision.'], ['Low stock', 'Staff', '{{item}} is at its minimum level at {{location}}.'], ['Failed delivery', 'Staff', 'Delivery attempt failed for {{order_id}}.'], ['QC escalation', 'Staff', '{{garment_id}} failed QC twice.'],
]
export const notificationRules: NotificationRule[] = RULES.map(([event, audience, template], i) => ({ id: `nr${i + 1}`, event, audience, template, whatsapp: audience === 'Customer', push: true }))

type AuditSeed = [string, string, AuditLog['area'], string, string, string, string, string | null]
const AUDIT: AuditSeed[] = [
  ['Anjali Menon', 'Expense raised', 'Financial', 'EXP-0480', 'Water supply interrupted', '', 'Pending', 'koc'], ['Rohan Washinton', 'City status changed', 'Location', 'Thrissur', 'Lease signed', 'Planned', 'Setup in Progress', 'tcr'], ['Rohan Washinton', 'Customer blacklisted', 'Customer', 'CUS-0024', 'Repeated false requests', 'Under review', 'Blacklisted', null],
  ['Rohan Washinton', 'Employee suspended', 'Employee', 'EMP-020', 'Pending review', 'Active', 'Suspended', 'koc'], ['Meera Joseph', 'Stock adjusted', 'Stock', 'ITM-003', 'Physical count difference', '24 L', '21 L', 'koc'], ['Vishnu Prasad', 'Report exported', 'Export', 'Order report', 'Weekly review', '', 'XLSX', 'tvm'],
  ['Divya Krishnan', 'Fulfilment changed', 'Order', orders[30].code, 'Customer request', 'Hub Collection', 'Home Delivery', orders[30].cityId], ['Rohan Washinton', 'Permission changed', 'Permission', 'City Manager', 'Limit export access', 'export on', 'export off', null], ['Rohan Washinton', 'Refund approved', 'Financial', 'RF-0057', 'Double charge confirmed', 'Awaiting Owner', 'Approved', 'koc'],
  ['Fathima Rasheed', 'Sessions revoked', 'Security', 'EMP-014', 'Device lost', '2 active', '0 active', 'koz'], ['Rohan Washinton', 'Working hours updated', 'Configuration', 'Saturday', 'Shorter weekend shift', '19:00', '17:00', null], ['Anjali Menon', 'Order adjusted', 'Order', orders[22].code, 'Held one garment', '6 garments', '5 proceeding', orders[22].cityId],
]
export const auditLogs: AuditLog[] = Array.from({ length: 48 }, (_, i) => {
  const [actor, action, area, entity, reason, before, after, cityId] = AUDIT[i % AUDIT.length]
  return { id: `al${i + 1}`, at: hoursAgo(1 + i * 9.3), actor, action, area, entity, reason, before, after, cityId }
})

const PLACE: Record<string, string> = { tvm: 'Thiruvananthapuram', koz: 'Kozhikode' }
export const sessions: Session[] = employees.filter((e) => e.status === 'Active').slice(0, 14).map((e, i) => ({
  id: `s${i + 1}`, employeeId: e.id, app: e.roles.includes('Owner / Director') ? 'Owner/Admin Panel' : e.roles.includes('Rider') ? 'Rider App' : 'Store Panel', device: e.roles.includes('Rider') ? 'Android phone' : ['Chrome on Windows', 'Edge on Windows', 'Chrome on Android tablet'][i % 3],
  place: PLACE[e.cityId ?? ''] ?? 'Kochi', signedInAt: hoursAgo(2 + i * 0.6), lastSeenAt: hoursAgo(0.05 + i * 0.12), current: i === 0, status: 'Active',
}))
export const loginEvents: LoginEvent[] = Array.from({ length: 26 }, (_, i) => ({ id: `le${i + 1}`, employeeId: employees[(i * 3) % employees.length].id, at: hoursAgo(1 + i * 4.2), result: i % 8 === 4 ? 'Wrong password' : i % 13 === 9 ? 'MFA failed' : 'Success', device: ['Chrome on Windows', 'Android phone', 'Edge on Windows'][i % 3] }))
export const backups: BackupRun[] = [
  ...Array.from({ length: 8 }, (_, i): BackupRun => ({ id: `bl${i + 1}`, kind: 'Transaction log', startedAt: hoursAgo(0.15 + i * 0.25), durationMin: 1, sizeMb: 4 + (i % 3), status: 'Success' })),
  ...Array.from({ length: 10 }, (_, i): BackupRun => ({ id: `bk${i + 1}`, kind: 'Full backup', startedAt: hoursAgo(8 + i * 24), durationMin: 11 + (i % 4), sizeMb: 840 - i * 6, status: i === 6 ? 'Failed' : 'Success' })),
  { id: 'br1', kind: 'Restore test', startedAt: hoursAgo(24 * 19), durationMin: 74, sizeMb: 790, status: 'Success' },
]

/** BRD §19 and Addendum §9: exact thresholds are unconfirmed, so every rule starts unset. */
export const slaRules: SlaRule[] = ['Pickup', 'Hub inward', 'Inspection', 'Quotation approval', 'Production', 'QC', 'Packing', 'Ready for dispatch', 'Delivery', 'Spoke return'].map((stage, i) => ({ id: `sla${i + 1}`, stage, targetMins: null, warningMins: null }))

export const integrations: Integration[] = [
  { id: 'whatsapp', name: 'WhatsApp Business', status: 'Not configured', values: {}, updatedAt: null },
  { id: 'payment', name: 'Payment gateway', status: 'Not configured', values: {}, updatedAt: null },
  { id: 'maps', name: 'Google Maps', status: 'Not configured', values: {}, updatedAt: null },
]

export const systemSettings: SystemSetting[] = [
  { id: 'timezone', group: 'Regional', label: 'Display time zone', help: 'Events are stored in UTC and shown in this zone.', kind: 'select', value: 'Asia/Kolkata', options: ['Asia/Kolkata'], locked: true },
  { id: 'currency', group: 'Regional', label: 'Currency', help: 'Used for every amount.', kind: 'select', value: 'INR', options: ['INR'], locked: true },
  { id: 'refresh', group: 'Dashboards', label: 'KPI refresh interval', help: 'Operational KPIs refresh at least every 60 seconds.', kind: 'number', value: '60', unit: 'seconds' },
  { id: 'mfa-admin', group: 'Security', label: 'MFA for Owner/Admin Panel', help: 'Mandatory. It cannot be turned off.', kind: 'toggle', value: 'on', locked: true },
  { id: 'export-audit', group: 'Security', label: 'Audit every export', help: 'Records who exported what, with the filters applied.', kind: 'toggle', value: 'on', locked: true },
  { id: 'photo-delete', group: 'Data retention', label: 'Delete garment photos when an order closes', help: 'Must stay off. Photos are kept with order history under approved retention rules.', kind: 'toggle', value: 'off', locked: true },
  { id: 'backup-retention', group: 'Data retention', label: 'Backup retention', help: 'Planning baseline. Confirm against legal and cost requirements.', kind: 'number', value: '30', unit: 'days' },
  { id: 'offline-store', group: 'Limited offline capture', label: 'Store Panel intake capture', help: 'Essential intake and garment details only. Never payments or approvals.', kind: 'toggle', value: 'on' },
  { id: 'offline-rider', group: 'Limited offline capture', label: 'Rider App task capture', help: 'Previously assigned tasks only.', kind: 'toggle', value: 'on' },
]
export const exportJobs: ExportJob[] = []
