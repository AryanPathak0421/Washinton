# Washinton customer app

The app for customers: book a pickup, approve the price, follow an order, pay a bill. It is a PWA, so it runs in the browser and can be put on the home screen. It works only with the API in [`../backend/`](../backend/README.md), through `/api/customer`.

## Run

The app opens at `/user` of the staff panel's site. From the main folder:

```bash
npm --prefix backend run dev   # the API on port 4000
npm run dev                    # the panel, and this app on http://localhost:5173/user
```

The packages are found in the `node_modules` of the main folder.

Customers sign in with a code from WhatsApp. Without WhatsApp, set `LOG_SIGN_IN_CODES=true` in `backend/.env`: the code is then written to the log of the API. Never do this on a live site.

`npm run build` in the main folder puts the panel in `dist/` and this app in `dist/user/`. The service worker is on only in this build.

## Structure

- `src/screens/`: one file for each part of the app
- `src/components/`: shared parts. `tag.tsx` is the laundry tag that orders and pickups are shown as
- `src/components/Banners.tsx`: the head of the first screen and the row “In the spotlight”. Staff manage both in the web panel, under Company, App banners
- `src/components/ServiceArt.tsx`: the drawn picture of each service
- `src/lib/api.ts`: calls to the API, the sign-in, and `useApi`, which loads and refreshes a screen
- `src/lib/words.ts`: the words and colours for each status
- `public/sw.js`: keeps the app's own files for opening offline. Orders, bills and photos are never kept

## Going live

It goes live together with the panel. `vercel.json` in the main folder sends `/user` and everything below it to this app. The site must use HTTPS. The path is set in `vite.config.ts` (`base`), and also in `public/manifest.webmanifest`, `public/sw.js` and the main `vite.config.ts` and `vercel.json`.

## Messages on the phone

The customer turns them on under Notifications. The browser then gives an address, which the app sends to the API (`src/lib/push.ts`), and `public/sw.js` shows the messages. It works only in the built app, over HTTPS (or on localhost). On an iPhone the app must first be put on the home screen.
