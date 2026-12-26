/** Drawn here, so they are sharp on every phone and also show offline. */
import type { ReactNode } from 'react'
import type { Kind } from '@/lib/tasks'

const ART: Record<Kind, ReactNode> = {
  pickup: <>
    <path d="M20 20c-10 8-15 19-13 29 1 7 6 10 13 10h24c7 0 12-3 13-10 2-10-3-21-13-29z" fill="#4b8fdb" /><path d="M20 20c-10 8-15 19-13 29 1 7 6 10 13 10h5c-9-9-9-27 2-39z" fill="#3778c4" /><path d="M18 8c5 4 9-1 14 1s9 3 14-1l-3 12H21z" fill="#6aa7e8" /><rect x="17" y="17" width="30" height="6" rx="3" fill="#ffd166" /><path d="M43 21c5 2 6 6 5 11" fill="none" stroke="#ffd166" strokeWidth="2.6" strokeLinecap="round" />
    <circle cx="34" cy="41" r="10" fill="#fff" /><path d="M34 35v12M29 42l5 5 5-5" fill="none" stroke="#1f5fae" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
  </>,
  delivery: <>
    <path d="m6 20 26-11 26 11v28L32 60 6 48z" fill="#d29a5e" /><path d="M32 31v29L6 48V20z" fill="#e8b47a" /><path d="m6 20 26 11 26-11L32 9z" fill="#f5cf9f" /><path d="m17 15.4 26 11v9l5-2v-9.200l-26-11z" fill="#fff" /><circle cx="47" cy="46" r="12" fill="#fff" /><circle cx="47" cy="46" r="10" fill="#2cc48a" /><path d="m42 46.5 3.5 3.5 7-7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </>,
  transfer: <>
    <path d="M4 17a4 4 0 0 1 4-4h28v34H4z" fill="#8b6fd6" /><path d="M36 22h11c2 0 4 1 5 3l7 11v11H36z" fill="#b9a3f0" /><path d="M40 26h7l6 10H40z" fill="#eaf6ff" /><path d="M4 43h55v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" fill="#5b3fa8" /><circle cx="17" cy="50" r="7" fill="#2a3446" /><circle cx="17" cy="50" r="3" fill="#cfd8e4" /><circle cx="48" cy="50" r="7" fill="#2a3446" /><circle cx="48" cy="50" r="3" fill="#cfd8e4" /><path d="M12 25h15m-5-5 5 5-5 5M28 36H13" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /><rect x="56" y="39" width="4" height="4" rx="1" fill="#ffd166" />
  </>,
}
export const Art = ({ of, className }: { of: Kind; className?: string }) => <svg viewBox="0 0 64 64" className={className} aria-hidden>{ART[of]}</svg>

/** The rider's scooter with the laundry box. */
export const Scooter = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 160 130" className={className} aria-hidden>
    <ellipse cx="80" cy="121" rx="70" ry="5" fill="#000" opacity=".14" />
    <rect x="12" y="24" width="54" height="44" rx="7" fill="#fff" /><path d="M12 31a7 7 0 0 1 7-7h40a7 7 0 0 1 7 7v5H12z" fill="#45d9a0" /><path d="m25 46 5 14 7-10 7 10 5-14" fill="none" stroke="#12305a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M58 70h26c5 0 8 3 9 8l2 8h9l9-46h9l-5 52c-1 7-5 11-12 11H52c-2-12-12-19-24-19-6 0-11 1-15 5 2-13 12-19 25-19z" fill="#ffb648" /><path d="M58 70h26c5 0 8 3 9 8H36c6-5 13-8 22-8z" fill="#2a3446" /><path d="M95 86h9l1-6c4 9 3 18-5 23H52c-1-7-5-12-10-15h47c3 0 5-1 6-2z" fill="#e8942a" />
    <path d="m122 42-10-14h-9" fill="none" stroke="#2a3446" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /><path d="M116 38h10a6 6 0 0 1 6 6v3h-15z" fill="#2a3446" /><circle cx="131" cy="46" r="4" fill="#ffe9a8" /><path d="m119 62 12 30" stroke="#e8942a" strokeWidth="7" strokeLinecap="round" /><path d="M116 92c4-9 12-13 24-10" fill="none" stroke="#ffb648" strokeWidth="6" strokeLinecap="round" />
    {[29, 131].map((x) => <g key={x}><circle cx={x} cy="103" r="17" fill="#2a3446" /><circle cx={x} cy="103" r="9" fill="#cfd8e4" /><circle cx={x} cy="103" r="3.5" fill="#2a3446" /></g>)}
  </svg>
)
