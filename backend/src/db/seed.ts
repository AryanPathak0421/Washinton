/** Demonstration places, staff and settings. */
import { hashPassword } from '../auth/crypto.js'
import type { Db } from './db.js'
import { addHours, addRoles } from './setup.js'

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10), mobile = (n: number) => `+91 90000 0${String(n).padStart(4, '0')}`
const CITIES: [string, string, string, string, string | null, string[], number | null, string][] = [
  ['koc', 'KOC', 'Kochi', 'Active', 'e2', ['682016', '682020', '682024', '682030', '682001', '682036'], 310, 'Launch city.'], ['tvm', 'TVM', 'Thiruvananthapuram', 'Active', 'e3', ['695001', '695003', '695011', '695582'], 150, ''],
  ['koz', 'KOZ', 'Kozhikode', 'Active', 'e4', ['673001', '673004', '673016'], 95, 'Operating from the Hub only. No Spokes opened yet.'], ['tcr', 'TCR', 'Thrissur', 'Setup in Progress', null, ['680001', '680005'], null, 'Hub fit-out under way.'],
]
const LOCATIONS: [string, string, string, string, string, string, string, string, string, number | null][] = [
  ['koc-hub', 'KOC-H', 'Kochi Hub', 'Hub', 'koc', 'Active', 'Plot 14, Industrial Estate Road', 'Kalamassery', '682036', 310], ['koc-s1', 'KOC-S1', 'Kakkanad Spoke', 'Spoke', 'koc', 'Active', 'Shop 3, Seaport Link Road', 'Kakkanad', '682030', 180],
  ['koc-s2', 'KOC-S2', 'Edappally Spoke', 'Spoke', 'koc', 'Active', 'Ground Floor, Bypass Arcade', 'Edappally', '682024', 120], ['koc-s3', 'KOC-S3', 'Fort Kochi Spoke', 'Spoke', 'koc', 'Setup in Progress', 'Unit 2, Harbour Lane', 'Fort Kochi', '682001', null],
  ['tvm-hub', 'TVM-H', 'Thiruvananthapuram Hub', 'Hub', 'tvm', 'Active', 'Shed 6, Service Road', 'Kazhakuttam', '695582', 150], ['tvm-s1', 'TVM-S1', 'Kowdiar Spoke', 'Spoke', 'tvm', 'Active', 'Shop 11, Avenue Row', 'Kowdiar', '695003', 60],
  ['koz-hub', 'KOZ-H', 'Kozhikode Hub', 'Hub', 'koz', 'Active', 'Building 9, Mini Bypass Road', 'Nadakkavu', '673004', 95], ['tcr-hub', 'TCR-H', 'Thrissur Hub', 'Hub', 'tcr', 'Setup in Progress', 'Godown 2, Ring Road East', 'Ayyanthole', '680001', null],
]
const STAFF: [string, string, string[], string | null, string | null, string?][] = [
  ['e1', 'Rohan Washinton', ['owner'], null, null], ['e2', 'Anjali Menon', ['manager'], 'koc', null], ['e3', 'Vishnu Prasad', ['manager'], 'tvm', null], ['e4', 'Fathima Rasheed', ['manager'], 'koz', null],
  ['e5', 'Nikhil Thomas', ['store'], 'koc', 'koc-hub'], ['e6', 'Sreelakshmi Nair', ['store'], 'koc', 'koc-s1'], ['e7', 'Arjun Das', ['store'], 'koc', 'koc-s2'], ['e8', 'Meera Joseph', ['production'], 'koc', 'koc-hub'], ['e9', 'Suresh Kumar', ['production'], 'koc', 'koc-hub'],
  ['e10', 'Divya Krishnan', ['care'], null, null], ['e11', 'Jibin Mathew', ['rider'], 'koc', 'koc-hub', 'Two-wheeler'], ['e12', 'Shameer Ali', ['rider'], 'koc', 'koc-hub', 'Van'], ['e13', 'Akhil Raj', ['rider'], 'tvm', 'tvm-hub', 'Two-wheeler'], ['e14', 'Nazeer Hussain', ['rider'], 'koz', 'koz-hub', 'Two-wheeler'],
  ['e15', 'Lekha Pillai', ['store', 'production'], 'tvm', 'tvm-hub'], ['e16', 'Gokul Sankar', ['production'], 'tvm', 'tvm-hub'], ['e17', 'Aparna Suresh', ['store'], 'tvm', 'tvm-s1'], ['e18', 'Haris Koya', ['production'], 'koz', 'koz-hub'], ['e19', 'Reshma Babu', ['store'], 'koz', 'koz-hub'], ['e20', 'Tony Varghese', ['rider'], 'koc', 'koc-hub', 'Two-wheeler'],
]

/** Returns false, and changes nothing, if the database already has roles. */
export async function seed(db: Db, password: string) {
  if (password.length < 10) throw new Error('Set SEED_PASSWORD (at least 10 characters) in .env first.')
  const hash = await hashPassword(password), year = new Date().getFullYear()
  return db.tx(async (sql) => {
    if (await sql.one('SELECT 1 FROM roles LIMIT 1')) return false
    await addRoles(sql)
    // An active city needs its manager, and the manager needs the city: cities start as planned and are completed below.
    for (const [id, code, name, , , pins, , notes] of CITIES) await sql.many(`INSERT INTO cities (id, code, name, state, status, pins, notes) VALUES ($1, $2, $3, 'Kerala', 'Planned', $4, $5)`, [id, code, name, pins, notes])
    for (const [i, [id, code, name, type, city, status, address, locality, pin, opened]] of LOCATIONS.entries()) await sql.many('INSERT INTO locations (id, code, name, type, city_id, status, address, locality, pin, phone, opened_on) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)', [id, code, name, type, city, status, address, locality, pin, mobile(101 + i), opened === null ? null : daysAgo(opened)])
    for (const [i, [id, name, roles, city, location, vehicle]] of STAFF.entries()) {
      await sql.many('INSERT INTO employees (id, name, mobile, email, city_id, location_id, status, joined_on, access_reviewed, password_hash, must_change_password) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, false)', [id, name, mobile(200 + i), `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`, city, location, id === 'e20' ? 'Suspended' : 'Active', daysAgo(300 - i * 11), id !== 'e17', hash])
      for (const role of roles) await sql.many('INSERT INTO employee_roles (employee_id, role_id) VALUES ($1, $2)', [id, role])
      if (vehicle) await sql.many('INSERT INTO riders (employee_id, vehicle) VALUES ($1, $2)', [id, vehicle])
    }
    for (const [id, , , status, manager, , launched] of CITIES) await sql.many('UPDATE cities SET status = $2, manager_id = $3, launch_date = $4 WHERE id = $1', [id, status, manager, launched === null ? null : daysAgo(launched)])
    await sql.many(`INSERT INTO company_settings (legal_name, brand_name, registered_state, address, support_phone, support_email, invoice_prefix, credit_note_prefix) VALUES ('Washinton Laundry', 'Washinton', 'Kerala', 'Plot 14, Industrial Estate Road, Kalamassery, Kochi 682036', $1, 'care@example.com', 'INV', 'CN')`, [mobile(1)])
    await addHours(sql)
    await sql.many(`INSERT INTO holidays (id, name, date, kind, location_id, reason) VALUES ('h1', 'Christmas Day', $1, 'Holiday', NULL, ''), ('h2', 'Republic Day', $2, 'Holiday', NULL, ''), ('h3', 'Independence Day', $3, 'Holiday', NULL, ''), ('h4', 'Power maintenance', $4, 'Emergency closure', 'koc-s2', 'Scheduled supply shutdown notified by the building.')`, [`${year}-12-25`, `${year + 1}-01-26`, `${year + 1}-08-15`, daysAgo(-9)])
    return true
  })
}
