import { Input, Select } from '@/components/ui/primitives'
import { presetRange, RANGE_PRESETS, type DateRange } from '@/utils/range'

export function DateRangePicker({ value, onChange, allowAll = true }: { value: DateRange; onChange: (r: DateRange) => void; allowAll?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select aria-label="Date range" className="w-full sm:w-40" value={value.preset} onChange={(e) => onChange(presetRange(e.target.value, value))} options={allowAll ? RANGE_PRESETS : RANGE_PRESETS.slice(1)} />
      {value.preset === 'custom' && (
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Input aria-label="From date" type="date" className="sm:w-38" max={value.to} value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          <span className="text-ink-mute">to</span>
          <Input aria-label="To date" type="date" className="sm:w-38" min={value.from} value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} />
        </div>
      )}
    </div>
  )
}
