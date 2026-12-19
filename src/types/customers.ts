export type CustomerType = 'Retail' | 'B2B'
export type CustomerStatus = 'Active' | 'Under review' | 'Blacklisted'

/** One global profile across every city. */
export interface Customer {
  id: string
  code: string
  name: string
  type: CustomerType
  mobile: string
  altMobile: string
  email: string
  source: 'Customer PWA' | 'Store Panel' | 'Customer Care'
  status: CustomerStatus
  flagReason: string
  createdAt: string
  prepaidBalance: number
  loyaltyPoints: number
  whatsappConsent: boolean
  b2b?: { gstin: string; contactPerson: string; creditLimit: number; paymentTermsDays: number; billingCycle: string }
}

export interface Address {
  id: string
  customerId: string
  label: 'Home' | 'Office' | 'Gym' | 'Other'
  line: string
  locality: string
  pin: string
  cityId: string
  isDefault: boolean
}

export interface FollowUp { at: string; by: string; note: string; nextAt: string | null }

export interface Enquiry {
  id: string
  code: string
  name: string
  mobile: string
  email: string
  cityId: string
  locality: string
  pin: string
  services: string[]
  source: 'Phone call' | 'WhatsApp' | 'Walk-in' | 'Website' | 'Referral'
  status: 'New' | 'Follow-up' | 'Converted' | 'Closed'
  notes: string
  createdAt: string
  nextFollowUpAt: string | null
  followUps: FollowUp[]
}

export type PickupStatus = 'Requested' | 'Assigned' | 'On the way' | 'Picked up' | 'Handed over at Hub' | 'Failed attempt' | 'Cancelled'

export interface TimelineEvent { at: string; title: string; by: string; note?: string; internal?: boolean }

/** A request only. It becomes an order after Hub intake, under a separate Order ID. */
export interface PickupRequest {
  id: string
  code: string
  customerId: string
  addressId: string
  cityId: string
  hubId: string
  spokeId: string | null
  source: 'Customer PWA' | 'Customer Care' | 'Store Panel'
  status: PickupStatus
  services: string[]
  scheduledAt: string
  createdAt: string
  riderId: string | null
  orderId: string | null
  bagId: string | null
  estWeightKg: number | null
  estAmount: number | null
  failReason: string
  timeline: TimelineEvent[]
}

export type IntakeRoute = 'Home Pickup' | 'Hub Walk-in' | 'Spoke Walk-in'
export type Fulfilment = 'Home Delivery' | 'Hub Collection' | 'Spoke Collection'

export const ORDER_STAGES = [
  'Received at Spoke', 'In Transit to Hub', 'Inspection', 'Awaiting Approval', 'In Production',
  'Quality Control', 'Packing', 'Ready', 'Out for Delivery', 'Delivered', 'Returned Unprocessed', 'Cancelled',
] as const
export type OrderStage = (typeof ORDER_STAGES)[number]

export interface Order {
  id: string
  code: string
  customerId: string
  cityId: string
  hubId: string
  receivingLocationId: string
  pickupId: string | null
  intake: IntakeRoute
  fulfilment: Fulfilment
  /** Spoke for Spoke collection, address for home delivery. */
  destinationId: string
  stage: OrderStage
  services: string[]
  garmentCount: number
  bagCount: number
  weightKg: number
  amount: number
  paid: number
  createdAt: string
  /** Promised date entered by staff. null = not promised yet. */
  dueAt: string | null
  closedAt: string | null
  locality: string
  pin: string
  cancelRequest: string
  linkedOrderId: string | null
  timeline: TimelineEvent[]
}

export interface QuotationLine { garment: string; service: string; qty: number; amount: number }
export type ApprovalChannel = 'Customer PWA' | 'Secure WhatsApp link' | 'Customer Care (verbal)'

export interface Quotation {
  id: string
  code: string
  orderId: string
  customerId: string
  cityId: string
  version: number
  status: 'Draft' | 'Sent' | 'Approved' | 'Rejected' | 'Superseded'
  lines: QuotationLine[]
  total: number
  riderEstimate: number | null
  changeReason: string
  createdAt: string
  decidedAt: string | null
  channel: ApprovalChannel | null
  recordedBy: string
}
