/** Banners on the first screen of the customer app: what they say, what they open, and where and when they show. */
import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, rule } from '../common/http.js'
import { dropImage, photoFile, storeImage } from '../common/images.js'
import { Db, type Sql } from '../db/db.js'
import { SERVICES } from '../sales/shared.js'

const SCREENS = ['', 'book', 'orders', 'bills', 'prepaid', 'help', ...SERVICES.map((s) => `book:${s}`)]
const line = (max: number) => z.string().trim().max(max, `Use up to ${max} letters.`), date = z.iso.date('Enter a date.').nullable().default(null)
const banner = z.object({
  title: line(60).min(1, 'Required.'), body: line(120).default(''), button: line(20).default(''), colour: z.enum(['Blue', 'Mint', 'Amber', 'Violet']).default('Blue'), showText: z.boolean().default(true),
  place: z.enum(['Top', 'Spotlight']).default('Top'), tint: z.string().toLowerCase().regex(/^#[0-9a-f]{6}$/, 'Choose a colour.').nullable().default(null),
  opens: z.string().default('').refine((v) => SCREENS.includes(v), 'Choose one of the screens.'), cityId: z.string().min(1).nullable().default(null), startsOn: date, endsOn: date, active: z.boolean().default(true),
}).refine((b) => !b.startsOn || !b.endsOn || b.startsOn <= b.endsOn, { message: 'The last day must be on or after the first day.', path: ['endsOn'] })
const order = z.object({ ids: z.array(z.string().min(1)).min(1).max(200) })
type Input = z.infer<typeof banner>
interface Banner extends Input { id: string; image: string | null }
const BANNER = 'SELECT id, title, body, button, colour, place, tint, image, show_text AS "showText", opens, city_id AS "cityId", starts_on AS "startsOn", ends_on AS "endsOn", active FROM banners'
const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

@Injectable()
export class BannersService {
  constructor(@Inject(Db) private readonly db: Db) {}
  list = () => this.db.many<Banner>(`${BANNER} ORDER BY position, created_at DESC`)
  /** The ones to show today to this customer. A city is matched with their default address. */
  shownTo = (customerId: string) => this.db.many(`SELECT id, title, body, button, colour, place, tint, image, show_text AS "showText", opens FROM banners WHERE active AND (starts_on IS NULL OR starts_on <= (now() AT TIME ZONE 'Asia/Kolkata')::date) AND (ends_on IS NULL OR ends_on >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
    AND (city_id IS NULL OR city_id = (SELECT a.city_id FROM addresses a WHERE a.customer_id = $1 AND a.removed_at IS NULL ORDER BY a.is_default DESC, a.id LIMIT 1)) ORDER BY position, created_at DESC LIMIT 20`, [customerId])
  /** A banner is shown to everyone, so its picture needs no sign-in. */
  async picture(file: string) {
    const b = await this.db.one<{ image: string }>('SELECT image FROM banners WHERE image = $1', [file])
    return photoFile(b && { file: b.image, mime: TYPES[b.image.split('.').at(-1)!]! })
  }

  save(me: Me, b: Input, id?: string) {
    return this.db.tx(async (sql) => {
      const city = b.cityId ? await sql.one<{ name: string }>('SELECT name FROM cities WHERE id = $1', [b.cityId]) : null
      rule(!b.cityId || city, 'Choose a city.')
      const v = [b.title, b.body, b.button, b.colour, b.showText, b.opens, b.cityId, b.startsOn, b.endsOn, b.active, b.place, b.tint], was = id ? await this.locked(sql, id) : null
      // A new banner comes first.
      const saved = (id
        ? await sql.one<{ id: string }>('UPDATE banners SET title = $1, body = $2, button = $3, colour = $4, show_text = $5, opens = $6, city_id = $7, starts_on = $8, ends_on = $9, active = $10, place = $11, tint = $12 WHERE id = $13 RETURNING id', [...v, id])
        : await sql.one<{ id: string }>('INSERT INTO banners (title, body, button, colour, show_text, opens, city_id, starts_on, ends_on, active, place, tint, position) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, (SELECT COALESCE(min(position), 1) - 1 FROM banners)) RETURNING id', v))!
      const say = (x: Input) => `${x.active ? 'On' : 'Off'}, ${x.startsOn ?? 'any day'} to ${x.endsOn ?? 'any day'}`
      await audit(sql, me, 'Configuration', id ? 'Banner changed' : 'Banner added', b.title, { before: was ? `${was.title}: ${say(was)}` : '', after: `${city?.name ?? 'All cities'}. ${say(b)}`, cityId: b.cityId })
      return sql.one<Banner>(`${BANNER} WHERE id = $1`, [saved.id])
    })
  }
  /** The body of the request is the new picture, or nothing to go back to a plain colour. */
  async setPicture(me: Me, id: string, body: unknown | null) {
    const file = body === null ? null : (await storeImage(body)).file
    let old: string | null
    try {
      old = await this.db.tx(async (sql) => {
        const b = await this.locked(sql, id)
        await sql.many('UPDATE banners SET image = $2 WHERE id = $1', [id, file])
        await audit(sql, me, 'Configuration', file ? 'Banner picture changed' : 'Banner picture removed', b.title, { cityId: b.cityId })
        return b.image
      })
    } catch (e) { if (file) await dropImage(file); throw e }
    if (old) await dropImage(old)
    return this.db.one<Banner>(`${BANNER} WHERE id = $1`, [id])
  }
  async remove(me: Me, id: string) {
    const b = await this.db.tx(async (sql) => {
      const b = await this.locked(sql, id)
      await sql.many('DELETE FROM banners WHERE id = $1', [id])
      await audit(sql, me, 'Configuration', 'Banner removed', b.title, { cityId: b.cityId })
      return b
    })
    if (b.image) await dropImage(b.image)
  }
  async reorder(ids: string[]) {
    await this.db.many('UPDATE banners b SET position = x.n FROM unnest($1::text[]) WITH ORDINALITY x (id, n) WHERE b.id = x.id', [ids])
    return this.list()
  }
  private async locked(sql: Sql, id: string) {
    const b = await sql.one<Banner>(`${BANNER} WHERE id = $1 FOR UPDATE`, [id])
    if (!b) throw new NotFoundException('Banner not found.')
    return b
  }
}

const SETTINGS = 'Company settings'
@Controller('banners')
export class BannersController {
  constructor(@Inject(BannersService) private readonly service: BannersService) {}
  @Can(SETTINGS, 'view') @Get()
  list() { return this.service.list() }
  @Can(SETTINGS, 'edit') @Post()
  add(@CurrentUser() me: Me, @Body(new Valid(banner)) b: Input) { return this.service.save(me, b) }
  /** The order in which the app shows them. */
  @Can(SETTINGS, 'edit') @Put('order')
  reorder(@Body(new Valid(order)) b: { ids: string[] }) { return this.service.reorder(b.ids) }
  @Can(SETTINGS, 'edit') @Put(':id')
  change(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(banner)) b: Input) { return this.service.save(me, b, id) }
  @Can(SETTINGS, 'edit') @Delete(':id') @HttpCode(204)
  async remove(@CurrentUser() me: Me, @Param('id') id: string) { await this.service.remove(me, id) }
  /** The picture is the request body, sent with an image/* content type. */
  @Can(SETTINGS, 'edit') @Post(':id/picture') @HttpCode(200)
  picture(@CurrentUser() me: Me, @Param('id') id: string, @Body() body: unknown) { return this.service.setPicture(me, id, body) }
  @Can(SETTINGS, 'edit') @Delete(':id/picture')
  noPicture(@CurrentUser() me: Me, @Param('id') id: string) { return this.service.setPicture(me, id, null) }
}
