import { ArgumentsHost, BadRequestException, Catch, HttpException, Logger, UnprocessableEntityException, type ExceptionFilter, type PipeTransform } from '@nestjs/common'
import { z, type ZodType } from 'zod'

/** Checks a request against a schema, and drops fields the schema does not name. */
export class Valid<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}
  transform(value: unknown): T {
    const r = this.schema.safeParse(value ?? {})
    if (r.success) return r.data
    throw new BadRequestException({ message: 'Check the highlighted fields.', fields: Object.fromEntries(r.error.issues.map((i) => [i.path.join('.') || 'body', i.message])) })
  }
}

/** Paging and search for long lists. */
export const page = { q: z.string().trim().max(100).default(''), limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) }
/** Splits off the `total_rows` column that a paged query adds with count(*) OVER (). */
export const paged = (rows: Record<string, unknown>[]) => ({ total: Number(rows[0]?.total_rows ?? 0), rows: rows.map(({ total_rows: _, ...r }) => r) })

/** A business rule: the message is shown to the user as it is. */
export function rule(ok: unknown, message: string): asserts ok {
  if (!ok) throw new UnprocessableEntityException(message)
}

const TAKEN: Record<string, string> = {
  cities_name_key: 'A city with this name already exists.', cities_code_key: 'This city code is already in use.', cities_manager_id_key: 'That City Manager already manages another city.',
  customers_mobile_key: 'Another customer already uses this mobile number. One profile works across every city.', quotations_one_open: 'Someone else just saved a quotation for this order. Open it again.',
  cash_closings_one_per_day: 'Today’s cash is already closed here.', invoice_orders_order_id_key: 'One of these orders was just invoiced. Try again.',
  items_name_key: 'An item with this name already exists.', suppliers_name_key: 'A supplier with this name already exists.',
  transfer_orders_one_open: 'One of these orders is already in another transfer.', batches_one_running: 'This machine just started another batch.', machines_code_key: 'Another machine already uses this code.', production_sections_name: 'A section with this name already exists.',
  employees_email_key: 'Each employee needs an individual account. This email is already in use.', locations_code_key: 'This location code was just taken. Try again.',
}
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Error')
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse()
    const send = (status: number, body: object) => { if (!res.headersSent) res.status(status).json({ status, ...body }) }
    if (error instanceof HttpException) {
      const r = error.getResponse() as string | { message?: string; fields?: object }
      return send(error.getStatus(), typeof r === 'string' ? { message: r } : { message: r.message ?? error.message, ...(r.fields && { fields: r.fields }) })
    }
    const e = error as { code?: string; constraint?: string; status?: number; type?: string }
    if (e.code === '23505') return send(409, { message: TAKEN[e.constraint ?? ''] ?? 'This record already exists.' })
    if (e.code === '23503') return send(422, { message: 'This refers to a record that does not exist or is still in use.' })
    if (e.code === '40P01' || e.code === '40001') return send(409, { message: 'Someone else changed this at the same moment. Try again.' })
    if (e.type?.startsWith('entity.') && e.status) return send(e.status, { message: 'The request could not be read.' })
    this.log.error(error instanceof Error ? error.stack : String(error))
    return send(500, { message: 'Something went wrong. Try again.' })
  }
}
