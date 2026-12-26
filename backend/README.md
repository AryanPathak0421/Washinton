# Washinton backend

NestJS API on PostgreSQL, for the web panel and the mobile apps. Phase 1: sign-in, roles, cities, locations, employees, company settings, working hours, holidays and the audit log. Phase 2: customers, enquiries, pickups, orders, inspection and quotations. Phase 3: QR labels, production, wash batches, QC, packing, transfers and delivery. Phase 4: invoices, payments, prepaid balances, credit notes, refunds, expenses and cash. Phase 5: stock, purchasing, notifications, time limits, dashboard, reports and exports. The web panel runs on it.

## Run locally

Needs Node 22+ and the PostgreSQL programs (15 or newer; set `PG_BIN` to their folder if they are not found).

```
npm install
npm run db:setup   # once: a private database in .pgdata on port 5440, and .env
npm run db:seed    # demo data; adds only what is missing
npm run dev        # starts the database and the API on http://127.0.0.1:4000/api
npm test           # wipes and uses only the washinton_test database
npm run db:stop
```

To use another PostgreSQL server, copy `.env.example` to `.env`, set `DATABASE_URL`, and skip `db:setup`.

Demo accounts are the employees from the web panel, for example `rohan.washinton@example.com` (Owner) and `anjali.menon@example.com` (City Manager). All use `SEED_PASSWORD` from `.env`. The Owner sets up an authenticator app at the first sign-in.

## Rules to keep

- Every route needs sign-in unless marked `@Public()`. Add `@Can(module, action)`, and limit rows with `scopeOf(me)`.
- Write the change and its `audit()` in one `db.tx()`.
- Never edit a migration that has run. Add the next numbered file.
- Start every change to an order, its garments or its quotations with `orders.lock()`.
- Lock in this order: orders (by id), then the batch, transfer or invoice, then the machine, customer or rider. `floor.lock()` and `lockInvoice()` do this.
- `orders.location_id` is where the garments are now. Only a received transfer changes it.
- Retail orders leave only when fully paid. B2B orders leave on credit.
- A retail order gets a draft invoice when it is Ready. Delivered B2B orders wait in `invoices/unbilled` until someone makes one invoice for them.
- An issued invoice never changes. Its number, tax rates and both parties' details are fixed at issue. Never set `paid`, `credited` or `refunded` by hand; call `syncOrder()` after changing them.
- Cash goes through `drawer()`, so that it is part of the next daily closing. Cash a rider holds is in `riders.cash_in_hand` until it is handed in.
- GST rates are empty until the business confirms them. Without them, invoices are issued with no tax.
- The delivery OTP goes to the customer by WhatsApp when the delivery starts. `POST deliveries/:id/otp` sends a new one. If it cannot be sent, or with `{ "readOut": true }`, office staff see it once and read it to the customer.
- Tell staff with `tellStaff()` and customers with `tellCustomer()`, in the same transaction as the change. Customers are told only if they agreed (`whatsappConsent`).
- Change stock only with `moveStock()`. It keeps the average cost, writes the movement and warns about low stock.
- Revenue comes from the `order_revenue` view: without tax, after credit notes. Do not add up `orders.amount`.
- `orders.stage_since` is set by the database when the stage changes. Time limits count from it.
- Lists take `q`, `limit` and `offset`, and return `{ total, rows }`. Apps can send `requestId` (a UUID) when creating a pickup or walk-in, so a retry does not create a second one.
- Garment photos are saved in `UPLOAD_DIR`. They are not in the database backups, so copy the folder too.
- Time limits count only the working hours of the place, and stop on its closed days and holidays. The database function `working_due()` does this.
- The promised date of an order (`due_at`) is set at approval: the closing time of the Hub, `promise_days` open days later (`open_day_after()`, Company settings). A date that staff typed stays (`due_auto` is false).
- Customers sign in separately (`src/customer`). Their routes use `@ForCustomer()`, never `@Can()`, and every query is limited to their own id. A change they make goes through the staff services with `asMe(customer)`.
- A payment from Razorpay is recorded only after it is read back from Razorpay. If the invoice was paid meanwhile, the money waits under "Online payments" until a manager records what was done with it.
- Send `Authorization: Bearer <token>`. Errors are `{ status, message, fields? }`; `message` can be shown to the user.

## Endpoints (under `/api`)

| Area | Routes |
|---|---|
| Sign-in | `POST auth/login`, `auth/mfa`, `auth/change-password`, `auth/logout`; `GET auth/me` |
| Places | `GET/POST cities`, `PUT cities/:id`, `POST cities/:id/status`, `GET locations`, `GET locations/:id`, `PUT hubs/:id`, `POST spokes`, `PUT spokes/:id` |
| Staff | `GET/POST employees`, `GET/PUT employees/:id`, `POST employees/:id/status`, `/access-review`, `/reset-access`; `GET roles`, `POST roles/:id/permissions` |
| Company | `GET/PATCH company`, `GET/PUT working-hours`, `PUT/DELETE working-hours/:placeId`, `GET/POST holidays`, `PUT/DELETE holidays/:id`, `GET audit-logs` |
| Banners of the customer app | `GET/POST banners`, `PUT/DELETE banners/:id`, `PUT banners/order`, `POST banners/:id/picture` (the image is the body), `DELETE banners/:id/picture`. They need the Company settings permission |
| Customers | `GET/POST customers`, `GET/PUT customers/:id`, `POST customers/:id/status`, `PUT customers/:id/credit-terms`, `POST customers/:id/addresses`, `PUT/DELETE customers/:id/addresses/:addressId`; `GET coverage?cityId&pin` |
| Enquiries | `GET/POST enquiries`, `GET/PUT enquiries/:id`, `POST enquiries/:id/follow-ups`, `/convert` |
| Pickups | `GET/POST pickups`, `GET pickups/:id`, `POST pickups/:id/assign`, `/start`, `/collect`, `/fail`, `/cancel`, `/receive`; `GET schedule-check?locationId&at` |
| Orders | `GET orders`, `GET orders/:id`, `POST orders/walk-in`, `POST orders/:id/fulfilment`, `/cancel` |
| Inspection | `GET orders/:id/garments`, `PUT orders/:id/garment-count`, `POST garments/:id/photos` (the image is the body), `GET garments/:id/photos/:photoId`, `POST garments/:id/inspect`, `/hold`, `/release` |
| Complaints | `GET complaints`, `GET complaints/:id`, `POST complaints/:id/reply` (to the customer, to the customer and resolve, or an internal note). Uses the Enquiries permission |
| Quotations | `GET/POST quotations`, `GET quotations/:id`, `POST quotations/:id/send`, `/decide` |
| Production | `POST orders/:id/labels`, `GET garments`, `GET garments/:id`, `POST garments/:id/reprint`, `GET production/summary`, `POST production/move`, `GET/POST production/sections`, `PUT/DELETE production/sections/:id`, `GET/POST machines`, `PUT machines/:id` |
| Wash batches | `GET/POST batches`, `GET batches/:id`, `POST batches/:id/start`, `/complete`, `/cancel` |
| QC and packing | `POST garments/:id/qc`, `/reprocess`; `GET orders/:id/packing`, `POST orders/:id/pack-scan`, `/ready` |
| Transfers | `GET/POST transfers`, `GET transfers/:id`, `POST transfers/:id/send`, `/arrive`, `/receive`, `/cancel` |
| Delivery | `GET deliveries`, `GET deliveries/:id`, `POST deliveries/:id/schedule`, `/start`, `/otp`, `/confirm`, `/fail`; `POST orders/:id/collect`; `GET riders`, `POST riders/:id/duty`, `POST riders/me/position` (from the rider's phone, only on duty) |
| Invoices | `GET invoices`, `GET invoices/:id`, `GET invoices/unbilled`, `POST invoices/periodic`, `POST invoices/:id/issue`, `/cancel`, `/payments`; `GET payments`, `GET b2b-credit` |
| Customer links | Staff: `GET quotations/:id/link`, `GET invoices/:id/link`, `GET invoices/:id/pdf`. Without sign-in: `GET/POST public/quotations/:token`, `GET public/invoices/:token`, `/pdf`, `POST public/invoices/:token/pay` |
| Online payments | `GET online-payments`, `POST online-payments/:id/settle`; without sign-in: `POST payments/online/confirm`, `POST payments/razorpay/webhook` |
| Prepaid | `POST customers/:id/top-ups`, `GET prepaid-ledger` |
| Credit notes and refunds | `GET/POST credit-notes`, `POST credit-notes/:id/issue`, `/cancel`; `GET/POST refunds`, `POST refunds/:id/decide`, `/pay` |
| Expenses and cash | `GET/POST expenses`, `POST expenses/:id/decide`; `GET cash-drawers`, `GET/POST cash-closings`, `POST riders/:id/cash` |
| Stock | `GET/POST items`, `PUT items/:id`, `GET stock`, `PUT stock/minimum`, `POST stock/adjustments`, `GET stock/movements`, `GET/POST stock/requests`, `POST stock/requests/:id/decide`, `/dispatch`, `/receive` |
| Purchasing | `GET/POST suppliers`, `GET/PUT suppliers/:id`, `POST suppliers/:id/payments`; `GET/POST purchase-orders`, `GET purchase-orders/:id`, `POST purchase-orders/:id/place`, `/receive`, `/cancel`; `GET goods-receipts` |
| Notifications | `GET notifications`, `POST notifications/read`, `GET notifications/history`, `POST notifications/:id/retry`, `GET notification-rules`, `PUT notification-rules/:event`, `POST invoices/:id/remind`, `POST/DELETE push-devices`, `GET/POST/DELETE web-push` |
| Open work | `GET work-items`, `GET sla-rules`, `PUT sla-rules/:stage` |
| Reports | `GET dashboard`; `GET reports/orders?by=city\|hub\|receivedAt\|type\|intake\|fulfilment\|stage\|service`, `reports/trend?split=`, `reports/customers`, `/pickups`, `/deliveries`, `/production`, `/inventory`, `/finance`, `/localities`. All take `from`, `to`, `cityId` and `locationId` |
| Exports (CSV) | `GET exports/:name`: `orders`, `pickups`, `deliveries`, `invoices`, `credit-notes`, `payments`, `expenses`, `stock-movements` |
| Web panel | `GET panel/data`: everything the signed-in person may see, in one answer. Finished records older than 180 days are left out; use the exports for those. `POST exports/log`: records a file the panel made from the rows on screen |
| Staff app | `GET staff/places`: cities, locations and the office number for any signed-in employee, and the names of the city's riders for those who plan transfers |
| Sessions | `DELETE sessions/:id`, `DELETE employees/:id/sessions` |
| Backups | `GET backups` |
| Customer sign-in | `POST customer/code`, `/verify`, `/register` (new number), `/logout`; `GET customer/about` |
| Customer app | `GET customer/banners` (those that are on today, for the city of the default address), `GET customer/banners/:file` (the picture, without sign-in); `GET/PUT customer/me`; `POST customer/addresses`, `PUT/DELETE customer/addresses/:id`; `GET customer/coverage?cityId&pin`; `GET/POST customer/pickups`, `GET customer/pickups/:id`, `GET customer/pickup-slots?addressId` (the next 7 days, inside the hours of the Hub), `POST customer/pickups/:id/reschedule`, `/cancel`; `GET customer/orders`, `/orders/:id`, `GET customer/orders/:id/destinations`, `POST customer/orders/:id/destination`, `/cancel`; `GET/POST customer/complaints`, `GET customer/complaints/:id`, `POST customer/complaints/:id/messages`; `GET customer/photos/:id`; `POST customer/quotations/:id/decide`; `GET customer/invoices`, `/invoices/:id/pdf`, `POST customer/invoices/:id/pay`; `GET customer/prepaid`; `GET customer/notifications`, `POST customer/notifications/read`; `POST/DELETE customer/push-devices` (Expo), `POST/DELETE customer/web-push` (browser) |
| Status | `GET health` |

## WhatsApp

Set `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID` from Meta's WhatsApp Cloud API. Until then, messages are kept with the status "Not sent". Each customer event needs a template approved by Meta, named after the event (`order_ready`, `pickup_confirmed`, and so on), with the same fields in the same order as `GET notification-rules`. `delivery_otp` must be an authentication template with a copy-code button. Changing the wording here does not change the approved template. "Sent" means WhatsApp accepted the message; delivery receipts are not read yet.

Three templates need care: `sign_in_code` is also an authentication template with a copy-code button, and `quotation_sent` and `payment_reminder` now end with a link. Without WhatsApp, customers cannot sign in to the app. For development, `LOG_SIGN_IN_CODES=true` writes the code to the log instead.

## Online payments (Razorpay)

Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. In the Razorpay dashboard, add the webhook `https://<api address>/api/payments/razorpay/webhook` for the events `payment.authorized` and `payment.captured`. The customer pays on Razorpay's own checkout, so card data never comes here. If both the page and the webhook fail, the server asks Razorpay itself every 10 minutes. Refunds are made in the Razorpay dashboard.

## Push notifications

The mobile apps send their Expo push token to `push-devices` after sign-in and remove it at sign-out. `EXPO_ACCESS_TOKEN` is needed only if push security is on in the Expo account.

The customer app in the browser sends its push subscription to `customer/web-push`, the rider and staff apps to `web-push`, and the server sends to the browser's own push service, encrypted. This needs no account and no setting: the key comes from `APP_KEY`. With a new `APP_KEY`, each phone gets messages again after the app is opened once. The server must be able to reach the push services of Google, Mozilla, Apple and Microsoft.

## Put it on a server

Needs a Linux server with Docker, and a domain name for the API that points to it. The files are in `hosting/`.

1. Copy `hosting/.env.example` to `hosting/.env` and fill in the addresses, `DB_PASSWORD` and `APP_KEY`. Keep a copy of `APP_KEY` somewhere else.
2. In `hosting/`, run `docker compose up -d --build`. HTTPS is set up by itself.
3. Create the first Owner. The temporary password is shown once:
   `docker compose exec api node dist/src/db/cli.js owner --name "Full Name" --email owner@company.com --mobile 9876543210 --company "Legal name"`
4. Build the web panel with `VITE_API_URL=https://<api address>/api`.
5. Sign in, set up the authenticator app, then add the first city, its manager, and activate them.

Without Docker: `npm ci`, `npm run build`, set `NODE_ENV=production`, `npm run owner:create -- --name ...`, `npm start`, with nginx or Caddy in front and `TRUST_PROXY=1`. Demo data is refused when `NODE_ENV=production`.

## Backups

With `BACKUP_DIR` set, the server makes a backup every 15 minutes, keeps all of the last day and then one per day for 30 days, and restores the newest one into an empty test database once a day. The panel shows the result under Backup & recovery. The database user must be allowed to create databases for that test.

Backups on the same disk do not help if the disk fails. Turn on the `offsite` copy in `hosting/.env`, which sends backups and photos to any S3-compatible storage every 5 minutes.

To restore: make a new empty database, point `DATABASE_URL` at it, and run `npm run restore -- <file>` (Docker: `docker compose run --rm api node dist/src/db/cli.js restore /data/backups/<file>`). Then put the photos back into `UPLOAD_DIR` and use the same `APP_KEY`. It refuses a database that already has data.
