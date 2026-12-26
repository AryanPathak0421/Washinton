/** The answers of the customer API (backend/src/customer/app.ts). */
export type Service = string
export interface About { support: { brand: string; phone: string; email: string } | null; services: Service[]; cities: { id: string; name: string; pins: string[] }[]; onlinePayments: boolean; webPushKey: string }
export interface Address { id: string; label: 'Home' | 'Office' | 'Gym' | 'Other'; line: string; locality: string; pin: string; cityId: string; isDefault: boolean; lat: number | null; lng: number | null }
export interface Me { id: string; code: string; name: string; type: 'Retail' | 'B2B'; mobile: string; altMobile: string; email: string; whatsappConsent: boolean; prepaidBalance: number; canBook: boolean; addresses: Address[]; credit: Credit | null }
/** Only for a B2B customer. `used` is what is due on bills; `unbilled` is work not billed yet. */
export interface Credit { creditLimit: number; used: number; unbilled: number; overdue: number; paymentTermsDays: number; billingCycle: string }
export interface List<T> { total: number; rows: T[] }
export interface Rider { name: string; position: { lat: number; lng: number; at: string } | null }
export type ShortAddress = Pick<Address, 'id' | 'label' | 'line' | 'locality' | 'pin' | 'lat' | 'lng'>
export interface Event { at: string; title: string }

export type PickupStatus = 'Requested' | 'Assigned' | 'On the way' | 'Picked up' | 'Handed over at Hub' | 'Failed attempt' | 'Cancelled'
export interface Pickup { id: string; code: string; status: PickupStatus; services: Service[]; scheduledAt: string; createdAt: string; orderId: string | null; reason: string; address: ShortAddress; rider: Rider | null; timeline?: Event[] }

export type OrderStatus = 'Received' | 'Awaiting Approval' | 'In process' | 'Ready' | 'Out for Delivery' | 'Delivered' | 'Returned Unprocessed' | 'Cancelled'
export interface Order { id: string; code: string; status: OrderStatus; services: Service[]; garmentCount: number; amount: number; due: number; fulfilment: 'Home Delivery' | 'Hub Collection' | 'Spoke Collection'; createdAt: string; dueAt: string | null; closedAt: string | null; needsApproval: boolean }
export interface OrderDetails extends Order {
  timeline: Event[]
  deliveryAddress: ShortAddress | null
  collectFrom: { name: string; address: string; locality: string; pin: string; phone: string } | null
  garments: { id: string; type: string | null; colour: string | null; service: Service | null; condition: string | null; onHold: string | null; photos: string[] }[]
  quotation: { id: string; code: string; status: 'Sent' | 'Approved' | 'Rejected'; total: number; changeReason: string; lines: { garment: string; service: string; qty: number; amount: number | null }[] } | null
  invoice: { id: string; code: string } | null
  delivery: { status: string; scheduledAt: string | null; deliveredAt: string | null; receivedBy: string; rider: Rider | null } | null
  /** Only while the order is on the road. */
  deliveryOtp: string | null
}
export interface SlotDay { date: string; closed: string | null; slots: { at: string; end: string; open: boolean }[] }
export interface Destination { fulfilment: Order['fulfilment']; id: string; name: string; address: string; chosen: boolean }
export interface Complaint { id: string; code: string; category: string; status: 'Open' | 'Answered' | 'Resolved'; createdAt: string; orderId: string | null; orderCode: string | null; messages: { at: string; by: string; fromCustomer: boolean; text: string }[] }
export interface Invoice { id: string; code: string; status: 'Issued' | 'Part paid' | 'Paid'; total: number; credited: number; due: number; issuedAt: string; dueAt: string | null; orders: { id: string; code: string; amount: number }[] }
export interface PrepaidTxn { id: string; type: 'Top-up' | 'Redeemed' | 'Refund'; amount: number; balanceAfter: number; at: string }
export interface Banner { id: string; title: string; body: string; button: string; colour: 'Blue' | 'Mint' | 'Amber' | 'Violet'; place: 'Top' | 'Spotlight'; tint: string | null; image: string | null; showText: boolean; opens: string }
export interface Notification { id: number; title: string; body: string; link: string; at: string; read: boolean }
