/** The answers of the API that the staff app uses (backend/src/sales, production, logistics, finance, stock). */
export interface Me { id: string; name: string; email: string; roles: string[]; cityId: string | null; locationId: string | null; permissions: Record<string, string[] | undefined>; mustChangePassword: boolean }
export interface List<T> { total: number; rows: T[] }
export interface Place { id: string; name: string; type: 'Hub' | 'Spoke'; cityId: string; status: string; address: string; locality: string; pin: string; phone: string }
export interface Places { cities: { id: string; name: string; pins: string[]; status: string }[]; locations: Place[]; riders: { id: string; name: string; cityId: string; onDuty: boolean }[]; supportPhone: string }
export interface Person { id: string; name: string; mobile: string }
export interface Event { at: string; title: string; by: string; note: string; internal?: boolean }

export interface Work { id: string; stage: string; state: 'Overdue' | 'Approaching limit' | 'On track' | 'No limit set'; ref: string; link: string; orderId: string | null; locationId: string; locationName: string; since: string; dueAt: string | null; responsible: string; reason: string; action: string }

export interface Address { id: string; label: string; line: string; locality: string; pin: string; cityId: string; isDefault: boolean; lat: number | null; lng: number | null }
export interface Customer { id: string; code: string; name: string; type: 'Retail' | 'B2B'; mobile: string; altMobile: string; email: string; source: string; status: 'Active' | 'Under review' | 'Blacklisted'; flagReason: string; prepaidBalance: number; whatsappConsent: boolean; b2b: { gstin: string; contactPerson: string } | null; addresses: Address[] }

export type Stage = 'Received at Spoke' | 'In Transit to Hub' | 'Inspection' | 'Awaiting Approval' | 'In Production' | 'Quality Control' | 'Packing' | 'Ready' | 'Out for Delivery' | 'Delivered' | 'Returned Unprocessed' | 'Cancelled'
export type Fulfilment = 'Home Delivery' | 'Hub Collection' | 'Spoke Collection'
export interface Order { id: string; number: number; code: string; customerId: string; cityId: string; hubId: string; receivingLocationId: string; locationId: string; intake: string; fulfilment: Fulfilment; destinationId: string; stage: Stage; services: string[]; garmentCount: number; bagCount: number; weightKg: number; amount: number; paid: number; createdAt: string; dueAt: string | null; closedAt: string | null; locality: string; pin: string; cancelRequest: string | null; approved: boolean; invoice: { id: string; code: string | null; kind: string } | null; customer: Person }
export interface OrderFull extends Order { timeline: Event[]; release: { ok: boolean; due: number; message: string } }

export interface Garment { id: string; number: number; code: string | null; orderId: string; orderCode?: string; hubId: string; type: string; colour: string; service: string; weightKg: number; stage: string; standardStage: string; sectionId: string | null; batchId: string | null; qcStatus: 'Pending' | 'Passed' | 'Failed'; qcAttempts: number; qcReason: string; packScanned: boolean; qrPrints: number; stageSince: string; condition: string; careRestriction: string; holdReason: string; inspected: boolean; photos: string[] }
export interface GarmentFull extends Garment { history: Event[] }
export interface Section { id: string; name: string; after: string; hubId: string | null }
export interface StageCount { hubId: string; standardStage: string; sectionId: string | null; garments: number; weightKg: number; oldestSince: string }
export interface Batch { id: string; code: string; hubId: string; machineId: string | null; programme: string; weightKg: number; status: 'Building' | 'Running' | 'Completed' | 'Cancelled'; createdBy: string; createdAt: string; startedAt: string | null; completedAt: string | null; garmentIds: string[] }
export interface Machine { id: string; code: string; name: string; type: string; hubId: string; capacityKg: number; status: 'Maintenance' | 'Running' | 'Available' }
export interface Packing { total: number; scanned: number; qcPassed: number; held: number; ok: boolean; garments: Garment[] }

export interface Line { garment: string; service: string; qty: number; amount: number }
export interface Quotation { id: string; code: string; orderId: string; version: number; status: 'Draft' | 'Sent' | 'Approved' | 'Rejected' | 'Superseded'; total: number; riderEstimate: number | null; changeReason: string; createdAt: string; sentAt: string | null; decidedAt: string | null; channel: string | null; lines: Line[] }

export interface Pickup { id: string; code: string; status: string; services: string[]; scheduledAt: string; riderId: string | null; hubId: string; orderId: string | null; estWeightKg: number | null; failReason: string; bag: { code: string; bags: number; received: number | null } | null; customer: Person; address: Address }
export interface Ack { employeeId: string; name: string; at: string; count: number }
export interface Transfer { id: string; code: string; kind: 'Spoke → Hub' | 'Hub → Spoke'; fromId: string; toId: string; riderId: string; status: 'Scheduled' | 'In transit' | 'Arrived' | 'Count mismatch' | 'Completed' | 'Cancelled'; expectedBags: number; receivedBags: number | null; scheduledAt: string; receivedAt: string | null; note: string; senderAck: Ack | null; receiverAck: Ack | null; orders: { id: string; code: string; packages: number }[] }
export interface Rider { id: string; name: string; mobile: string; cityId: string; status: string; onDuty: boolean; cashInHand: number }
export interface Delivery { id: string; code: string; orderId: string; riderId: string | null; scheduledAt: string | null; status: string; due: number; garments: number; address: Address; attempts: { at: string; reason: string }[] }

export interface Payment { id: string; code: string; amount: number; receivedBy: string; receivedAt: string; splits: { method: string; amount: number; ref: string }[] }
export interface Invoice { id: string; code: string | null; kind: 'Retail' | 'B2B periodic'; status: 'Draft' | 'Issued' | 'Part paid' | 'Paid' | 'Cancelled'; customerId: string; customerName: string; locationId: string; taxable: number; tax: { cgstRate: number; sgstRate: number; cgst: number; sgst: number } | null; total: number; paid: number; refunded: number; credited: number; due: number; createdAt: string; issuedAt: string | null; orders: { id: string; code: string; amount: number }[] | null }
export interface InvoiceFull extends Invoice { lines: (Line & { orderCode: string })[]; payments: Payment[]; creditNotes: { id: string; code: string | null; amount: number; reason: string; status: string }[] }
export interface Drawer { locationId: string; locationName: string; opening: number; receipts: number; riderCash: number; expenses: number; refunds: number; expected: number; lastClosedOn: string | null }
export interface Closing { id: string; locationId: string; date: string; expected: number; actual: number; transfers: number; status: 'Closed' | 'Discrepancy'; note: string; closedBy: string }

export interface Stock { itemId: string; code: string; name: string; category: string; unit: string; placeId: string; placeName: string; qty: number; minQty: number; low: boolean }
export interface Item { id: string; code: string; name: string; category: string; unit: string; status: string }
export interface StockRequest { id: string; code: string; itemId: string; itemName: string; unit: string; qty: number; fromId: string; fromName: string; toId: string; toName: string; status: 'Requested' | 'Approved' | 'Dispatched' | 'Received' | 'Rejected'; requestedBy: string; requestedAt: string; note: string; decisionNote: string }
export interface Notification { id: number; title: string; body: string; link: string; at: string; read: boolean }

export interface Enquiry { id: string; code: string; name: string; mobile: string; email: string; cityId: string; locality: string; pin: string; services: string[]; source: 'Phone call' | 'WhatsApp' | 'Walk-in' | 'Website' | 'Referral'; status: 'New' | 'Follow-up' | 'Converted' | 'Closed'; notes: string; createdAt: string; nextFollowUpAt: string | null; customerId: string | null; followUps: { at: string; by: string; note: string; nextAt: string | null }[] }
export interface Expense { id: string; code: string; locationId: string; category: string; description: string; amount: number; paidFrom: 'Cash' | 'Bank'; billAttached: boolean; raisedBy: string; raisedAt: string; status: 'Pending' | 'Awaiting Owner' | 'Approved' | 'Rejected'; decidedBy: string; decisionNote: string }
export interface Refund { id: string; code: string; orderId: string; orderCode: string; customerId: string; customerName: string; kind: 'Refund' | 'Compensation'; amount: number; reason: string; raisedBy: string; raisedAt: string; status: 'Awaiting Owner' | 'Approved' | 'Rejected' | 'Paid'; decisionNote: string }
