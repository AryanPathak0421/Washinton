import { useEffect, useState } from 'react'
import { callBlob } from '@/services/api'
import type { Garment } from '@/types'

/** Condition photos are private, so each one is fetched with the person's own sign-in. */
function Photo({ garmentId, id, n }: { garmentId: string; id: string; n: number }) {
  const [url, setUrl] = useState(''), [failed, setFailed] = useState(false)
  useEffect(() => {
    let made = '', gone = false
    callBlob(`/garments/${garmentId}/photos/${id}`).then((b) => { if (!gone) setUrl(made = URL.createObjectURL(b)) }).catch(() => { if (!gone) setFailed(true) })
    return () => { gone = true; if (made) URL.revokeObjectURL(made) }
  }, [garmentId, id])
  if (!url) return <span className="grid size-20 place-items-center rounded-lg border bg-canvas text-center text-xs text-ink-mute">{failed ? 'Not available' : 'Loading'}</span>
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Condition ${n}`} className="size-20 rounded-lg border object-cover" /></a>
}
export const GarmentPhotos = ({ g }: { g: Garment }) => (g.photos.length ? <div className="flex flex-wrap gap-2">{g.photos.map((id, i) => <Photo key={id} garmentId={g.id} id={id} n={i + 1} />)}</div> : <p className="text-ink-mute">No photos yet.</p>)

/** Makes a phone photo small enough to send on a weak network, and still sharp enough to show a stain. */
export async function shrink(file: File): Promise<Blob> {
  try {
    const image = await createImageBitmap(file), scale = Math.min(1, 1800 / Math.max(image.width, image.height)), canvas = document.createElement('canvas')
    canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale)
    const paper = canvas.getContext('2d')!
    // A see-through picture would turn black as a JPEG.
    paper.fillStyle = '#fff'; paper.fillRect(0, 0, canvas.width, canvas.height)
    paper.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', 0.85))
  } catch { return file }
}
