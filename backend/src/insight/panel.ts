/**
 * Everything the web panel shows, in one answer and limited to what this person may see.
 * The panel asks again after every change and once a minute. Closed work older than WINDOW is left out; the CSV exports have all of it.
 */
import { Controller, Delete, Get, HttpCode, Inject, Injectable, NotFoundException, Param } from '@nestjs/common'
import { Can, CurrentUser, PERMISSION_MODULES, can, isCompanyWide, isManager, isRiderOnly, scopeOf, type Me, type PermissionModule } from '../common/access.js'
import { audit } from '../common/audit.js'
import { whatsappConnected } from '../common/whatsapp.js'
import { onlinePayments } from '../finance/online.js'
import { Db } from '../db/db.js'
import { INVOICE, INVOICE_SCOPE } from '../finance/shared.js'
import { CashService } from '../finance/cash.js'
import { BannersService } from '../org/banners.js'
import { CompanyService } from '../org/company.js'
import { COMPLAINT, COMPLAINT_SCOPE } from '../sales/complaints.js'
import { ORDER_SCOPE } from '../sales/orders.js'
import { TIMELINE } from '../sales/shared.js'
import { PLACE_SCOPE } from '../stock/inventory.js'
import { WORK } from './work.js'

const WINDOW = `now() - interval '180 days'`
type Row = Record<string, unknown>
const AT = (t: string, place = 'location_id') => `($1::boolean OR (${t}.city_id = $2 AND ($3::text IS NULL OR ${t}.${place} = $3)))`
const RECENT_ORDER = `(o.closed_at IS NULL OR o.created_at > ${WINDOW})`
const named = (id: string) => `COALESCE((SELECT name FROM employees WHERE id = ${id}), '')`

@Injectable()
export class PanelService {
  constructor(@Inject(Db) private readonly db: Db, @Inject(CompanyService) private readonly company: CompanyService, @Inject(BannersService) private readonly banners: BannersService, @Inject(CashService) private readonly cash: CashService) {}

  async data(me: Me) {
    const scope = scopeOf(me), rider = isRiderOnly(me), db = this.db
    /** Pickups, transfers and deliveries: a rider gets only the ones given to them. */
    const mine = rider ? [false, me.cityId, null, me.id] : [...scope, null]
    const see = (module: PermissionModule, sql: string, values: unknown[] = scope): Promise<Row[]> => (can(me, module, 'view') ? db.many(sql, values) : Promise.resolve([]))
    const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
    const hours = this.company.hours(), full = can(me, 'Customers', 'view')
    /** The orders this person may open. For a rider: the ones they carry. */
    const ORDERS = rider ? `(EXISTS (SELECT 1 FROM deliveries d WHERE d.order_id = o.id AND d.rider_id = $4) OR EXISTS (SELECT 1 FROM transfer_orders x JOIN transfers t ON t.id = x.transfer_id WHERE x.order_id = o.id AND t.rider_id = $4) OR EXISTS (SELECT 1 FROM pickups p WHERE p.order_id = o.id AND p.rider_id = $4)) AND ($1::boolean IS NOT NULL OR $2::text IS NULL OR $3::text IS NULL)` : `${ORDER_SCOPE} AND $4::text IS NULL`
    const PICKUPS = `($1::boolean OR (p.city_id = $2 AND ($3::text IS NULL OR $3 IN (p.hub_id, p.spoke_id)))) AND ($4::text IS NULL OR p.rider_id = $4) AND (p.status NOT IN ('Handed over at Hub', 'Cancelled') OR p.created_at > ${WINDOW})`
    const people = `(SELECT o.customer_id FROM orders o WHERE ${ORDERS} AND ${RECENT_ORDER} UNION SELECT p.customer_id FROM pickups p WHERE ${PICKUPS})`
    const parts: Record<string, Promise<Row[]>> = {
      cities: db.many('SELECT id, code, name, state, status, manager_id AS "managerId", pins, launch_date AS "launchDate", notes FROM cities WHERE $1::boolean OR id = $2 ORDER BY created_at, name', scope.slice(0, 2)),
      locations: db.many(`SELECT id, code, name, type, city_id AS "cityId", status, address, locality, pin, phone, opened_on AS "openedOn" FROM locations WHERE $1::boolean OR city_id = $2 ORDER BY city_id, type, code`, scope.slice(0, 2)),
      // Names of colleagues are needed on every screen. Contact details need the Employees permission.
      employees: db.many(`SELECT e.id, e.code, e.name, e.city_id AS "cityId", e.location_id AS "locationId", e.status, ARRAY(SELECT r.name FROM employee_roles er JOIN roles r ON r.id = er.role_id WHERE er.employee_id = e.id ORDER BY r.sort) AS roles,
        CASE WHEN x.see THEN e.mobile ELSE '' END AS mobile, CASE WHEN x.see THEN e.email ELSE '' END AS email, e.joined_on AS "joinedOn", CASE WHEN x.see THEN e.last_active_at END AS "lastActiveAt", x.see AND e.mfa_secret IS NOT NULL AS "mfaEnabled", NOT x.see OR e.access_reviewed AS "accessReviewed",
        CASE WHEN r.employee_id IS NOT NULL THEN json_build_object('vehicle', r.vehicle, 'onDuty', r.on_duty, 'workStartedAt', r.work_started_at, 'position', CASE WHEN r.located_at IS NOT NULL AND ($5 OR e.id = $4) THEN json_build_object('lat', r.lat, 'lng', r.lng, 'at', r.located_at) END, 'cashInHand', CASE WHEN $5 OR e.id = $4 THEN r.cash_in_hand ELSE 0 END) END AS rider
        FROM employees e LEFT JOIN riders r ON r.employee_id = e.id CROSS JOIN LATERAL (SELECT e.id = $4 OR ($6::boolean AND ${AT('e')}) AS see) x WHERE $1::boolean OR e.city_id = $2 OR e.city_id IS NULL ORDER BY e.code`, [...scope, me.id, !rider && can(me, 'Delivery', 'view'), can(me, 'Employees', 'view')]),
      rolePolicies: see('Roles & permissions', `SELECT r.id, r.name AS role, r.responsibility, r.scope, COALESCE((SELECT json_object_agg(p.module, p.actions) FROM (SELECT module, json_agg(action) AS actions FROM role_permissions WHERE role_id = r.id GROUP BY module) p), '{}') AS permissions FROM roles r ORDER BY r.sort`, []).then((rows) => rows.map((r) => ({ ...r, permissions: { ...Object.fromEntries(PERMISSION_MODULES.map((m) => [m, []])), ...(r.permissions as object) } }))),
      workingDays: hours.then((h) => h.company as Row[]),
      placeHours: hours.then((h) => h.places as Row[]),
      holidays: db.many('SELECT id, name, date, kind, COALESCE(city_id, location_id) AS "placeId", reason FROM holidays ORDER BY date'),
      banners: can(me, 'Company settings', 'view') ? this.banners.list() as unknown as Promise<Row[]> : Promise.resolve([]),
      company: this.company.company().then((c) => (c ? [can(me, 'Company settings', 'view') ? c : { id: 'company', legalName: c.legalName, brandName: c.brandName, supportPhone: c.supportPhone, supportEmail: c.supportEmail, expenseApprovalLimit: null, discountApprovalLimitPct: null, cgstRate: null, sgstRate: null, pickupChargePolicy: '', showItemPrices: true, promiseDays: null, gstin: '', registeredState: '', address: '', invoicePrefix: '', creditNotePrefix: '' }] : [])),

      // With the Customers permission: every profile, because one profile works across every city. Otherwise only the people in this person's own work.
      customers: db.many(`SELECT c.id, c.code, c.name, c.type, CASE WHEN $5 OR $4::text IS NOT NULL THEN c.mobile ELSE '' END AS mobile, CASE WHEN $5 THEN c.alt_mobile ELSE '' END AS "altMobile", CASE WHEN $5 THEN c.email ELSE '' END AS email, c.source, CASE WHEN $5 THEN c.status ELSE 'Active' END AS status, CASE WHEN $5 THEN c.flag_reason ELSE '' END AS "flagReason", c.created_at AS "createdAt",
        CASE WHEN $5 THEN c.prepaid_balance ELSE 0 END AS "prepaidBalance", CASE WHEN $5 THEN c.loyalty_points ELSE 0 END AS "loyaltyPoints", c.whatsapp_consent AS "whatsappConsent",
        CASE WHEN b.customer_id IS NOT NULL AND $5 THEN json_build_object('gstin', b.gstin, 'contactPerson', b.contact_person, 'creditLimit', b.credit_limit, 'paymentTermsDays', b.payment_terms_days, 'billingCycle', b.billing_cycle) END AS b2b
        FROM customers c LEFT JOIN b2b_accounts b ON b.customer_id = c.id WHERE $5 OR c.id IN ${people} ORDER BY c.created_at DESC, c.id`, [...mine, full]),
      addresses: db.many(`SELECT a.id, a.customer_id AS "customerId", a.label, CASE WHEN $5 OR $4::text IS NOT NULL THEN a.line ELSE '' END AS line, a.locality, a.pin, a.city_id AS "cityId", a.is_default AS "isDefault", a.removed_at IS NOT NULL AS removed, CASE WHEN $5 OR $4::text IS NOT NULL THEN a.lat END AS lat, CASE WHEN $5 OR $4::text IS NOT NULL THEN a.lng END AS lng FROM addresses a
        WHERE $5 OR a.id IN (SELECT o.delivery_address_id FROM orders o WHERE ${ORDERS} AND ${RECENT_ORDER} UNION SELECT p.address_id FROM pickups p WHERE ${PICKUPS}) ORDER BY a.is_default DESC, a.id`, [...mine, full]),
      enquiries: see('Enquiries', `SELECT e.id, e.code, e.name, e.mobile, e.email, e.city_id AS "cityId", e.locality, e.pin, e.services, e.source, e.status, e.notes, e.created_at AS "createdAt", e.next_follow_up_at AS "nextFollowUpAt", COALESCE((SELECT json_agg(json_build_object('at', f.at, 'by', f.by, 'note', f.note, 'nextAt', f.next_at) ORDER BY f.id DESC) FROM enquiry_follow_ups f WHERE f.enquiry_id = e.id), '[]') AS "followUps"
        FROM enquiries e WHERE ($1::boolean OR e.city_id = $2) AND (e.status IN ('New', 'Follow-up') OR e.created_at > ${WINDOW}) ORDER BY e.created_at DESC, e.id`, scope.slice(0, 2)),
      complaints: see('Enquiries', `${COMPLAINT} WHERE ${COMPLAINT_SCOPE} AND (x.status <> 'Resolved' OR x.created_at > ${WINDOW}) ORDER BY x.created_at DESC, x.id`, scope.slice(0, 2)),
      pickups: see('Pickups', `SELECT p.id, p.code, p.customer_id AS "customerId", p.address_id AS "addressId", p.city_id AS "cityId", p.hub_id AS "hubId", p.spoke_id AS "spokeId", p.source, p.status, p.services, p.scheduled_at AS "scheduledAt", p.created_at AS "createdAt", p.rider_id AS "riderId", p.order_id AS "orderId", p.bag_id AS "bagId", p.est_weight_kg AS "estWeightKg", p.est_amount AS "estAmount", p.fail_reason AS "failReason", ${TIMELINE('pickup_id', 'p.id')} AS timeline
        FROM pickups p WHERE ${PICKUPS} ORDER BY p.created_at DESC, p.id`, mine),
      orders: db.many(`SELECT o.id, o.number, o.code, o.customer_id AS "customerId", o.city_id AS "cityId", o.hub_id AS "hubId", o.receiving_location_id AS "receivingLocationId", o.location_id AS "locationId", (SELECT p.id FROM pickups p WHERE p.order_id = o.id) AS "pickupId", o.intake, o.fulfilment, COALESCE(o.delivery_address_id, o.collection_location_id) AS "destinationId", o.stage, o.stage_since AS "stageSince", o.services, o.garment_count AS "garmentCount", o.bag_count AS "bagCount", o.weight_kg AS "weightKg",
        o.amount, o.paid, CASE WHEN $4::text IS NULL THEN COALESCE((SELECT r.revenue FROM order_revenue r WHERE r.order_id = o.id), 0) ELSE 0 END AS revenue, o.created_at AS "createdAt", o.due_at AS "dueAt", o.closed_at AS "closedAt", o.locality, o.pin, o.cancel_request AS "cancelRequest", o.linked_order_id AS "linkedOrderId", EXISTS (SELECT 1 FROM quotations q WHERE q.order_id = o.id AND q.status = 'Approved') AS approved, CASE WHEN $4::text IS NULL THEN ${TIMELINE('order_id', 'o.id')} ELSE '[]' END AS timeline
        FROM orders o WHERE $5 AND ${ORDERS} AND ${RECENT_ORDER} ORDER BY o.number DESC`, [...mine, rider || can(me, 'Orders', 'view')]),
      quotations: see('Quotations', `SELECT q.id, q.code, q.order_id AS "orderId", o.customer_id AS "customerId", o.city_id AS "cityId", o.hub_id AS "hubId", o.receiving_location_id AS "receivingLocationId", q.version, q.status, q.total, q.rider_estimate AS "riderEstimate", q.change_reason AS "changeReason", q.created_at AS "createdAt", q.decided_at AS "decidedAt", q.channel, q.recorded_by AS "recordedBy", (SELECT json_agg(json_build_object('garment', l.garment, 'service', l.service, 'qty', l.qty, 'amount', l.amount) ORDER BY l.position) FROM quotation_lines l WHERE l.quotation_id = q.id) AS lines
        FROM quotations q JOIN orders o ON o.id = q.order_id WHERE ${ORDER_SCOPE} AND ${RECENT_ORDER} ORDER BY q.created_at DESC, q.id`),

      garments: see('Garments', `SELECT g.id, g.number, g.code, g.order_id AS "orderId", g.hub_id AS "hubId", g.city_id AS "cityId", g.type, g.colour, g.service, g.weight_kg AS "weightKg", COALESCE(s.name, g.stage) AS stage, g.stage AS "standardStage", g.stage_since AS "stageSince", g.condition, g.care_restriction AS "careRestriction", g.hold_reason AS "holdReason", g.inspected, g.batch_id AS "batchId", g.qc_status AS "qcStatus", g.qc_attempts AS "qcAttempts", g.qc_reason AS "qcReason", g.pack_scanned AS "packScanned", g.qr_prints AS "qrPrints",
        ARRAY(SELECT p.id FROM garment_photos p WHERE p.garment_id = g.id ORDER BY p.created_at) AS photos FROM garments g JOIN orders o ON o.id = g.order_id LEFT JOIN production_sections s ON s.id = g.section_id WHERE ${ORDER_SCOPE} AND ${RECENT_ORDER} ORDER BY o.number DESC, g.number`),
      bags: db.many(`SELECT b.id, b.code, b.customer_id AS "customerId", COALESCE(o.code, p.code, '') AS "sourceCode", b.city_id AS "cityId", b.location_id AS "locationId", b.physical_bags AS "physicalBags", b.weight_kg AS "weightKg", b.created_by AS "createdBy", b.created_at AS "createdAt", b.status
        FROM bags b LEFT JOIN orders o ON o.id = b.order_id LEFT JOIN pickups p ON p.bag_id = b.id WHERE CASE WHEN $4::text IS NULL THEN $5 AND ${AT('b')} ELSE p.rider_id = $4 END AND (b.status <> 'Emptied' OR b.created_at > ${WINDOW}) ORDER BY b.created_at DESC, b.id`, [...mine, can(me, 'Orders', 'view')]),
      transfers: see('Transfers', `SELECT * FROM (SELECT t.id, NULL AS "pickupId", t.code, t.kind, t.from_id AS "fromId", t.to_id AS "toId", t.city_id AS "cityId", t.rider_id AS "riderId", ARRAY(SELECT o.code FROM transfer_orders x JOIN orders o ON o.id = x.order_id WHERE x.transfer_id = t.id ORDER BY o.number) AS refs, ARRAY(SELECT x.order_id FROM transfer_orders x WHERE x.transfer_id = t.id) AS "orderIds", t.expected_bags AS "expectedBags", t.received_bags AS "receivedBags", t.status, t.scheduled_at AS "scheduledAt", t.dispatched_at AS "dispatchedAt", t.received_at AS "receivedAt",
          CASE WHEN t.sender_id IS NOT NULL THEN json_build_object('employeeId', t.sender_id, 'name', ${named('t.sender_id')}, 'at', t.dispatched_at, 'count', t.expected_bags) END AS "senderAck", CASE WHEN t.receiver_id IS NOT NULL THEN json_build_object('employeeId', t.receiver_id, 'name', ${named('t.receiver_id')}, 'at', t.received_at, 'count', t.received_bags) END AS "receiverAck", t.note
          FROM transfers t WHERE ($1::boolean OR (t.city_id = $2 AND ($3::text IS NULL OR $3 IN (t.from_id, t.to_id)))) AND ($4::text IS NULL OR t.rider_id = $4) AND t.status <> 'Cancelled' AND (t.status <> 'Completed' OR t.created_at > ${WINDOW})
        UNION ALL SELECT p.id, p.id, p.code, 'Rider pickup → Hub', p.address_id, p.hub_id, p.city_id, p.rider_id, ARRAY[b.code], CASE WHEN p.order_id IS NULL THEN '{}' ELSE ARRAY[p.order_id] END, b.physical_bags, p.received_bags, CASE WHEN p.order_id IS NOT NULL THEN 'Completed' WHEN p.received_bags IS NOT NULL THEN 'Count mismatch' ELSE 'In transit' END, p.scheduled_at, b.created_at, o.created_at,
          json_build_object('employeeId', p.rider_id, 'name', ${named('p.rider_id')}, 'at', b.created_at, 'count', b.physical_bags), CASE WHEN o.id IS NOT NULL THEN json_build_object('employeeId', '', 'name', COALESCE((SELECT e.by FROM timeline_events e WHERE e.order_id = o.id ORDER BY e.id LIMIT 1), ''), 'at', o.created_at, 'count', p.received_bags) END, ''
          FROM pickups p JOIN bags b ON b.id = p.bag_id LEFT JOIN orders o ON o.id = p.order_id WHERE ${PICKUPS}) t ORDER BY t."scheduledAt" DESC, t.id`, mine),
      machines: see('Production', `SELECT m.id, m.code, m.name, m.type, m.hub_id AS "hubId", m.city_id AS "cityId", m.capacity_kg AS "capacityKg", CASE WHEN EXISTS (SELECT 1 FROM batches b WHERE b.machine_id = m.id AND b.status = 'Running') THEN 'Running' WHEN m.maintenance THEN 'Maintenance' ELSE 'Available' END AS status, m.last_service_on AS "lastServiceOn" FROM machines m WHERE ${AT('m', 'hub_id')} ORDER BY m.code`),
      customStages: see('Production', 'SELECT s.id, s.name, s.after, s.hub_id AS "hubId" FROM production_sections s LEFT JOIN locations l ON l.id = s.hub_id WHERE s.hub_id IS NULL OR $1::boolean OR l.city_id = $2 ORDER BY s.created_at DESC', scope.slice(0, 2)),
      batches: see('Production', `SELECT b.id, b.code, b.hub_id AS "hubId", b.city_id AS "cityId", b.machine_id AS "machineId", ARRAY(SELECT x.garment_id FROM batch_garments x WHERE x.batch_id = b.id) AS "garmentIds", b.programme, b.weight_kg AS "weightKg", b.status, b.created_at AS "createdAt", b.started_at AS "startedAt", b.completed_at AS "completedAt" FROM batches b WHERE ${AT('b', 'hub_id')} AND b.status <> 'Cancelled' AND (b.status <> 'Completed' OR b.created_at > ${WINDOW}) ORDER BY b.created_at DESC, b.id`),
      deliveries: see('Delivery', `SELECT d.id, d.code, d.order_id AS "orderId", o.customer_id AS "customerId", o.city_id AS "cityId", o.hub_id AS "hubId", o.receiving_location_id AS "receivingLocationId", d.rider_id AS "riderId", COALESCE(d.scheduled_at, o.due_at, o.stage_since) AS "scheduledAt", d.status, d.otp IS NOT NULL AS "otpSent", d.status = 'Delivered' AS "otpVerified", d.received_by AS "receivedBy", d.delivered_at AS "deliveredAt", COALESCE((SELECT json_agg(json_build_object('at', a.at, 'reason', a.reason, 'by', a.by) ORDER BY a.id) FROM delivery_attempts a WHERE a.delivery_id = d.id), '[]') AS attempts
        FROM deliveries d JOIN orders o ON o.id = d.order_id WHERE ${ORDER_SCOPE} AND ($4::text IS NULL OR d.rider_id = $4) AND d.status <> 'Cancelled' AND ${RECENT_ORDER} ORDER BY d.created_at DESC, d.id`, mine),

      invoices: see('Billing', `SELECT v.id, COALESCE(v.code, 'Draft') AS code, v.kind, v.status, v."customerId", v."cityId", v."locationId", v.taxable, v.tax, v.total, v.paid, v.refunded, v.credited, v.due, v.owed, v."createdAt", v."issuedAt", v."dueAt", CASE WHEN v.kind = 'Retail' THEN v.orders->0->>'id' END AS "orderId", v.orders FROM (${INVOICE} WHERE ${INVOICE_SCOPE}) v WHERE v.due > 0 OR v.owed > 0 OR v.status = 'Draft' OR v."createdAt" > ${WINDOW} ORDER BY v."createdAt" DESC, v.id`),
      payments: see('Billing', `SELECT p.id, p.code, p.invoice_id AS "invoiceId", p.customer_id AS "customerId", p.city_id AS "cityId", p.location_id AS "locationId", p.amount, p.received_at AS "receivedAt", p.received_by AS "receivedBy", (SELECT json_agg(json_build_object('method', s.method, 'amount', s.amount, 'ref', s.ref) ORDER BY s.position) FROM payment_splits s WHERE s.payment_id = p.id) AS splits FROM payments p JOIN invoices v ON v.id = p.invoice_id WHERE ${INVOICE_SCOPE} AND p.received_at > ${WINDOW} ORDER BY p.received_at DESC, p.id`),
      prepaidTxns: see('Billing', `SELECT id, customer_id AS "customerId", type, amount, balance_after AS "balanceAfter", method, ref, by, at FROM prepaid_txns WHERE at > ${WINDOW} ORDER BY at DESC, id`, []),
      creditNotes: see('Billing', `SELECT n.id, COALESCE(n.code, 'Draft') AS code, n.invoice_id AS "invoiceId", v.customer_id AS "customerId", v.city_id AS "cityId", n.amount, n.reason, COALESCE(n.issued_at, n.created_at) AS "issuedAt", n.status FROM credit_notes n JOIN invoices v ON v.id = n.invoice_id WHERE ${INVOICE_SCOPE} AND (n.status = 'Draft' OR n.created_at > ${WINDOW}) ORDER BY n.created_at DESC, n.id`),
      refunds: see('Refunds', `SELECT r.id, r.code, r.order_id AS "orderId", o.customer_id AS "customerId", o.city_id AS "cityId", r.kind, r.amount, r.reason, ${named('r.raised_by')} AS "raisedBy", r.raised_at AS "raisedAt", r.status, r.decision_note AS "decisionNote", r.method, r.ref FROM refunds r JOIN orders o ON o.id = r.order_id WHERE ${ORDER_SCOPE} AND (r.status IN ('Awaiting Owner', 'Approved') OR r.raised_at > ${WINDOW}) ORDER BY r.raised_at DESC, r.id`),
      expenses: see('Expenses', `SELECT e.id, e.code, e.city_id AS "cityId", e.location_id AS "locationId", e.category, e.description, e.amount, e.paid_from AS "paidFrom", e.bill_attached AS "billAttached", e.raised_by AS "raisedById", ${named('e.raised_by')} AS "raisedBy", e.raised_at AS "raisedAt", e.status, ${named('e.decided_by')} AS "decidedBy", e.decision_note AS "decisionNote" FROM expenses e WHERE ${AT('e')} AND (e.status IN ('Pending', 'Awaiting Owner') OR e.raised_at > ${WINDOW}) ORDER BY e.raised_at DESC, e.id`),
      // A drawer that is still to be counted comes first, as an open row for today.
      cashClosings: can(me, 'Billing', 'view') ? Promise.all([
        this.cash.drawers(me).then((list) => list.filter((d) => d.lastClosedOn !== today).map((d) => ({ id: `open-${d.locationId}`, locationId: d.locationId, cityId: d.cityId, date: today, opening: d.opening, receipts: d.receipts, riderCash: d.riderCash, expenses: d.expenses, refunds: d.refunds, transfers: 0, actual: null, status: 'Open', note: '', closedBy: '' }))),
        db.many(`SELECT c.id, c.location_id AS "locationId", c.city_id AS "cityId", c.date, c.opening, c.receipts, c.rider_cash AS "riderCash", c.expenses, c.refunds, c.transfers, c.actual, CASE WHEN c.actual = c.expected THEN 'Closed' ELSE 'Discrepancy' END AS status, c.note, c.closed_by AS "closedBy" FROM cash_closings c WHERE ${AT('c')} AND c.closed_at > ${WINDOW} ORDER BY c.date DESC, c.location_id`, scope),
      ]).then((v) => v.flat()) : Promise.resolve([]),

      items: see('Inventory', 'SELECT id, code, name, category, unit, status FROM items ORDER BY code', []),
      stock: see('Inventory', `SELECT s.item_id || ':' || s.place_id AS id, s.item_id AS "itemId", s.place_id AS "locationId", COALESCE(l.city_id, '') AS "cityId", s.qty, s.min_qty AS "minQty", s.unit_cost AS "unitCost" FROM stock s LEFT JOIN locations l ON l.id = s.location_id WHERE ${PLACE_SCOPE} ORDER BY s.place_id, s.item_id`),
      stockMovements: see('Inventory', `SELECT m.id::text AS id, m.code, m.item_id AS "itemId", m.place_id AS "locationId", COALESCE(l.city_id, '') AS "cityId", m.type, m.qty, m.at, m.by, m.reason FROM stock_movements m LEFT JOIN locations l ON l.id = m.location_id WHERE ${PLACE_SCOPE} AND m.at > ${WINDOW} ORDER BY m.id DESC LIMIT 3000`),
      stockTransfers: see('Inventory', `SELECT r.id, r.code, r.item_id AS "itemId", r.qty, r.from_id AS "fromId", r.to_id AS "toId", l.city_id AS "cityId", r.status, r.requested_by AS "requestedBy", r.requested_at AS "requestedAt", r.dispatched_at AS "dispatchedAt", r.received_at AS "receivedAt", r.note FROM stock_requests r JOIN locations l ON l.id = r.to_id WHERE ($1::boolean OR (l.city_id = $2 AND ($3::text IS NULL OR $3 IN (r.from_id, r.to_id)))) AND (r.status NOT IN ('Received', 'Rejected') OR r.requested_at > ${WINDOW}) ORDER BY r.requested_at DESC, r.id`),
      suppliers: see('Procurement', 'SELECT id, code, name, contact, mobile, email, gstin, category, payable, status FROM suppliers ORDER BY code', []),
      purchaseOrders: see('Procurement', `SELECT p.id, p.code, p.supplier_id AS "supplierId", p.place_id AS "deliverTo", COALESCE(l.city_id, '') AS "cityId", p.status, COALESCE(p.ordered_at, p.created_at) AS "orderedAt", p.expected_on AS "expectedAt", p.emergency, p.reason, (SELECT json_agg(json_build_object('itemId', x.item_id, 'qty', x.qty, 'unitCost', x.unit_cost, 'received', x.received) ORDER BY x.item_id) FROM purchase_lines x WHERE x.purchase_id = p.id) AS lines
        FROM purchase_orders p LEFT JOIN locations l ON l.id = p.location_id WHERE ${PLACE_SCOPE} AND (p.status NOT IN ('Received', 'Cancelled') OR p.created_at > ${WINDOW}) ORDER BY p.created_at DESC, p.id`),
      goodsReceipts: see('Procurement', `SELECT g.id, g.code, g.purchase_id AS "poId", p.supplier_id AS "supplierId", p.place_id AS "locationId", COALESCE(l.city_id, '') AS "cityId", g.received_at AS "receivedAt", g.received_by AS "receivedBy", (SELECT sum((x->>'qty')::numeric) FROM jsonb_array_elements(g.lines) x) AS units, g.amount, g.supplier_invoice AS "supplierInvoice", g.note FROM goods_receipts g JOIN purchase_orders p ON p.id = g.purchase_id LEFT JOIN locations l ON l.id = p.location_id WHERE ${PLACE_SCOPE} AND g.received_at > ${WINDOW} ORDER BY g.received_at DESC, g.id`),

      notifications: this.notifications(me),
      notificationRules: see('SLA & notifications', 'SELECT event AS id, event, audience, template, fields, whatsapp, push FROM notification_rules ORDER BY sort', []),
      slaRules: see('SLA & notifications', 'SELECT stage AS id, stage, target_mins AS "targetMins", warning_mins AS "warningMins" FROM sla_rules ORDER BY sort', []),
      workItems: see('SLA & notifications', `SELECT w.id, w.stage, w.state, w.ref, w.link, w."orderId", w."cityId", w."locationId", w.since, w."dueAt", w.responsible, w.reason, w.action FROM (${WORK}) w ORDER BY w."dueAt" NULLS LAST, w.since, w.id`, [...scope, null]),
      auditLogs: see('Security', 'SELECT id::text AS id, at, actor, action, area, entity, reason, before, after, city_id AS "cityId" FROM audit_logs WHERE $1::boolean OR city_id = $2 ORDER BY audit_logs.id DESC LIMIT 1000', scope.slice(0, 2)),
      sessions: see('Security', `SELECT s.id, s.employee_id AS "employeeId", s.device, s.signed_in_at AS "signedInAt", s.last_seen_at AS "lastSeenAt", s.id = $4 AS current, CASE WHEN s.revoked_at IS NULL THEN 'Active' ELSE 'Revoked' END AS status FROM sessions s JOIN employees e ON e.id = s.employee_id WHERE ${AT('e')} AND s.expires_at > now() AND (s.revoked_at IS NULL OR s.revoked_at > now() - interval '1 day') ORDER BY s.last_seen_at DESC`, [...scope, me.sessionId]),
      loginEvents: see('Security', `SELECT v.id::text AS id, v.employee_id AS "employeeId", v.at, v.result, v.device FROM login_events v JOIN employees e ON e.id = v.employee_id WHERE ${AT('e')} ORDER BY v.id DESC LIMIT 500`),
    }
    const names = Object.keys(parts), rows = await Promise.all(Object.values(parts))
    return { me, whatsappConnected: whatsappConnected(), onlinePayments: onlinePayments(), data: Object.fromEntries(names.map((k, i) => [k, rows[i]])) }
  }

  /** Names of places and, for those who plan trips, of the city's riders. For the staff app, which loads its work screen by screen instead of all at once. */
  async places(me: Me) {
    const scope = scopeOf(me).slice(0, 2), plans = can(me, 'Transfers', 'create'), [cities, locations, riders, company] = await Promise.all([
      this.db.many('SELECT id, name, pins, status FROM cities WHERE $1::boolean OR id = $2 ORDER BY name', scope),
      this.db.many(`SELECT id, name, type, city_id AS "cityId", status, address, locality, pin, phone FROM locations WHERE $1::boolean OR city_id = $2 ORDER BY city_id, type, code`, scope),
      plans ? this.db.many(`SELECT e.id, e.name, e.city_id AS "cityId", r.on_duty AS "onDuty" FROM riders r JOIN employees e ON e.id = r.employee_id WHERE e.status = 'Active' AND ($1::boolean OR e.city_id = $2) ORDER BY e.name`, scope) : [],
      this.company.company(),
    ])
    return { cities, locations, riders, supportPhone: company?.supportPhone ?? '' }
  }

  /** This person's own alerts, and for those who may read it, what was sent to everyone else. */
  private notifications(me: Me) {
    const history = can(me, 'SLA & notifications', 'view') && (isManager(me) || isCompanyWide(me))
    return this.db.many(`(SELECT n.id::text AS id, n.event, n.event AS title, n.body, CASE WHEN n.customer_id IS NULL THEN 'Staff' ELSE 'Customer' END AS audience, COALESCE(c.name, e.name) AS recipient, n.channel, n.status, n.tries AS retries, n.error, n.at, n.employee_id IS NOT DISTINCT FROM $3 AS mine, n.read_at IS NOT NULL AS read, n.link
      FROM notifications n LEFT JOIN customers c ON c.id = n.customer_id LEFT JOIN employees e ON e.id = n.employee_id WHERE n.employee_id = $3 ORDER BY n.id DESC LIMIT 200)
      UNION ALL (SELECT n.id::text, n.event, n.event, n.body, CASE WHEN n.customer_id IS NULL THEN 'Staff' ELSE 'Customer' END, COALESCE(c.name, e.name), n.channel, n.status, n.tries, n.error, n.at, false, n.read_at IS NOT NULL, n.link
      FROM notifications n LEFT JOIN customers c ON c.id = n.customer_id LEFT JOIN employees e ON e.id = n.employee_id WHERE $4 AND n.employee_id IS DISTINCT FROM $3 AND ($1::boolean OR n.city_id = $2) ORDER BY n.id DESC LIMIT 500) ORDER BY at DESC`, [...scopeOf(me).slice(0, 2), me.id, history])
  }

  /** Signs out one session, or every other session of one person. */
  revoke(me: Me, where: 'id' | 'employee_id', id: string) {
    return this.db.tx(async (sql) => {
      const list = await sql.many<{ code: string; cityId: string | null }>(`UPDATE sessions s SET revoked_at = now() FROM employees e WHERE e.id = s.employee_id AND s.${where} = $4 AND s.id <> $5 AND s.revoked_at IS NULL AND ${AT('e')} RETURNING e.code, e.city_id AS "cityId"`, [...scopeOf(me), id, me.sessionId])
      if (!list[0]) throw new NotFoundException('No other active session found.')
      await audit(sql, me, 'Security', 'Sessions revoked', list[0].code, { before: `${list.length} active`, after: '0 active', cityId: list[0].cityId })
      return { revoked: list.length }
    })
  }
}

@Controller()
export class PanelController {
  constructor(@Inject(PanelService) private readonly panel: PanelService) {}
  @Get('panel/data')
  data(@CurrentUser() me: Me) { return this.panel.data(me) }
  @Get('staff/places')
  places(@CurrentUser() me: Me) { return this.panel.places(me) }
  @Can('Security', 'edit') @Delete('sessions/:id') @HttpCode(200)
  revoke(@CurrentUser() me: Me, @Param('id') id: string) { return this.panel.revoke(me, 'id', id) }
  @Can('Security', 'edit') @Delete('employees/:id/sessions') @HttpCode(200)
  revokeAll(@CurrentUser() me: Me, @Param('id') id: string) { return this.panel.revoke(me, 'employee_id', id) }
}
