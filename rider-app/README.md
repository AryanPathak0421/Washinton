# Washinton rider app

A web app (PWA) for riders, at `/rider` of the panel's site. It works with the staff API in [`backend/`](../backend/README.md) and needs an employee account with the Rider role.

`npm run dev` and `npm run build` in the main folder include it. The build goes into `dist/rider`. Packages come from the main folder, so nothing is installed here.

## Screens

| Screen | What the rider does there |
|---|---|
| Sign in | Work email and password, the authenticator code if one is set up, and a new password at the first sign-in |
| Stops | Goes on and off duty, and sees pickups, deliveries and transfers in the order of their time |
| Pickup | Directions, call, start, weight and bags, or the reason why it was not possible. Then shows the bag number at the Hub. |
| Delivery | Where to get the order, directions, call, start, and the customer's OTP at the door |
| Transfer | Bags between a Spoke and the Hub. The stores count in their own accounts, the rider says when they arrive. |
| Done | Finished stops, and those that wait for a new time |
| Account | Cash to hand in, vehicle, password, install, sign out |

## Good to know

- The OTP is never shown to a rider. Customers read it out, and only the office can send a new one.
- The position is sent every 30 seconds during a trip and every 2 minutes otherwise, only on duty and only while the app is open on the screen. A web app gets no position in the background. Phones allow it only on `https`.
- A Retail order that is not fully paid cannot leave. Riders cannot record payments: staff do that in the panel and can mark the cash as held by the rider.
- Without a network the app opens, but shows no stops and saves nothing.
- New stops show up within half a minute while the app is open.
- Push messages: the rider turns them on under Notifications. They tell about new pickups, deliveries and transfers, also when the app is closed, and need the built app over HTTPS (or localhost). On an iPhone the app must first be on the home screen.
