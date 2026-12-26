import { ImageOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { callBlob } from '@/lib/api'
/** Photos need the customer's sign-in, so they are fetched and not linked. */
export function Photo({ id, alt, className }: { id: string; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null), [failed, setFailed] = useState(false)
  useEffect(() => {
    let made = '', gone = false
    callBlob(`/customer/photos/${id}`).then((b) => { if (!gone) { made = URL.createObjectURL(b); setUrl(made) } }, () => { if (!gone) setFailed(true) })
    return () => { gone = true; if (made) URL.revokeObjectURL(made) }
  }, [id])
  return url ? <img src={url} alt={alt} className={className} /> : <span className={`grid place-items-center bg-line text-ink-mute ${failed ? '' : 'anim-shimmer'} ${className}`}>{failed && <ImageOff className="size-5" aria-label="Photo could not load" />}</span>
}
