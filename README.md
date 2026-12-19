# Washinton Laundry Management System: frontend

React interface for Washinton's single-company, multi-city Hub & Spoke laundry operations.
Frontend only: there is no backend, database, authentication or live integration. Every record shown is fictional demonstration data, and changes reset when the page reloads.

## Run

```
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
| `src/services/` | Data store, demo session and the business rules. **The place to connect the REST API.** |
| `src/data/` | Demonstration dataset |
| `src/types/` | Domain models, aligned with the BRD |
| `src/hooks/`, `src/utils/`, `src/layouts/`, `src/pages/` | Shared hooks, helpers, app shell and shared pages |

## Connecting the backend

Pages never import `src/data`. They read through `useCollection` and write through functions in `src/services/*.service.ts`. Replace the bodies in `services/store.ts` and the services with API calls. Rules enforced here are for usability; the backend must enforce them again.

## Values left unset on purpose

The BRD and TRD mark these as unconfirmed, so the interface shows "Not set" and works safely without them:

- GST rates: invoices show no tax split until rates are saved in GST billing
- SLA limits and warning windows: overdue uses each record's own scheduled or promised time until limits are saved
- City Manager expense limit: every expense goes to the Owner until one is saved
- Price list: staff enter quotation amounts by hand
- WhatsApp, payment gateway and Maps providers

The role-permission matrix is a working draft. Working hours are sample values.

## Demo notes

- Preview another role from the account menu (top right).
- The delivery OTP for the demo is `482913`.
