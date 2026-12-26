/** Sends where the rider is while they are on duty, so that customers and the office can follow a trip. */
import type { Point } from '@shared/maps'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ApiError, call } from './api'

let here: Point | null = null
const listeners = new Set<() => void>(), move = (p: Point | null) => { here = p; for (const l of listeners) l() }
/** Where this phone last was, newer than what the server sends back. Null off duty. */
export const useHere = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => here)
export type Sharing = 'off' | 'waiting' | 'on' | 'blocked' | 'lost'
/** Works only while the app is open on the screen: a web app gets no position in the background. */
export function useSharing(onDuty: boolean, everySeconds: number, refused: () => void): Sharing {
  const [state, setState] = useState<Sharing>('off')
  useEffect(() => {
    if (!onDuty) { setState('off'); move(null); return }
    if (!('geolocation' in navigator)) { setState('blocked'); return }
    let over = false
    setState((s) => (s === 'on' ? s : 'waiting'))
    const send = () => {
      if (document.visibilityState !== 'visible') return
      navigator.geolocation.getCurrentPosition(async ({ coords }) => {
        if (over) return
        move({ lat: coords.latitude, lng: coords.longitude })
        try { await call('POST', '/riders/me/position', { lat: coords.latitude, lng: coords.longitude }); if (!over) setState('on') } catch (e) { if (!over) setState('lost'); if (e instanceof ApiError && e.status === 422) refused() }
      }, (e) => { if (!over) setState(e.code === e.PERMISSION_DENIED ? 'blocked' : 'lost') }, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 10_000 })
    }
    send()
    const t = setInterval(send, everySeconds * 1000)
    document.addEventListener('visibilitychange', send)
    return () => { over = true; clearInterval(t); document.removeEventListener('visibilitychange', send) }
  }, [onDuty, everySeconds, refused])
  return state
}
