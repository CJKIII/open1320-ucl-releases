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

### Signing

Every build is signed with one permanent key, so updates install over each other. The key is committed
encrypted at `android/signing/release.jks.gpg`; its passphrase lives only in the `ASL_SIGNING_PASSPHRASE`
repository secret. Without that secret the workflow stops before publishing. See `android/signing/README.md`.
