/** Draws an invoice as an A4 PDF without any library. The built-in PDF fonts have no ₹ and no Indian scripts, so amounts say "Rs" and other letters become "?". */
interface Party { name?: string; brandName?: string; legalName?: string; gstin?: string; address?: string; mobile?: string }
export interface InvoicePdf {
  code: string | null; status: string; issuedAt: Date | string | null; dueAt: Date | string | null; taxable: number; total: number; paid: number; refunded: number; credited: number; due: number
  tax: { cgstRate: number; sgstRate: number; cgst: number; sgst: number } | null; seller: Party; buyer: Party
  orders: { code: string; amount: number }[]; lines: { orderCode: string; garment: string; service: string; qty: number; amount: number }[]
  creditNotes: { code: string | null; amount: number; status: string }[]
}
const W = 595, H = 842, L = 48, R = W - 48
const amount = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const day = (v: Date | string | null) => (v ? new Date(v).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }) : '-')
const plain = (s: string) => s.normalize('NFKC').replace(/₹/g, 'Rs ').replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').replace(/[^\x20-\x7e\xa1-\xff]/gu, '?')
const escape = (s: string) => plain(s).replace(/[\\()]/g, '\\$&')
/** The letter widths of Helvetica and Helvetica-Bold, from space to ~. Accented letters are about as wide as an ordinary one. */
const WIDTHS = [
  '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584',
  '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584',
].map((s) => s.split(' ').map(Number))
const width = (s: string, size: number, bold = false) => [...s].reduce((w, c) => w + (WIDTHS[bold ? 1 : 0]![c.charCodeAt(0) - 32] ?? 611), 0) / 1000 * size
function wrap(s: string, size: number, max: number) {
  const lines: string[] = []
  let now = ''
  for (const word of plain(s).split(' ')) for (const part of width(word, size) > max ? word.match(/.{1,20}/g)! : [word]) {
    if (now && width(`${now} ${part}`, size) > max) { lines.push(now); now = part } else now = now ? `${now} ${part}` : part
  }
  return now ? [...lines, now] : lines
}

export function invoicePdf(v: InvoicePdf): Buffer {
  const pages: string[][] = []
  let y = 0
  const put = (x: number, s: string, size = 10, bold = false, right = false) => pages.at(-1)!.push(`BT /F${bold ? 2 : 1} ${size} Tf ${(right ? x - width(plain(s), size, bold) : x).toFixed(1)} ${y.toFixed(1)} Td (${escape(s)}) Tj ET`)
  const rule = () => pages.at(-1)!.push(`0.8 G 0.6 w ${L} ${(y + 4).toFixed(1)} m ${R} ${(y + 4).toFixed(1)} l S`)
  const heads = () => { put(L, 'Item', 9, true); put(400, 'Qty', 9, true, true); put(R, 'Amount (Rs)', 9, true, true); y -= 12; rule(); y -= 12 }
  const page = () => { pages.push([]); y = H - 60 }
  const room = (need: number, inTable = false) => { if (y < 60 + need) { page(); if (inTable) heads() } }

  page()
  put(L, v.seller.brandName || v.seller.legalName || 'Washinton', 18, true); put(R, v.tax ? 'TAX INVOICE' : 'INVOICE', 12, true, true); y -= 18
  const top = y
  for (const s of [v.seller.legalName, ...wrap(v.seller.address ?? '', 9, 250), v.seller.gstin && `GSTIN ${v.seller.gstin}`]) if (s) { put(L, s, 9); y -= 13 }
  const left = y
  y = top
  for (const s of [v.code ?? 'Draft', `Date ${day(v.issuedAt)}`, `Due ${day(v.dueAt)}`]) { put(R, s, 9, false, true); y -= 13 }
  y = Math.min(left, y) - 14
  put(L, 'Bill to', 9, true); y -= 14
  for (const s of [...wrap(v.buyer.name ?? '', 11, 400), ...wrap(v.buyer.address ?? '', 9, 400), v.buyer.mobile, v.buyer.gstin && `GSTIN ${v.buyer.gstin}`]) if (s) { put(L, s, 9); y -= 13 }
  y -= 14; heads()
  // An order without its own lines, for example one from before quotations, is still shown with its amount.
  const rows = v.orders.flatMap((o) => { const own = v.lines.filter((l) => l.orderCode === o.code); return own.length ? own.map((l) => ({ text: `${o.code}  ${l.garment}, ${l.service}`, qty: String(l.qty), amount: l.amount })) : [{ text: `${o.code}  Laundry services`, qty: '', amount: o.amount }] })
  for (const r of rows) { room(20, true); put(L, r.text, 9.5); if (r.qty) put(400, r.qty, 9.5, false, true); put(R, amount(r.amount), 9.5, false, true); y -= 16 }
  room(170); rule(); y -= 14
  const line = (k: string, n: number, bold = false) => { put(400, k, bold ? 11 : 9.5, bold, true); put(R, amount(n), bold ? 11 : 9.5, bold, true); y -= bold ? 18 : 15 }
  line(v.tax ? 'Taxable value' : 'Subtotal', v.taxable)
  if (v.tax) { line(`CGST ${v.tax.cgstRate}%`, v.tax.cgst); line(`SGST ${v.tax.sgstRate}%`, v.tax.sgst) }
  line('Total', v.total, true)
  if (v.credited) line('Credit notes', -v.credited)
  line('Paid', Math.round((v.paid - v.refunded) * 100) / 100); line('Amount due', v.due, true)

  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`, ...['Helvetica', 'Helvetica-Bold'].map((f) => `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`)]
  for (const [i, content] of pages.entries()) {
    content.push(`BT /F1 8 Tf ${L} 32 Td (${escape(`${v.code ?? 'Draft'}, page ${i + 1} of ${pages.length}`)}) Tj ET`)
    const body = content.join('\n')
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`, `<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`)
  }
  let out = '%PDF-1.4\n'
  const at = objects.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p }), start = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}
