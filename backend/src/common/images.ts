/** Pictures that people upload. They are kept in UPLOAD_DIR under a random name. */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { NotFoundException, StreamableFile } from '@nestjs/common'
import { rule } from './http.js'

/** The file's own first bytes decide its type. What the sender claims is not trusted. */
const imageType = (b: Buffer) => (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpeg' : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null)
const folder = () => resolve(process.env.UPLOAD_DIR || 'uploads')

export async function photoFile(p: { file: string; mime: string } | undefined) {
  const data = p && (await readFile(join(folder(), p.file)).catch(() => undefined))
  if (!p || !data) throw new NotFoundException('Photo not found.')
  return new StreamableFile(data, { type: p.mime })
}
/** Saves the file first. If the record then cannot be saved, the caller drops the file again. */
export async function storeImage(body: unknown) {
  const type = Buffer.isBuffer(body) ? imageType(body) : null
  rule(type, 'Send a JPEG, PNG or WebP photo.')
  const file = `${randomUUID()}.${type === 'jpeg' ? 'jpg' : type}`
  await mkdir(folder(), { recursive: true })
  await writeFile(join(folder(), file), body as Buffer, { flag: 'wx' })
  return { file, mime: `image/${type}` }
}
export const dropImage = (file: string) => rm(join(folder(), file), { force: true })
