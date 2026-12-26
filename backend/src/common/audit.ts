import type { Sql } from '../db/db.js'
import type { Me } from './access.js'

type Area = 'Financial' | 'Pricing' | 'Employee' | 'Permission' | 'Customer' | 'Location' | 'Configuration' | 'Stock' | 'Order' | 'Export' | 'Security'
/** Call inside the same transaction as the change, so neither is saved without the other. */
export const audit = (sql: Sql, me: Pick<Me, 'id' | 'name'>, area: Area, action: string, entity: string, o: { reason?: string; before?: string; after?: string; cityId?: string | null } = {}) =>
  sql.many('INSERT INTO audit_logs (actor_id, actor, area, action, entity, reason, before, after, city_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [me.id || null, me.name, area, action, entity, o.reason ?? '', o.before ?? '', o.after ?? '', o.cityId ?? null])
