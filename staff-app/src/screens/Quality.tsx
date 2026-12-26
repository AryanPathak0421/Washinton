import { ScanLine, ShieldCheck } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { Button, Empty, Loading, Page, Rows, Tabs } from '@/components/ui'
import { useApi } from '@/lib/api'
import type { Garment, List } from '@/lib/types'
import { GarmentRow } from './Orders'

export function Quality() {
  const [q, setQ] = useSearchParams(), failed = q.get('show') === 'failed', a = useApi<List<Garment>>('/garments?stage=QC&qcStatus=Pending&limit=200', 30), b = useApi<List<Garment>>('/garments?stage=QC&qcStatus=Failed&limit=200', 30), { data, error, reload } = failed ? b : a
  return (
    <Page title="Quality check" back="/" foot={!failed && !!data?.rows.length && <Button icon={ScanLine} to="/scan">Scan a garment</Button>}>
      <Tabs label="Show" options={[{ value: 'wait', label: `To check ${a.data?.total ?? ''}` }, { value: 'failed', label: `Not good ${b.data?.total ?? ''}` }]} value={failed ? 'failed' : 'wait'} onValue={(v) => setQ(v === 'failed' ? { show: 'failed' } : {}, { replace: true })} />
      {!data ? <Loading error={error} retry={reload} /> : data.rows.length ? <Rows>{data.rows.map((g) => <GarmentRow key={g.id} g={g} note={failed ? `${g.code}: ${g.qcReason}` : `${g.code}, ${g.service}`} />)}</Rows> : <Empty icon={ShieldCheck} title={failed ? 'No garment failed' : 'Nothing to check'}>{failed ? undefined : 'Garments come here after finishing.'}</Empty>}
    </Page>
  )
}
