# Washinton Laundry Management System: frontend

React interface for Washinton's single-company, multi-city Hub & Spoke laundry operations. It works only with the API in [`backend/`](backend/README.md): sign-in, data and every save go through it.

The app for customers is in [`customer-app/`](customer-app/README.md). It opens at `/user` of the same site. The app for riders is in [`rider-app/`](rider-app/README.md) and opens at `/rider`. The app for store and production teams is in [`staff-app/`](staff-app/README.md) and opens at `/staff`. `npm run dev` and `npm run build` include all three.

## Run

```
npm --prefix backend run dev   # the API, set up as in backend/README.md
npm install
npm run dev        # http://localhost:5173
npm run build      # type check and production build
```

## Structure

| Folder | Contents |
|---|---|
| `src/routes/navigation.ts` | One registry of all screens. Routes, sidebar, breadcrumbs, search and permission checks come from it. |
| `src/modules/` | One folder per milestone: `foundation`, `customers`, `production`, `operations`, `reports` |
| `src/components/` | `ui` (controls, dialogs), `data` (table, form, export, stats), `charts`, `domain` (timeline, Hub & Spoke map) |
| `src/services/` | API calls, the signed-in session and the data on screen |
| `src/types/` | Domain models, aligned with the BRD |
| `src/hooks/`, `src/utils/`, `src/layouts/`, `src/pages/` | Shared hooks, helpers, app shell and shared pages |

## Connecting the backend

The panel loads `GET /api/panel/data` after sign-in, after every save and once a minute. Pages read it through `useCollection` and save through the functions in `src/services/*.service.ts`. Rules checked here are for usability; the backend checks them again.

In development, Vite passes `/api` to `http://127.0.0.1:4000`. For a live site, either serve the API under `/api` on the same address, or build with `VITE_API_URL` and add the site to `CORS_ORIGINS` of the backend.

## Google Maps

`shared/maps.tsx` holds the maps, address search and travel times for the panel and the three apps. Copy `.env.example` to `.env.local` and set `VITE_GOOGLE_MAPS_KEY`. On the live site, set the same name in the host's build settings.

Everyone who opens the site can read this key, so limit it in Google Cloud to your site addresses and to the Maps JavaScript, Places (New), Geocoding and Routes APIs, with a daily quota and a budget alert. Never commit it. Without a key, the written address and the links to Google Maps still work.

## Pages without sign-in

Customers open `/q/<token>` (approve or reject a quotation) and `/i/<token>` (see, download and pay an invoice) from a message. Set `PUBLIC_URL` of the backend to this panel's address, so that messages carry these links.

## Values left unset on purpose

The BRD and TRD mark these as unconfirmed, so the interface shows "Not set" and works safely without them:

- GST rates: invoices show no tax split until rates are saved in GST billing
- SLA limits and warning windows: overdue uses each record's own scheduled or promised time until limits are saved
- City Manager expense limit: every expense goes to the Owner until one is saved
- Price list: staff enter quotation amounts by hand
- WhatsApp and Razorpay accounts: without them, staff copy the customer link and send it themselves, and payments are taken at the counter

The role-permission matrix is a working draft. Working hours are sample values.
