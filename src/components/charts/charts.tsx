import clsx from 'clsx'
import { Table2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, EmptyState, IconButton } from '@/components/ui/primitives'

export interface Series { key: string; label: string; color: string }
export const PALETTE = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']
type Datum = Record<string, string | number>
type Format = (v: number) => string
const plain: Format = (v) => v.toLocaleString('en-IN')
const axis = { tickLine: false, axisLine: false, tick: { fill: 'var(--chart-axis)', fontSize: 12 } } as const

function Tip({ active, payload, label, series, format }: { active?: boolean; payload?: readonly { dataKey?: unknown; value?: unknown }[]; label?: ReactNode; series: Series[]; format: Format }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-lg border bg-white px-3 py-2 text-[13px] shadow-pop">
      <p className="mb-1 text-xs text-ink-mute">{label}</p>
      {series.map((s) => { const p = payload.find((x) => x.dataKey === s.key); return p && <p key={s.key} className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: s.color }} /><span className="text-ink-soft">{s.label}</span><span className="tnum ml-auto pl-4 font-semibold">{format(Number(p.value))}</span></p> })}
    </div>
  )
}
const Legend = ({ series }: { series: Series[] }) => series.length < 2 ? null : <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-soft">{series.map((s) => <span key={s.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.label}</span>)}</div>

interface ChartCardProps { title: string; description?: string; data: Datum[]; x: string; xLabel: string; series: Series[]; format?: Format; kind: 'area' | 'bar' | 'stacked' | 'rows'; height?: number; actions?: ReactNode; className?: string; tickFormat?: Format }
/** Every chart ships with hover values and a table view of the same numbers. */
export function ChartCard({ title, description, data, x, xLabel, series, format = plain, tickFormat = format, kind, height = 240, actions, className }: ChartCardProps) {
  const [table, setTable] = useState(false)
  const empty = !data.some((d) => series.some((s) => Number(d[s.key]) > 0))
  const rowsHeight = kind === 'rows' ? Math.max(120, data.length * 34) : height
  return (
    <Card title={title} description={description} className={clsx('flex flex-col [&>div]:flex [&>div]:flex-1 [&>div]:flex-col', className)} actions={<>{actions}<IconButton icon={Table2} label={table ? 'Show chart' : 'Show as table'} aria-pressed={table} onClick={() => setTable(!table)} className={table ? 'bg-brand-50 !text-brand-800' : ''} /></>}>
      {empty ? <EmptyState title="No activity in this view">Widen the date range or choose another location.</EmptyState> : table ? (
        <div className="scroll-slim max-h-72 overflow-auto"><table className="w-full text-left"><thead><tr className="border-b text-xs text-ink-mute"><th className="py-1.5 pr-3 font-medium">{xLabel}</th>{series.map((s) => <th key={s.key} className="py-1.5 pl-3 text-right font-medium">{s.label}</th>)}</tr></thead><tbody>{data.map((d) => <tr key={String(d[x])} className="border-b last:border-0"><td className="py-1.5 pr-3">{d[x]}</td>{series.map((s) => <td key={s.key} className="tnum py-1.5 pl-3 text-right">{format(Number(d[s.key] ?? 0))}</td>)}</tr>)}</tbody></table></div>
      ) : (
        <>
          <Legend series={series} />
          <div className="relative flex-1" style={{ minHeight: rowsHeight }} role="img" aria-label={`${title}. Use “Show as table” for the values.`}>
            <div className="absolute inset-0" style={kind === 'rows' ? { height: rowsHeight } : undefined}><ResponsiveContainer width="100%" height="100%" minWidth={0}>
              {kind === 'area' ? (
                <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey={x} {...axis} minTickGap={28} tickMargin={8} /><YAxis {...axis} width={54} tickFormatter={tickFormat} />
                  <Tooltip cursor={{ stroke: 'var(--chart-axis)', strokeDasharray: '3 3' }} content={(p) => <Tip {...p} series={series} format={format} />} />
                  {series.map((s) => <Area key={s.key} dataKey={s.key} name={s.label} type="monotone" stroke={s.color} strokeWidth={2} fill={s.color} fillOpacity={series.length > 1 ? 0 : 0.08} activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />)}
                </AreaChart>
              ) : kind === 'rows' ? (
                <BarChart data={data} layout="vertical" margin={{ top: 0, right: 56, left: 0, bottom: 0 }} barCategoryGap={8}>
                  <XAxis type="number" hide /><YAxis type="category" dataKey={x} {...axis} width={128} interval={0} />
                  <Tooltip cursor={{ fill: 'var(--color-canvas)' }} content={(p) => <Tip {...p} series={series} format={format} />} />
                  {series.map((s) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[0, 4, 4, 0]} maxBarSize={16} isAnimationActive={false}><LabelList dataKey={s.key} position="right" formatter={(v) => format(Number(v))} style={{ fill: 'var(--color-ink-soft)', fontSize: 12 }} /></Bar>)}
                </BarChart>
              ) : (
                <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="28%">
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey={x} {...axis} minTickGap={12} tickMargin={8} /><YAxis {...axis} width={54} tickFormatter={tickFormat} allowDecimals={false} />
                  <Tooltip cursor={{ fill: 'var(--color-canvas)' }} content={(p) => <Tip {...p} series={series} format={format} />} />
                  {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} stroke={kind === 'stacked' ? '#fff' : undefined} strokeWidth={kind === 'stacked' ? 1.5 : 0} stackId={kind === 'stacked' ? 'a' : undefined} radius={kind === 'stacked' && i < series.length - 1 ? 0 : [4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />)}
                </BarChart>
              )}
            </ResponsiveContainer></div>
          </div>
        </>
      )}
    </Card>
  )
}
