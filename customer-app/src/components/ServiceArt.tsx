/** A small picture for each service, and for paying. Drawn here, so it is sharp on every phone and also shows offline. */
import type { ReactNode } from 'react'

const ART: Record<string, ReactNode> = {
  'Wash & Fold': <>
    <rect x="11" y="6" width="42" height="53" rx="6" fill="#dbe7f5" /><rect x="11" y="6" width="42" height="12" rx="6" fill="#b9cde6" /><path d="M11 13h42v6H11z" fill="#b9cde6" /><circle cx="18.5" cy="12.5" r="2.5" fill="#1f5fae" /><rect x="25" y="10.5" width="14" height="4" rx="2" fill="#fff" /><circle cx="46" cy="12.5" r="2" fill="#2cc48a" />
    <circle cx="32" cy="38" r="16" fill="#8aa7c9" /><circle cx="32" cy="38" r="13" fill="#eaf6ff" /><path d="M19 38c4-4 8 3 13 0s9-3 13 0a13 13 0 0 1-26 0z" fill="#38a3e8" /><path d="M24 43c3-3 7 2 10-1s6-1 7 1a11 11 0 0 1-17 0z" fill="#ffd166" /><circle cx="27" cy="31" r="2" fill="#fff" /><circle cx="36" cy="30" r="3" fill="#bfe3fb" /><path d="M23 34a11 11 0 0 1 5-6" stroke="#fff" strokeWidth="2" strokeLinecap="round" fill="none" />
  </>,
  'Wash & Iron': <>
    <path d="M13 17 25 9h14l12 8v38a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4z" fill="#4b8fdb" /><path d="M13 17 25 9l-3 50h-5a4 4 0 0 1-4-4z" fill="#3778c4" /><path d="M51 17 39 9l3 50h5a4 4 0 0 0 4-4z" fill="#3778c4" /><path d="M24 7h16l-8 13z" fill="#1b4d8e" /><path d="m24 6-4 9 7 7 5-6zM40 6l4 9-7 7-5-6z" fill="#dce9f8" /><path d="M32 22v37" stroke="#2b66ac" strokeWidth="1.5" />
    <g fill="#fff"><circle cx="32" cy="28" r="1.6" /><circle cx="32" cy="37" r="1.6" /><circle cx="32" cy="46" r="1.6" /></g><path d="M37 30h8v7l-4 3-4-3z" fill="#6aa7e8" />
  </>,
  'Dry Clean': <>
    <path d="M32 13V9.5a3.5 3.5 0 1 1 3.5-3.5" fill="none" stroke="#8b95a7" strokeWidth="2.2" strokeLinecap="round" /><path d="M32 12 12 23v4h40v-4z" fill="#c99a62" /><path d="M24 17 10 24l-1 27h7l1-14v22h30V37l1 14h7l-1-27-14-7-8 6z" fill="#4c3a8c" /><path d="M17 37V26M47 37V26" stroke="#382a6c" strokeWidth="1.5" /><path d="M24 17h16l-8 24z" fill="#fff" /><path d="m30 21 2-2 2 2-1 4 2 8-3 5-3-5 2-8z" fill="#e0528b" /><path d="m24 17-4 9 5 2-2 3 9 14V41zM40 17l4 9-5 2 2 3-9 14V41z" fill="#6a55b5" /><circle cx="32" cy="50" r="1.6" fill="#cfc4f5" /><path d="M39 42h6" stroke="#cfc4f5" strokeWidth="1.8" strokeLinecap="round" />
  </>,
  'Steam Iron': <>
    <path d="M6 51c0-14 11-22 26-22h20c3 0 5 2 5.5 5L59 51z" fill="#f2843c" /><path d="M6 51c0-14 11-22 26-22h4c-13 2-21 10-22 22z" fill="#ffab6b" /><path d="M24 29c2-9 7-14 15-14h9c6 0 9 4 9 10v10h-7v-9c0-3-1-4-4-4h-8c-4 0-6 3-7 7z" fill="#5b4a45" /><rect x="4" y="51" width="56" height="6" rx="3" fill="#9aa8bb" /><circle cx="42" cy="40" r="5" fill="#fff" /><path d="m42 40 2-3" stroke="#f2843c" strokeWidth="2" strokeLinecap="round" />
    <path d="M8 34c-3-3 3-5 0-9M16 27c-3-3 3-5 0-9M10 18c-2-2 2-4 0-7" fill="none" stroke="#a9c9ea" strokeWidth="2.6" strokeLinecap="round" />
  </>,
  'Shoe Care': <>
    <path d="M6 24c6 4 13 3 17-4l5-3c4 9 11 15 22 17 6 1 9 4 9 9v4H6z" fill="#2fae7c" /><path d="M6 24c6 4 13 3 17-4l3 6C22 34 13 36 6 35z" fill="#1c8259" /><path d="M41 34c4 1 6 1 9 2 6 1 9 4 9 8H45c-1-4-2-7-4-10z" fill="#bdf0da" /><path d="M4 45h55c1 6-2 9-7 9H11c-5 0-7-3-7-9z" fill="#fff" /><path d="M4 49h55c0 3-3 5-7 5H11c-4 0-7-2-7-5z" fill="#c9d5e3" /><path d="m27 25 6-4M31 30l6-4M36 34l5-4" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /><path d="M10 40c8 1 14-1 19-6" stroke="#bdf0da" strokeWidth="2.6" strokeLinecap="round" fill="none" />
    <path d="m50 10 1.6 4.400L56 16l-4.4 1.600L50 22l-1.6-4.400L44 16l4.4-1.600z" fill="#ffd166" />
  </>,
  'Home Linen': <>
    <rect x="7" y="44" width="50" height="14" rx="7" fill="#e0637f" /><path d="M14 51h43" stroke="#b8415d" strokeWidth="2" strokeLinecap="round" /><rect x="9" y="30" width="46" height="14" rx="7" fill="#fbd5dc" /><path d="M16 37h39" stroke="#ec9fae" strokeWidth="2" strokeLinecap="round" /><rect x="11" y="16" width="42" height="14" rx="7" fill="#6fb3e8" /><path d="M18 23h35" stroke="#3d86c2" strokeWidth="2" strokeLinecap="round" />
    <path d="M35 16h9v28h-9z" fill="#fff" opacity=".45" /><path d="M20 15c0-6 4-9 9-9 0 6-3 9-9 9z" fill="#2fae7c" /><path d="M20 15c-1-4-4-6-8-6 0 4 3 6 8 6z" fill="#5fd0a2" />
  </>,
  prepaid: <>
    <rect x="14" y="8" width="34" height="24" rx="4" fill="#2cc48a" transform="rotate(-10 31 20)" /><circle cx="31" cy="20" r="6" fill="#bdf0da" /><path d="M6 24a6 6 0 0 1 6-6h36a6 6 0 0 1 6 6v28a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6z" fill="#8a5a3c" /><path d="M6 27h48v25a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6z" fill="#a9714d" /><path d="M42 36h13a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H42a7 7 0 0 1 0-14z" fill="#d29a70" /><circle cx="43" cy="43" r="2.6" fill="#fff" />
  </>,
  bills: <>
    <path d="M12 6h40v52l-6.7-4.5L38.7 58 32 53.5 25.3 58l-6.6-4.5L12 58z" fill="#fff" /><path d="M12 6h40v9H12z" fill="#38a3e8" /><path d="M19 24h16M19 31h11M19 38h14" stroke="#b9cde6" strokeWidth="2.6" strokeLinecap="round" /><path d="M40 24h5M40 31h5M40 38h5" stroke="#1f5fae" strokeWidth="2.6" strokeLinecap="round" /><circle cx="44" cy="46" r="10" fill="#2cc48a" /><path d="m39.5 46 3 3 6-6" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </>,
}
export const ServiceArt = ({ of, className }: { of: string; className?: string }) => <svg viewBox="0 0 64 64" className={className} aria-hidden>{ART[of] ?? ART['Wash & Fold']}</svg>
