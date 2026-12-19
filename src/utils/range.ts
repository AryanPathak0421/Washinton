import { isoDay } from './format'
export interface DateRange { preset: string; from: string; to: string }
export const RANGE_PRESETS = [
  { value: 'all', label: 'All dates' }, { value: '1', label: 'Today' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }, { value: 'custom', label: 'Custom range' },
]
export function presetRange(preset: string, current?: DateRange): DateRange {
  const today = isoDay(new Date())
  if (preset === 'all') return { preset, from: '', to: '' }
  if (preset === 'custom') return { preset, from: current?.from || today, to: current?.to || today }
  return { preset, from: isoDay(new Date(Date.now() - (Number(preset) - 1) * 86_400_000)), to: today }
}
export const inRange = (iso: string | null, r: DateRange) => {
  if (!r.from && !r.to) return true
  if (!iso) return false
  const d = isoDay(iso)
  return (!r.from || d >= r.from) && (!r.to || d <= r.to)
}
export const rangeLabel = (r: DateRange) => (r.preset === 'custom' ? `${r.from} to ${r.to}` : (RANGE_PRESETS.find((p) => p.value === r.preset)?.label ?? ''))
