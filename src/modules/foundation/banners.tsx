import clsx from 'clsx'
import { ArrowDown, ArrowUp, ImagePlus, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { FormDialog, type FieldDef, type FormValues } from '@/components/data/EntityForm'
import { shrink } from '@/components/domain/photos'
import { useFeedback } from '@/components/ui/overlay'
import { Button, Card, EmptyState, IconButton, Notice, Switch, Tabs } from '@/components/ui/primitives'
import { StatusBadge } from '@/components/ui/status'
import { useCan, useCollection, useScope } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { bannerPicture, orderBanners, removeBanner, saveBanner } from '@/services/administration.service'
import type { Banner } from '@/types'
import { SERVICE_OPTIONS } from '@/utils/catalogue'
import { date, isoDay } from '@/utils/format'

const SCREENS = [{ value: 'none', label: 'Nothing' }, { value: 'book', label: 'Book a pickup' }, ...SERVICE_OPTIONS.map((s) => ({ value: `book:${s}`, label: `Book a pickup: ${s}` })), { value: 'orders', label: 'Orders' }, { value: 'bills', label: 'Bills' }, { value: 'prepaid', label: 'Prepaid balance' }, { value: 'help', label: 'Help and complaints' }]
const NAVY = '#12305a', COLOURS: Record<Banner['colour'], string> = { Blue: '#1f5fae', Mint: '#45d9a0', Amber: '#fcd34d', Violet: '#6d28d9' }
const PLACES = [{ value: 'Top', label: 'Top of the screen' }, { value: 'Spotlight', label: 'In the spotlight, further down' }]
/** Dark words on a light colour, white words on a dark one. The customer app decides in the same way. */
function isLight(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2
}
/** The colour along the upper edge of a picture, so that the head of the app runs into it. */
async function edgeColour(picture: Blob) {
  const image = await createImageBitmap(picture), canvas = document.createElement('canvas'), paper = canvas.getContext('2d')!
  canvas.width = canvas.height = 1
  paper.imageSmoothingQuality = 'high'; paper.drawImage(image, 0, 0, image.width, Math.max(1, image.height * 0.12), 0, 0, 1, 1); image.close()
  return `#${[...paper.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}
const stateOf = (b: Banner, today: string) => (!b.active ? 'Off' : b.endsOn && b.endsOn < today ? 'Ended' : b.startsOn && b.startsOn > today ? 'Scheduled' : 'Showing')
const TONE = { Off: 'neutral', Ended: 'neutral', Scheduled: 'blue', Showing: 'green' } as const

/** As in the customer app, so nobody has to open the app to check. */
function Preview({ b, image }: { b: Pick<Banner, 'title' | 'body' | 'button' | 'colour' | 'showText' | 'place' | 'tint'>; image: string | null }) {
  const colour = image ? b.tint ?? NAVY : COLOURS[b.colour], light = isLight(colour), top = b.place === 'Top'
  return (
    <div className={clsx('w-full max-w-[350px] overflow-hidden', light ? 'text-brand-950' : 'text-white', top ? 'rounded-b-3xl' : 'rounded-3xl')} style={{ background: colour }}>
      {top && <div className="px-4 pt-3 pb-2" aria-hidden><div className="flex items-center justify-between"><span className="space-y-1.5"><span className="block h-2.5 w-28 rounded-full bg-current opacity-60" /><span className="block h-1.5 w-40 rounded-full bg-current opacity-35" /></span><span className="size-7 rounded-full bg-white" /></div><span className="mt-3 block h-7 rounded-full bg-white" /></div>}
      <div className="relative flex h-44 flex-col justify-center px-4">
        {image ? <img src={image} alt="" className="absolute inset-0 size-full object-cover" /> : <span className="absolute top-1/2 -right-8 size-52 -translate-y-1/2 bg-[radial-gradient(closest-side,rgb(255_255_255/0.28),transparent)]" />}
        {image && b.showText && <span className="absolute inset-0" style={{ background: `linear-gradient(90deg, ${colour} 8%, ${colour}d9 42%, ${colour}00 78%)` }} />}
        {image && top && <span className="absolute inset-x-0 top-0 h-12" style={{ background: `linear-gradient(${colour}, ${colour}00)` }} />}
        {(!image || b.showText) && <div className="relative max-w-[62%]"><p className="text-xl leading-[1.15] font-bold tracking-tight text-balance break-words">{b.title || 'Your title'}</p>{b.body && <p className="mt-1.5 text-xs leading-snug break-words opacity-90">{b.body}</p>}{b.button && <span className={clsx('mt-3 inline-block rounded-full px-3.5 py-1.5 text-xs font-semibold', light ? 'bg-brand-950 text-white' : 'bg-white text-brand-950')}>{b.button}</span>}</div>}
      </div>
    </div>
  )
}

export function Banners() {
  const all = useCollection('banners'), cities = useCollection('cities'), { cityId } = useScope(), editable = useCan()('Company settings', 'edit'), { attempt, confirm } = useFeedback(), [dialog, setDialog] = useState<Banner | 'new' | null>(null), [tab, setTab] = useState('Top'), today = isoDay(new Date())
  const rows = all.filter((b) => cityId === 'all' || !b.cityId || b.cityId === cityId), now = rows.filter((b) => ['Showing', 'Scheduled'].includes(stateOf(b, today))), off = rows.filter((b) => !now.includes(b)), at = (place: string) => now.filter((b) => b.place === place), list = tab === 'off' ? off : at(tab)
  const swap = (a: Banner, b: Banner) => attempt(() => orderBanners(all.map((x) => (x.id === a.id ? b.id : x.id === b.id ? a.id : x.id))))
  const days = (b: Banner) => (b.startsOn && b.endsOn ? `${date(b.startsOn)} to ${date(b.endsOn)}` : b.startsOn ? `from ${date(b.startsOn)}` : b.endsOn ? `until ${date(b.endsOn)}` : 'every day')
  return (
    <Page actions={editable && <Button variant="primary" icon={Plus} onClick={() => setDialog('new')}>Add banner</Button>}>
      <Card title="On the first screen of the customer app" description="The first one shows when the app opens. The others follow by themselves, or with a swipe.">
        <Tabs items={[{ value: 'Top', label: 'Top of the screen', count: at('Top').length }, { value: 'Spotlight', label: 'In the spotlight', count: at('Spotlight').length }, { value: 'off', label: 'Off and ended', count: off.length }]} value={tab} onChange={setTab} />
        {!list.length ? <EmptyState title={tab === 'off' ? 'Nothing here' : 'No banner is showing'} action={editable && tab !== 'off' && <Button icon={Plus} onClick={() => setDialog('new')}>Add banner</Button>}>{tab === 'Top' ? 'Until you add one, the app shows its own: “Fresh clothes, door to door”.' : tab === 'Spotlight' ? 'The app leaves this row out.' : 'Banners that are switched off or past their last day are kept here.'}</EmptyState> : (
          <ul className="divide-y">{list.map((b, i) => (
            <li key={b.id} className="flex flex-wrap items-center gap-5 py-5">
              <div className="w-full max-w-[350px]"><Preview b={b} image={b.image && bannerPicture.url(b.image)} /></div>
              <div className="min-w-52 flex-1 space-y-1.5"><div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{b.title}</span><StatusBadge status={stateOf(b, today)} tone={TONE[stateOf(b, today)]} /></div>
                <p className="text-ink-soft">{b.cityId ? cities.find((c) => c.id === b.cityId)?.name ?? '—' : 'All cities'}, {days(b)}</p><p className="text-ink-mute">Opens: {SCREENS.find((s) => s.value === (b.opens || 'none'))?.label}</p></div>
              {editable && <div className="flex items-center gap-1"><Switch label={`Show ${b.title}`} checked={b.active} onChange={(active) => attempt(() => saveBanner({ ...b, active }, b.id), active ? `${b.title} is on.` : `${b.title} is off.`)} />
                {tab !== 'off' && list.length > 1 && <><IconButton icon={ArrowUp} label={`Move ${b.title} up`} disabled={!i} onClick={() => swap(b, list[i - 1])} /><IconButton icon={ArrowDown} label={`Move ${b.title} down`} disabled={i === list.length - 1} onClick={() => swap(b, list[i + 1])} /></>}
                <IconButton icon={Pencil} label={`Edit ${b.title}`} onClick={() => setDialog(b)} /><IconButton icon={Trash2} label={`Remove ${b.title}`} onClick={async () => { if ((await confirm({ title: `Remove ${b.title}?`, body: 'It is deleted together with its picture. To only hide it, switch it off.', confirmLabel: 'Remove', danger: true })).ok) attempt(() => removeBanner(b), `${b.title} removed.`) }} /></div>}
            </li>
          ))}</ul>
        )}
      </Card>
      {dialog && <BannerDialog old={dialog === 'new' ? null : dialog} place={tab === 'Spotlight' ? 'Spotlight' : 'Top'} onClose={() => setDialog(null)} />}
    </Page>
  )
}

function BannerDialog({ old, place, onClose }: { old: Banner | null; place: Banner['place']; onClose: () => void }) {
  const cities = useCollection('cities').filter((c) => c.status !== 'Closed'), { cityId } = useScope(), id = useRef(old?.id), file = useRef<HTMLInputElement>(null)
  const defaults: FormValues = old ? { ...old, opens: old.opens || 'none', cityId: old.cityId ?? 'all', startsOn: old.startsOn ?? '', endsOn: old.endsOn ?? '' } : { title: '', body: '', button: 'Book now', colour: 'Blue', place, opens: 'book', cityId, startsOn: '', endsOn: '', showText: true }
  const [v, setV] = useState(defaults), [picked, setPicked] = useState<Blob | null>(null), [removed, setRemoved] = useState(false), [local, setLocal] = useState<string | null>(null), [tint, setTint] = useState(old?.tint ?? NAVY)
  useEffect(() => { if (!picked) { setLocal(null); return } const url = URL.createObjectURL(picked); setLocal(url); return () => URL.revokeObjectURL(url) }, [picked])
  const image = local ?? (old?.image && !removed ? bannerPicture.url(old.image) : null)
  const fields: FieldDef[] = [
    { name: 'title', label: 'Title', required: true, wide: true, maxLength: 60, placeholder: '20% off on dry cleaning' }, { name: 'body', label: 'Text', wide: true, maxLength: 120, placeholder: 'This week, on suits and sarees' },
    { name: 'place', label: 'Where', type: 'select', required: true, wide: true, options: PLACES },
    { name: 'opens', label: 'A tap opens', type: 'select', options: SCREENS, required: true }, { name: 'button', label: 'Button text', maxLength: 20, help: 'Leave it empty for no button.' },
    { name: 'cityId', label: 'City', type: 'select', required: true, options: [{ value: 'all', label: 'All cities' }, ...cities.map((c) => ({ value: c.id, label: c.name }))], help: 'By the default address of the customer.' }, { name: 'colour', label: 'Colour', type: 'select', required: true, options: Object.keys(COLOURS), help: 'Used when there is no picture.', show: () => !image },
    { name: 'startsOn', label: 'First day', type: 'date', help: 'Empty: from now.' }, { name: 'endsOn', label: 'Last day', type: 'date', help: 'Empty: until you switch it off.' },
    { name: 'showText', label: 'Write the title and text on the picture', type: 'checkbox', wide: true, help: 'Switch this off if the picture already has the words in it.', show: () => !!image },
  ]
  return (
    <FormDialog title={old ? 'Edit banner' : 'Add banner'} fields={fields} defaults={defaults} onChangeValues={setV} submitLabel="Save banner" success="Banner saved. Customers see it when they next open the app." onClose={onClose} onSubmit={async (x) => {
      const input = { title: x.title, body: x.body, button: x.button, colour: x.colour, showText: x.showText !== false, place: x.place, tint: image ? tint : null, opens: x.opens === 'none' ? '' : x.opens, cityId: x.cityId === 'all' ? null : x.cityId, startsOn: x.startsOn || null, endsOn: x.endsOn || null, active: old?.active ?? true }
      // If only the picture fails, saving again changes this banner and does not add a second one.
      id.current = (await saveBanner(input, id.current)).id
      if (picked) await bannerPicture.save(id.current, picked); else if (removed && old?.image) await bannerPicture.remove(id.current)
    }}>
      <div className="space-y-4">
      <div className="space-y-2"><p className="text-[13px] font-medium">Picture (optional)</p>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Choose a picture" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const small = await shrink(f); setPicked(small); setTint(await edgeColour(small).catch(() => NAVY)) }} />
        <div className="flex flex-wrap gap-2"><Button icon={ImagePlus} onClick={() => file.current?.click()}>{image ? 'Change picture' : 'Choose picture'}</Button>{image && <Button icon={X} onClick={() => { setPicked(null); setRemoved(true) }}>No picture</Button>}</div>
        <p className="text-xs text-ink-mute">Best size: 1400 × 720, with the main thing on the right. The edges can be cut off a little on some phones.</p>
        {image && <label className="flex items-center gap-3 pt-1"><input type="color" value={tint} onChange={(e) => setTint(e.target.value)} className="h-9 w-14 shrink-0 cursor-pointer rounded border bg-white p-1" /><span><span className="block text-[13px] font-medium">Colour around the picture</span><span className="block text-xs text-ink-mute">Taken from the picture. {v.place === 'Top' ? 'The head of the app gets this colour.' : 'It is behind the words.'}</span></span></label>}</div>
      <div className="space-y-2"><p className="text-[13px] font-medium">In the app</p><Preview b={{ title: v.title, body: v.body, button: v.button, colour: v.colour, place: v.place, tint, showText: v.showText !== false }} image={image} /></div>
      {old && !old.active && <Notice>This banner is switched off. Switch it on in the list to show it.</Notice>}
      </div>
    </FormDialog>
  )
}
