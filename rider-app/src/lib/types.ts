/** The answers of the API that a rider needs (backend/src/sales, logistics, auth). */
export interface Me { id: string; name: string; email: string; roles: string[]; mustChangePassword: boolean }
export interface Rider { id: string; name: string; mobile: string; vehicle: string | null; onDuty: boolean; workStartedAt: string | null; cashInHand: number; position: { lat: number; lng: number; at: string } | null }
export interface List<T> { total: number; rows: T[] }
interface Person { id: string; name: string; mobile: string }
export interface Address { label: string; line: string; locality: string; pin: string; lat: number | null; lng: number | null }

export type PickupStatus = 'Requested' | 'Assigned' | 'On the way' | 'Picked up' | 'Handed over at Hub' | 'Failed attempt' | 'Cancelled'
export interface Pickup { id: string; code: string; status: PickupStatus; services: string[]; scheduledAt: string; riderId: string | null; hubId: string; estWeightKg: number | null; failReason: string; bag: { code: string; bags: number; received: number | null } | null; customer: Person; address: Address }
export type DeliveryStatus = 'To schedule' | 'Scheduled' | 'Out for delivery' | 'Delivered' | 'Failed attempt' | 'Cancelled'
export interface Delivery { id: string; code: string; orderCode: string; status: DeliveryStatus; riderId: string | null; pickFromId: string; scheduledAt: string | null; otpIssued: boolean; receivedBy: string; deliveredAt: string | null; due: number; garments: number; customer: Person & { type: 'Retail' | 'B2B' }; address: Address; attempts: { at: string; reason: string }[] }
export type TransferStatus = 'Scheduled' | 'In transit' | 'Arrived' | 'Count mismatch' | 'Completed' | 'Cancelled'
export interface Transfer { id: string; code: string; kind: 'Spoke → Hub' | 'Hub → Spoke'; fromId: string; toId: string; riderId: string; status: TransferStatus; expectedBags: number; receivedBags: number | null; scheduledAt: string; receivedAt: string | null; orders: { id: string; code: string; packages: number }[] }

export interface Place { id: string; name: string; type: 'Hub' | 'Spoke'; address: string; locality: string; pin: string; phone: string }
/** The part of the panel's data that is used here. */
export interface PanelData { data: { locations: Place[]; company: { supportPhone: string }[] } }
export interface Notification { id: number; title: string; body: string; link: string; at: string; read: boolean }
