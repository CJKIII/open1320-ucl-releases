# Open1320 UCL — Android tester builds

Buy and sell cars in the **Used Car Lot** of Oblong's Open1320 Legends remake, from your
phone. Live server, real listings, real money — a purchase here spends your actual in-game
cash.

## Install

**[⬇ Download the latest APK](https://github.com/CJKIII/open1320-ucl-releases/releases/latest)**

1. Open that link on your **phone** and tap the `.apk` file under **Assets**.
2. Chrome warns about downloading this file type — choose **Download anyway**.
3. Tap the downloaded file. Android will say Chrome isn't allowed to install apps —
   tap **Settings**, turn on **Allow from this source**, then back out and tap it again.
4. Install, open, and sign in with your normal 1320 Legends account.

> Step 3 is unavoidable for any app that doesn't come from the Play Store. It looks alarming
> but it is just Android's standard sideload prompt.

Android 7.0 or newer.

## Updates

The app checks for new builds when it starts and shows an **Update available** bar at the
bottom. Tap **Get**, then tap the download to install over the top. Your login is kept.

## What works

- Sign in against the live server
- Browse the whole lot — filter by make and engine, sort, jump straight to a listing number
- Every car rendered front-on in that listing's own paint, wheels and tyres
- Full spec sheet and the installed-parts list
- **Buy** — this is real, it spends your in-game money

## Not working yet (waiting on the server side)

- **Your cash balance** shows a placeholder — the endpoint that returns it hasn't been
  deployed yet.
- **Sell / Trade** — there's no garage endpoint to list your own cars from.
- **Car names** — only some cars have their proper name; the rest show as `Car #123`.
- **Rear photos** are switched off for now. Front view only.

## Bugs

Please report anything odd to **fdt** with a screenshot and, if you can, the listing number.
Useful to include: your phone model, and what you tapped just before it went wrong.
