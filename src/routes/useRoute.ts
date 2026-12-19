import { useMemo } from 'react'
import { matchPath, useLocation } from 'react-router-dom'
import { ALL_ITEMS, MILESTONES } from './navigation'

const score = (path: string) => path.split('/').filter((p) => p && !p.startsWith(':')).length
/** The registry entry, section and milestone for the current URL. */
export function useRoute() {
  const { pathname } = useLocation()
  return useMemo(() => {
    const item = ALL_ITEMS.filter((i) => matchPath(i.path, pathname)).sort((a, b) => score(b.path) - score(a.path))[0]
    const milestone = MILESTONES.find((m) => m.sections.some((s) => s.items.includes(item)))
    const section = milestone?.sections.find((s) => s.items.includes(item))
    return { item, milestone, section, parent: ALL_ITEMS.find((i) => i.path === item?.parent), activePath: item?.parent ?? item?.path }
  }, [pathname])
}
