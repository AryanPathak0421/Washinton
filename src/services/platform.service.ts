import type { AppNotification, ExportJob, Integration, NotificationRule, Session, SlaRule } from '@/types'
import { audit, currentEmployee } from './session'
import { db, newId, nowIso, rule } from './store'

export const markRead = (id: string) => db.update('notifications', id, { read: true })
export const markAllRead = (ids: string[]) => db.updateWhere('notifications', (n) => ids.includes(n.id), { read: true })
export const retryNotification = (n: AppNotification) => db.update('notifications', n.id, { status: 'Queued', retries: n.retries + 1 })
export const saveNotificationRule = (id: string, patch: Partial<NotificationRule>) => db.update('notificationRules', id, patch)

export function saveSlaRule(r: SlaRule, targetMins: number | null, warningMins: number | null) {
  rule(targetMins === null || targetMins > 0, 'The time limit must be above zero.')
  rule(warningMins === null || (targetMins !== null && warningMins < targetMins), 'The warning window must be shorter than the time limit.')
  db.update('slaRules', r.id, { targetMins, warningMins })
  audit('Configuration', 'SLA rule changed', r.stage, { before: r.targetMins === null ? 'Not set' : `${r.targetMins} min`, after: targetMins === null ? 'Not set' : `${targetMins} min` })
}

export function revokeSession(s: Session) {
  rule(!s.current, 'You cannot revoke the session you are using.')
  db.update('sessions', s.id, { status: 'Revoked' })
  audit('Security', 'Session revoked', db.get('employees', s.employeeId)!.code, { before: 'Active', after: 'Revoked' })
}
export function setMfa(employeeId: string, on: boolean) {
  const e = db.get('employees', employeeId)!
  rule(on || !e.roles.includes('Owner / Director'), 'MFA is mandatory for Owner/Admin Panel accounts.')
  db.update('employees', e.id, { mfaEnabled: on })
  audit('Security', on ? 'MFA required' : 'MFA requirement removed', e.code, { cityId: e.cityId })
}

/** Saves non-secret values only. Secrets belong in server-side secret storage and never reach this client. */
export function saveIntegration(id: Integration['id'], values: Record<string, string>) {
  db.update('integrations', id, { values, status: 'Configuration saved', updatedAt: nowIso() })
  audit('Configuration', 'Integration settings saved', db.get('integrations', id)!.name)
}
export function saveSetting(id: string, value: string) {
  const s = db.get('systemSettings', id)!
  rule(!s.locked, 'This setting is fixed by an approved requirement.')
  rule(id !== 'refresh' || (Number(value) >= 10 && Number(value) <= 60), 'KPIs must refresh at least every 60 seconds.')
  db.update('systemSettings', id, { value })
  audit('Configuration', 'System setting changed', s.label, { before: s.value, after: value })
}

/** Files are produced by the backend. The interface records the request and its filters. */
export function requestExport(job: Pick<ExportJob, 'name' | 'format' | 'filters' | 'rows'>) {
  db.insert('exportJobs', { id: newId(), requestedBy: currentEmployee().name, requestedAt: nowIso(), status: 'Awaiting backend', ...job })
  audit('Export', 'Export requested', job.name, { after: job.format, reason: job.filters })
}
