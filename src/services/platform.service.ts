import type { AppNotification, NotificationRule, Session, SlaRule } from '@/types'
import { rule, save } from './store'

export const markRead = (id: string) => save('POST', '/notifications/read', { ids: [Number(id)] })
export const markAllRead = () => save('POST', '/notifications/read', {})
export const retryNotification = (n: AppNotification) => save('POST', `/notifications/${n.id}/retry`)
export const saveNotificationRule = (r: NotificationRule, patch: Partial<Pick<NotificationRule, 'template' | 'whatsapp' | 'push'>>) => save('PUT', `/notification-rules/${encodeURIComponent(r.event)}`, { template: r.template, whatsapp: r.whatsapp, push: r.push, ...patch })
export const saveSlaRule = (r: SlaRule, targetMins: number | null, warningMins: number | null) => save('PUT', `/sla-rules/${encodeURIComponent(r.stage)}`, { targetMins, warningMins })
export async function revokeSession(s: Session) {
  rule(!s.current, 'You cannot revoke the session you are using.')
  await save('DELETE', `/sessions/${s.id}`)
}
export const revokeAllSessions = (employeeId: string) => save('DELETE', `/employees/${employeeId}/sessions`)
