import { ImageOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { callBlob } from '@/lib/api'
import type { Garment } from '@/lib/types'
/** Photos are private, so each one is fetched with the person's own sign-in. */
function Photo({ path, alt }: { path: string; alt: string }) {
  const [url, setUrl] = useState(''), [failed, setFailed] = useState(false)
  useEffect(() => {
    let made = '', gone = false
    callBlob(path).then((b) => { if (!gone) setUrl(made = URL.createObjectURL(b)) }, () => { if (!gone) setFailed(true) })
    return () => { gone = true; if (made) URL.revokeObjectURL(made) }
  }, [path])
  if (!url) return <span className={`grid size-24 place-items-center rounded-xl bg-line text-ink-mute ${failed ? '' : 'anim-shimmer'}`}>{failed && <ImageOff className="size-5" aria-label="Photo could not load" />}</span>
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={alt} className="size-24 rounded-xl object-cover ring-1 ring-line" /></a>
}
export const Photos = ({ g }: { g: Garment }) => <div className="flex flex-wrap gap-2">{g.photos.map((id, i) => <Photo key={id} path={`/garments/${g.id}/photos/${id}`} alt={`Condition photo ${i + 1}`} />)}</div>

/** Makes a phone photo small enough to send on a weak network, and still sharp enough to show a stain. */
export async function shrink(file: File): Promise<Blob> {
  try {
    const image = await createImageBitmap(file), scale = Math.min(1, 1800 / Math.max(image.width, image.height)), canvas = document.createElement('canvas')
    canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale)
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise((done) => canvas.toBlob((b) => done(b ?? file), 'image/jpeg', 0.85))
  } catch { return file }
}
