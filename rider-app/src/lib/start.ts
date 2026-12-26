import { useFeedback } from '@/components/ui'
import { call, save } from './api'
import { useRider } from './tasks'

/** Starting a stop also starts the day: only a rider on duty can be seen by the customer. */
export function useStart() {
  const { attempt } = useFeedback(), { rider } = useRider(), off = rider?.onDuty === false
  return {
    label: (text: string) => (off ? `Go on duty and ${text.toLowerCase()}` : text),
    start: (path: string) => attempt(async () => { if (off) await call('POST', `/riders/${rider.id}/duty`, { onDuty: true }); await save('POST', `${path}/start`) }, 'Started. The customer can see that you are coming.'),
  }
}
