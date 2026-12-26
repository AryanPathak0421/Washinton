import { useMemo } from 'react'
import { useNow, useScoped } from './useData'

export type { SlaState, WorkItem } from '@/types'
/** Pending work, as the server worked it out: overdue against the time limit if one is set, otherwise against the record's own scheduled or promised time. */
export function useWorkItems() {
  const { now, refresh } = useNow()
  const rows = useScoped('workItems')
  const items = useMemo(() => rows.map((i) => (i.dueAt && i.state !== 'Overdue' && new Date(i.dueAt).getTime() < now ? { ...i, state: 'Overdue' as const } : i)), [rows, now])
  return { items, now, refresh }
}
