# Anti-Squat Lab

One Mustang, launched side by side at four rear anti-squat settings (27%, 100%, 120% and 160% by default).
A side-view physics model shows rear squat or separation, the tire hit, wheelspin and front-end lift.

## Layout

| Path | What it is |
|---|---|
| `src/head.html` | Styles and markup |
| `src/sim.js` | Physics model (runs in a Web Worker when available) |
| `src/app.js` | Lanes, playback, traces, results, setup sheet |
| `fonts/` | Barlow Condensed and IBM Plex, SIL OFL 1.1 (`fonts/OFL.txt`) |
| `build.mjs` | Builds `../anti-squat-lab.html` (web page) and the Android assets |
| `android/` | Minimal WebView app that loads the bundled page offline |

## Build

```sh
node anti-squat-lab/build.mjs        # web page + android/app/src/main/assets
```

The Android APK is built by `.github/workflows/anti-squat-lab-apk.yml` on every push that touches
`anti-squat-lab/`, and attached to a GitHub release.

### Keeping the same signing key between builds

Without a saved key, each build is signed with a new one-off key, so installing a newer build means
uninstalling the old one first. To keep one key, create a keystore with alias `asl` and add two
repository secrets: `ASL_KEYSTORE_B64` (the keystore, base64-encoded) and `ASL_KEYSTORE_PASSWORD`.
