/** Garments from intake up to the QR label: counting, photos, inspection and holds. */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Body, Controller, Get, Header, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put, StreamableFile } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, atPlace, scopeOf, type Me } from '../common/access.js'
import { Valid, rule } from '../common/http.js'
import { Db, type Sql } from '../db/db.js'
import { text } from '../org/places.js'
import { ORDER_SCOPE, OrdersService, PRODUCTION_STARTED, type Order } from './orders.js'
import { CARE_RESTRICTIONS, GARMENT_TYPES, SERVICES, orderEvent, reason, weight } from './shared.js'

const inspection = z.object({ type: z.enum(GARMENT_TYPES), colour: text(60), service: z.enum(SERVICES), weightKg: weight, condition: text(1000), careRestriction: z.union([z.literal(''), z.enum(CARE_RESTRICTIONS)]).default('') })
const count = z.object({ garmentCount: z.number().int().min(1).max(500) })
export interface Garment { standardStage: string; sectionId: string | null; batchId: string | null; qcStatus: 'Pending' | 'Passed' | 'Failed'; qcAttempts: number; packScanned: boolean; careRestriction: string; number: number; id: string; code: string | null; orderId: string; hubId: string; cityId: string; service: string; stage: string; inspected: boolean; photos: string[]; weightKg: number }

/** `stage` shows the custom section's name when the garment is in one; `standardStage` is the stage it counts as. */
export const GARMENT = `SELECT g.id, g.number, g.code, g.order_id AS "orderId", g.hub_id AS "hubId", g.city_id AS "cityId", g.type, g.colour, g.service, g.weight_kg AS "weightKg", COALESCE((SELECT s.name FROM production_sections s WHERE s.id = g.section_id), g.stage) AS stage, g.stage AS "standardStage", g.section_id AS "sectionId", g.batch_id AS "batchId", g.qc_status AS "qcStatus", g.qc_attempts AS "qcAttempts", g.qc_reason AS "qcReason", g.pack_scanned AS "packScanned", g.qr_prints AS "qrPrints", g.stage_since AS "stageSince", g.condition, g.care_restriction AS "careRestriction", g.hold_reason AS "holdReason", g.inspected,
  ARRAY(SELECT p.id FROM garment_photos p WHERE p.garment_id = g.id ORDER BY p.created_at, p.id) AS photos FROM garments g`
/** The file's own first bytes decide its type. What the sender claims is not trusted. */
const imageType = (b: Buffer) => (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpeg' : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null)
const folder = () => resolve(process.env.UPLOAD_DIR || 'uploads')

export async function photoFile(p: { file: string; mime: string } | undefined) {
  const data = p && (await readFile(join(folder(), p.file)).catch(() => undefined))
  if (!p || !data) throw new NotFoundException('Photo not found.')
  return new StreamableFile(data, { type: p.mime })
}

@Injectable()
export class InspectionService {
  constructor(@Inject(Db) private readonly db: Db, @Inject(OrdersService) private readonly orders: OrdersService) {}
  async garments(me: Me, orderId: string, sql: Sql = this.db) {
    await this.orders.get(me, orderId, sql)
    return sql.many<Garment>(`${GARMENT} WHERE g.order_id = $1 ORDER BY g.number`, [orderId])
  }
  /** Locks the garment's order, then runs the change. Only staff at the Hub handle garments. */
  private change<T>(me: Me, id: string, work: (sql: Sql, g: Garment, o: Order) => Promise<T>) {
    return this.db.tx(async (sql) => {
      const at = await sql.one<{ orderId: string }>('SELECT order_id AS "orderId" FROM garments WHERE id = $1', [id])
      if (!at) throw new NotFoundException('Garment not found.')
      const o = await this.orders.lock(sql, me, at.orderId), g = await sql.one<Garment>(`${GARMENT} WHERE g.id = $1 AND g.order_id = $2`, [id, o.id])
      if (!g) throw new NotFoundException('Garment not found.')
      atPlace(me, g.cityId, g.hubId)
      return work(sql, g, o)
    })
  }
  /** The garments to be priced have changed, so earlier versions, even an approved one, stop counting. */
  private async requote(sql: Sql, me: Me, o: Order) {
    const old = await sql.many(`UPDATE quotations SET status = 'Superseded' WHERE order_id = $1 AND status IN ('Draft', 'Sent', 'Approved') RETURNING id`, [o.id])
    if (o.stage === 'Awaiting Approval') {
      await sql.many(`UPDATE garments SET stage = 'Inspection', stage_since = now() WHERE order_id = $1 AND stage = 'Awaiting Approval'`, [o.id])
      await sql.many(`UPDATE orders SET stage = 'Inspection', amount = 0 WHERE id = $1`, [o.id])
    }
    if (old.length) await orderEvent(sql, me, o.id, 'New quotation needed', 'The garments in this order changed.', true)
  }
  private one = (sql: Sql, id: string) => sql.one<Garment>(`${GARMENT} WHERE g.id = $1`, [id])

  /** Corrects the number of garments when the bag holds more or fewer than were counted at intake. */
  setCount(me: Me, orderId: string, n: number) {
    return this.db.tx(async (sql) => {
      const o = await this.orders.lock(sql, me, orderId)
      atPlace(me, o.cityId, o.hubId)
      rule(o.stage === 'Inspection', 'Garments can be counted again only during Hub inspection.')
      const now = (await sql.one<{ total: number; last: number }>(`SELECT count(*) AS total, COALESCE(max(number) FILTER (WHERE inspected OR stage = 'Held' OR EXISTS (SELECT 1 FROM garment_photos p WHERE p.garment_id = garments.id)), 0) AS last FROM garments WHERE order_id = $1`, [orderId]))!
      rule(n >= now.last, `Garment ${now.last} already has inspection details, so the count cannot be lower than ${now.last}.`)
      if (n < now.total) await sql.many('DELETE FROM garments WHERE order_id = $1 AND number > $2', [orderId, n])
      if (n > now.total) await this.orders.addGarments(sql, orderId, now.total + 1, n)
      if (n !== now.total) {
        await sql.many('UPDATE orders SET garment_count = $2 WHERE id = $1', [orderId, n])
        await orderEvent(sql, me, orderId, 'Garment count corrected', `${now.total} to ${n}`, true)
        await this.requote(sql, me, o)
      }
      return this.garments(me, orderId, sql)
    })
  }
  async addPhoto(me: Me, id: string, body: unknown) {
    const type = Buffer.isBuffer(body) ? imageType(body) : null
    rule(type, 'Send a JPEG, PNG or WebP photo.')
    const file = `${randomUUID()}.${type === 'jpeg' ? 'jpg' : type}`, path = join(folder(), file)
    await mkdir(folder(), { recursive: true })
    await writeFile(path, body as Buffer, { flag: 'wx' })
    try {
      return await this.change(me, id, async (sql, g, o) => {
        rule(!g.code && !o.closedAt, 'Condition photos are taken before the QR label is issued.')
        rule(g.photos.length < 10, 'A garment can have up to 10 photos.')
        await sql.many('INSERT INTO garment_photos (garment_id, file, mime, taken_by) VALUES ($1, $2, $3, $4)', [id, file, `image/${type}`, me.name])
        return this.one(sql, id)
      })
    } catch (e) { await rm(path, { force: true }); throw e }
  }
  async photo(me: Me, id: string, photoId: string) {
    const p = await this.db.one<{ file: string; mime: string }>(`SELECT p.file, p.mime FROM garment_photos p JOIN garments g ON g.id = p.garment_id JOIN orders o ON o.id = g.order_id WHERE ${ORDER_SCOPE} AND p.id = $4 AND g.id = $5`, [...scopeOf(me), photoId, id])
    return photoFile(p)
  }
  inspect = (me: Me, id: string, v: z.infer<typeof inspection>) => this.change(me, id, async (sql, g, o) => {
    rule(o.stage === 'Inspection' && g.stage === 'Inspection', 'This garment is not waiting for inspection.')
    rule(g.photos.length, 'Take at least one condition photo.')
    await sql.many('UPDATE garments SET type = $2, colour = $3, service = $4, weight_kg = $5, condition = $6, care_restriction = $7, inspected = true WHERE id = $1', [id, v.type, v.colour, v.service, v.weightKg, v.condition, v.careRestriction])
    return this.one(sql, id)
  })
  /** A held garment waits for the customer's answer and does not stop the rest of the order. */
  hold = (me: Me, id: string, why: string) => this.change(me, id, async (sql, g, o) => {
    rule(!o.closedAt, 'This order is closed.')
    rule(!g.code, 'This garment is already in production.')
    rule(g.stage !== 'Held', 'This garment is already on hold.')
    await sql.many(`UPDATE garments SET stage = 'Held', hold_reason = $2, stage_since = now() WHERE id = $1`, [id, why])
    await orderEvent(sql, me, o.id, 'Garment held for clarification', why)
    await this.requote(sql, me, o)
    return { garment: await this.one(sql, id), linkedOrderId: null }
  })
  /**
   * Before production the garment rejoins its order and needs a new quotation. Once production has started it gets
   * its own linked order, so the approved price and the invoice of the first order never change.
   */
  release = (me: Me, id: string) => this.change(me, id, async (sql, g, o) => {
    rule(g.stage === 'Held', 'This garment is not on hold.')
    let linkedOrderId: string | null = null
    if (PRODUCTION_STARTED.includes(o.stage)) {
      linkedOrderId = await this.orders.insert(sql, me, { customerId: o.customerId, cityId: o.cityId, locationId: o.hubId, intake: 'Hub Walk-in', fulfilment: o.fulfilment, destinationId: o.destinationId, services: [g.service], garmentCount: 1, bagCount: 1, weightKg: g.weightKg, locality: o.locality, pin: o.pin, linkedOrderId: o.id })
      await sql.many(`UPDATE garments SET order_id = $2, number = 1, stage = 'Inspection', hold_reason = '', stage_since = now() WHERE id = $1`, [id, linkedOrderId])
      await orderEvent(sql, me, o.id, 'Held garment moved to a linked order')
    } else {
      rule(!o.closedAt, 'This order was closed without processing. Return the garment to the customer.')
      await sql.many(`UPDATE garments SET stage = 'Inspection', hold_reason = '', stage_since = now() WHERE id = $1`, [id])
      await orderEvent(sql, me, o.id, 'Held garment released', '', true)
      await this.requote(sql, me, o)
    }
    return { garment: await this.one(sql, id), linkedOrderId }
  })
}

@Controller()
export class InspectionController {
  constructor(@Inject(InspectionService) private readonly inspection: InspectionService) {}
  @Can('Garments', 'view') @Get('orders/:id/garments')
  garments(@CurrentUser() me: Me, @Param('id') id: string) { return this.inspection.garments(me, id) }
  @Can('Garments', 'edit') @Put('orders/:id/garment-count')
  count(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(count)) b: z.infer<typeof count>) { return this.inspection.setCount(me, id, b.garmentCount) }
  /** The photo is the request body, sent with an image/* content type. */
  @Can('Garments', 'edit') @Post('garments/:id/photos')
  addPhoto(@CurrentUser() me: Me, @Param('id') id: string, @Body() body: unknown) { return this.inspection.addPhoto(me, id, body) }
  @Can('Garments', 'view') @Get('garments/:id/photos/:photoId') @Header('Cache-Control', 'private, max-age=86400') @Header('X-Content-Type-Options', 'nosniff')
  photo(@CurrentUser() me: Me, @Param('id') id: string, @Param('photoId') photoId: string) { return this.inspection.photo(me, id, photoId) }
  @Can('Garments', 'edit') @Post('garments/:id/inspect') @HttpCode(200)
  inspect(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(inspection)) b: z.infer<typeof inspection>) { return this.inspection.inspect(me, id, b) }
  @Can('Garments', 'edit') @Post('garments/:id/hold') @HttpCode(200)
  hold(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(reason)) b: { reason: string }) { return this.inspection.hold(me, id, b.reason) }
  @Can('Garments', 'edit') @Post('garments/:id/release') @HttpCode(200)
  release(@CurrentUser() me: Me, @Param('id') id: string) { return this.inspection.release(me, id) }
}
