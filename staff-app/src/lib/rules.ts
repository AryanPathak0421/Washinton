/** Lists and small rules of the backend that the screens need to offer only what will work. The backend checks everything again. */
import type { Tone } from '@/components/ui'
import type { Garment, Section, Stage } from './types'

export const SERVICES = ['Wash & Fold', 'Wash & Iron', 'Dry Clean', 'Steam Iron', 'Shoe Care', 'Home Linen']
export const GARMENTS = ['Shirt', 'T-shirt', 'Trousers', 'Kurta', 'Saree', 'Dress', 'Mundu', 'Blazer', 'Jacket', 'Bedsheet', 'Curtain', 'Towel']
export const COLOURS = ['White', 'Black', 'Blue', 'Red', 'Green', 'Yellow', 'Grey', 'Brown', 'Pink', 'Multicolour']
export const CONDITIONS = ['No visible damage', 'Stain', 'Tear', 'Missing button', 'Faded colour', 'Loose thread']
export const CARE = ['Cold wash only', 'Do not tumble dry', 'Dry clean only', 'Do not iron']
export const QC_REASONS = ['Stain still visible', 'Poor finishing', 'Odour', 'Colour bleed', 'Damage found', 'Not fully dry']
export const PROGRAMMES = ['Normal 40°', 'Delicate 30°', 'Whites 60°', 'Dry clean']
export const SOURCES = ['Walk-in', 'Phone call', 'WhatsApp', 'Website', 'Referral']
export const EXPENSES = ['Utilities', 'Fuel', 'Maintenance', 'Local purchase', 'Packaging', 'Return cost', 'Rent', 'Other']
export const METHODS = ['Cash', 'UPI', 'Card', 'Online', 'Prepaid']

export const STAGE_TONE: Record<Stage, Tone> = { 'Received at Spoke': 'blue', 'In Transit to Hub': 'blue', Inspection: 'amber', 'Awaiting Approval': 'amber', 'In Production': 'blue', 'Quality Control': 'blue', Packing: 'blue', Ready: 'green', 'Out for Delivery': 'blue', Delivered: 'green', 'Returned Unprocessed': 'red', Cancelled: 'red' }
/** Where the garments of an order are decides the wording: the customer still has to answer a quotation, or labels are missing. */
export const STAGE_TEXT: Record<Stage, string> = { 'Received at Spoke': 'At the Spoke', 'In Transit to Hub': 'On the way to the Hub', Inspection: 'Inspection', 'Awaiting Approval': 'Waiting for approval', 'In Production': 'In production', 'Quality Control': 'Quality check', Packing: 'Packing', Ready: 'Ready', 'Out for Delivery': 'Out for delivery', Delivered: 'Delivered', 'Returned Unprocessed': 'Returned unwashed', Cancelled: 'Cancelled' }

export const FLOOR = ['Sorting', 'Washing', 'Drying', 'Finishing / Ironing']
/** The next stage of one garment, or undefined where it moves in another way: by wash batch, by QC or by packing scan. */
export const next = (g: Garment) => (g.batchId ? undefined : g.standardStage === 'Sorting' ? (g.service === 'Steam Iron' ? 'Finishing / Ironing' : undefined) : ({ Drying: 'Finishing / Ironing', 'Finishing / Ironing': 'QC' } as Record<string, string>)[g.standardStage])
export const needsWash = (g: Garment) => g.standardStage === 'Sorting' && !g.batchId && g.service !== 'Steam Iron'
export const fits = (g: Garment, s: Section) => !g.batchId && g.standardStage === s.after && g.sectionId !== s.id && (!s.hubId || s.hubId === g.hubId)
/** The care label decides which programmes are safe. */
export const suits = (g: Garment, programme: string) => (g.careRestriction === 'Dry clean only' ? programme === 'Dry clean' : g.careRestriction !== 'Cold wash only' || programme.startsWith('Delicate'))
export const what = (g: Garment) => (g.inspected ? `${g.type}, ${g.colour.toLowerCase()}` : `Garment ${g.number}`)

/** Digits only, ten at most. A pasted +91 or 0 in front is dropped. */
export const tenDigits = (v: string) => { const d = v.replace(/\D/g, ''); return (d.length > 10 ? d.replace(/^(0091|91|0)/, '') : d.replace(/^0+/, '')).slice(0, 10) }
export const mobileError = (d: string) => (d && !/^[6-9]/.test(d) ? 'A mobile number starts with 6, 7, 8 or 9.' : d.length < 10 ? `Enter all 10 digits.${d ? ` ${10 - d.length} more to go.` : ''}` : '')
export const fullMobile = (d: string) => `+91 ${d.slice(0, 5)} ${d.slice(5)}`
/** An amount with at most two decimals, or null. */
export const amount = (v: string) => (/^\d+(\.\d{1,2})?$/.test(v.trim()) ? Number(v) : null)
export const total = (list: number[]) => list.reduce((s, v) => s + Math.round(v * 100), 0) / 100
export const whole = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v) : null)
/** What a date and time field holds is meant in Indian time, wherever the phone thinks it is. */
export const fromLocal = (v: string) => new Date(`${v}:00+05:30`).toISOString()
export const toLocal = (at: number) => new Date(at + 330 * 60_000).toISOString().slice(0, 16)
/** Each form sends its own id, so a second tap or a lost answer never saves the same thing twice. */
export const newId = () => crypto.randomUUID()
