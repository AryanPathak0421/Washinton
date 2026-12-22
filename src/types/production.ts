export const PRODUCTION_STAGES = ['Sorting', 'Washing', 'Drying', 'Finishing / Ironing', 'QC', 'Folding / Packing', 'Ready'] as const
export type ProductionStage = (typeof PRODUCTION_STAGES)[number]
/** The name of a custom section is also a valid garment stage. */
export type GarmentStage = 'Inspection' | 'Awaiting Approval' | 'Held' | ProductionStage | (string & {})
export const SECTION_PLACES = ['Sorting', 'Drying', 'Finishing / Ironing'] as const
/** An extra section on the stage board, such as starching. It is optional: garments enter only when staff add them. */
export interface CustomStage {
  id: string
  name: string
  /** The standard stage it follows. Garments come from there and then continue with that stage's next step. */
  after: (typeof SECTION_PLACES)[number]
  /** null = every Hub */
  hubId: string | null
}

export interface Garment {
  id: string
  /** Issued at the Hub after inspection AND customer approval; null until then. */
  code: string | null
  orderId: string
  hubId: string
  cityId: string
  type: string
  colour: string
  service: string
  weightKg: number
  stage: GarmentStage
  condition: string
  careRestriction: string
  photoCount: number
  inspected: boolean
  batchId: string | null
  qcStatus: 'Pending' | 'Passed' | 'Failed'
  qcAttempts: number
  qcReason: string
  packScanned: boolean
  qrPrints: number
  stageSince: string
}

export interface Bag {
  id: string
  /** One Bag ID may cover several physical bags. */
  code: string
  customerId: string
  sourceCode: string
  cityId: string
  locationId: string
  physicalBags: number
  weightKg: number
  createdBy: string
  createdAt: string
  status: 'Collected' | 'At Spoke' | 'In transit' | 'Received at Hub' | 'Emptied'
}

export interface Acknowledgement { employeeId: string; at: string; count: number }

export interface Transfer {
  id: string
  code: string
  kind: 'Rider pickup → Hub' | 'Spoke → Hub' | 'Hub → Spoke'
  fromId: string
  toId: string
  cityId: string
  riderId: string
  refs: string[]
  orderIds: string[]
  expectedBags: number
  receivedBags: number | null
  status: 'Scheduled' | 'In transit' | 'Arrived' | 'Completed' | 'Count mismatch'
  scheduledAt: string
  dispatchedAt: string | null
  receivedAt: string | null
  senderAck: Acknowledgement | null
  receiverAck: Acknowledgement | null
  note: string
}

export interface Machine {
  id: string
  code: string
  name: string
  type: 'Washer' | 'Dryer' | 'Iron station' | 'Dry-clean unit'
  hubId: string
  cityId: string
  capacityKg: number
  status: 'Available' | 'Running' | 'Maintenance'
  lastServiceOn: string
}

export interface WashBatch {
  id: string
  code: string
  hubId: string
  cityId: string
  machineId: string | null
  garmentIds: string[]
  programme: string
  status: 'Building' | 'Running' | 'Completed'
  createdAt: string
  startedAt: string | null
  completedAt: string | null
}
