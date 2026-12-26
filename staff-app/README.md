# Washinton staff app

A web app (PWA) for the store and production teams, at `/staff` of the panel's site. It works with the staff API in [`backend/`](../backend/README.md) and needs an employee account with the Store Employee or Production Employee role. Each person sees the screens of their own role. Owner, City Manager and Customer Care use the panel, riders the rider app.

`npm run dev` and `npm run build` in the main folder include it. The build goes into `dist/staff`. Packages come from the main folder, so nothing is installed here.

## Screens

| Screen | What is done there | Who |
|---|---|---|
| Home | Open and late work, shortcuts with counts | Both |
| Orders | Search, one order with its next step, garments, how it goes back, cancel, delivery planning | Both, changes by the store |
| Scan | Opens a garment, order, transfer, bag or batch by its QR code or typed code | Both |
| New order, Customers | Counter order, new customer, addresses, prepaid money | Store |
| Quotation | Prices for the inspected garments, send, share the link, note the customer's answer | Store |
| Bills, Hand over, Cash | Issue, payment in parts, PDF, handing over with a count, cash from riders, daily closing | Store |
| Enquiries | People who asked but have not ordered: calls, next call, making them a customer | Store |
| Expenses, Refunds | Sending an expense or a refund request for approval, following it, and paying out a refund that the Owner approved | Store |
| Bags and transfers | Bags from riders, transfers between a Spoke and the Hub, with a count on both sides | Store |
| Inspection | Photos, kind, colour, weight, condition, care label, hold | Both, at the Hub |
| Labels | QR labels for garments and packages, print and print again | Production |
| Floor, Wash batches | Every stage and custom section, moving garments on, batches with programme and machine | Production |
| Quality check, Packing | Good or not good with a reason, do again, packing by scan | Production |
| Stock | What is there, taking out, asking for supplies, receiving them | Both |

Approving expenses and refunds, supplier orders and reports are only in the panel.

## Good to know

- The server decides what a person may do. The app only hides what would be refused.
- The camera and push messages work only over HTTPS (or localhost). A code can always be typed.
- Chrome on Android reads QR codes itself. Other browsers load `jsqr` when the scanner opens.
- Labels are printed through the print window of the phone or computer, several on a page. The size for a label printer is set under `@media print` in `src/index.css`.
- Prices are typed. There is no price list in the system.
- Photos are made smaller on the phone before they are sent.
- Without a network the app opens, but shows no work and saves nothing.
