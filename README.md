# Sagar Resort front desk

A front desk app for Sagar Resort, made to replace its paper registers and Excel sheets. This first version is a working prototype. It starts with made-up guests and bookings, so the owner and receptionist can try it before the full system is built.

It works on a computer and on a phone.

## Start the app

You need [Node.js](https://nodejs.org) 22.18 or newer.

```
npm install
npm run dev
```

Then open http://localhost:5173.

Run `npm install` again whenever you pull changes that add a package.

## What it does

| Page | What it is for |
| --- | --- |
| Home | Today's arrivals, departures, dues, room status and resort activity |
| Calendar | Bookings by date and by room |
| New booking | A booking in five steps: guest, details, rooms, services, summary |
| Check-in | Guests due to arrive, and their ID records |
| Check-out | The bill, extra charges, payments, refunds and the printed or PDF invoice |
| Rooms | Clean, dirty, occupied and out of order rooms |
| Guests | Saved guests and their past stays |
| Inventory | Stock, and what was used or damaged |
| Staff | The staff list and attendance (owner only) |
| Settings | Prices, taxes, rooms and backups (owner only) |

The owner can do everything. The receptionist can run the front desk, but refunds and cancelled bill entries wait for the owner's approval.

The app only records payments. It does not take them.

## Where the records are kept

- **In the browser (as it starts):** no login is needed, and **View as** at the top switches between the owner and the receptionist. The records stay on that one browser, so clearing its data removes them.
- **In a shared database (optional):** everyone signs in and sees the same records. Follow [supabase/SETUP.md](supabase/SETUP.md).

Never put real keys or passwords in the code. `.env.local` holds the database settings, and Git ignores it.

## Scanning IDs (optional)

On the Windows computer that the scanner is connected to, double-click `scanner/Start scanner.cmd` and leave its window open. If the app is opened from another address than localhost, add that address at the top of `scanner/scan-helper.ps1`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app while you work on it |
| `npm test` | Runs all the tests, including the database rules |
| `npm run lint` | Looks for common mistakes in the code |
| `npm run build` | Checks the types and makes the finished app in `dist` |
| `npm run preview` | Opens the finished app from `dist` |

Run the tests, lint and build before you push.

## Where things are

| Place | What is there |
| --- | --- |
| `src/screens/` | One file for each page, and the parts they use |
| `src/rules.ts` | Money, GST, availability, permissions and other rules |
| `src/newBooking.ts` | The rules for making a booking |
| `src/types.ts` | The shape of every record |
| `src/sample.ts` | The made-up starting data |
| `src/data.ts`, `src/cloud.ts` | Saving in the browser, and in the shared database |
| `src/Invoice.tsx`, `src/invoicePdf.ts` | The printed invoice, and its PDF |
| `src/components/kokonutui/` | Components from [Kokonut UI](https://kokonutui.com) (MIT), changed for this app |
| `src/assets/rooms/` | Room photos, named after the room type, such as `deluxe.jpg` |
| `src/assets/stock/` | Stock photos, named after the item, such as `Bed sheets.jpg` |
| `scanner/` | The helper that lets the app use a scanner |
| `supabase/` | The shared database: setup steps, rules and tests |

The photos are loaded by folder, so no code mentions them by name. Do not delete them as unused.

Built with React, TypeScript, Vite and Tailwind CSS.
