import { ChevronRight } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useRoute } from '@/routes/useRoute'

/** Breadcrumb, title, description and actions. Text defaults to the route registry. */
export function Page({ title, description, actions, children }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const { item, milestone, section, parent } = useRoute()
  const name = typeof title === 'string' ? title : item?.label
  useEffect(() => { document.title = `${name} · Washinton` }, [name])
  return (
    <div className="space-y-5">
      <div>
        {milestone && (
          <nav aria-label="Breadcrumb" className="mb-2 text-[13px] text-ink-mute">
            <ol className="flex flex-wrap items-center gap-1">
              <li><Link to="/" className="hover:text-brand-700">Dashboard</Link></li>
              {section && section.label !== parent?.label && section.label !== name && <li className="flex items-center gap-1 max-sm:hidden"><ChevronRight className="size-3.5" aria-hidden />{section.label}</li>}
              {parent && <li className="flex items-center gap-1"><ChevronRight className="size-3.5" aria-hidden /><Link to={parent.path} className="hover:text-brand-700">{parent.label}</Link></li>}
              <li aria-current="page" className="flex items-center gap-1 text-ink-soft"><ChevronRight className="size-3.5" aria-hidden />{name}</li>
            </ol>
          </nav>
        )}
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0"><h1 className="text-[22px] leading-tight font-semibold tracking-tight">{title ?? item?.label}</h1><div className="mt-1 max-w-2xl text-ink-mute">{description ?? item?.description}</div></div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>
      {children}
    </div>
  )
}
