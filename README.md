# Hide & Seek: Infection 🧟

A real-world, GPS-based hide-and-seek game for **iOS and Android** (one Expo / React Native codebase).

- **iOS** uses **Apple Maps**, **Android** uses **Google Maps**, both showing your live position.
- Someone creates a game and gets a random **6-digit code**; everyone else joins with it.
- **Hunters:** 1 per 10 players (1–10 → 1 hunter, 11–20 → 2, 21–30 → 3, …), picked at random at start.
- Hiders get a **head start**. When it ends, and then every **ping interval**, hunters receive every hider's **exact GPS location** on their map (with an accuracy circle). Hiders get a buzz + banner each time they're pinged.
- **Tagging:** a hunter gets within the **tag distance** (checked against both players' *live* GPS on the server) and presses **Tag**. Hiders also have an "I've been caught" button as a fallback.
- **Become spectator/hunter?** The tagged player's phone shows *"You got tagged, become spectator/hunter?"*
  - **Yes** → they join the hunters (infection) and can tag others.
  - **No** → they become a **spectator**: they watch the same map as the hunters (pings + live hunters) but can't tag.
- Hunters and spectators see the hunters live on the map. Hiders never see anyone.
- The game ends when **every hider has been found**. The results screen shows the best hider, survival times and top hunters; the host can replay with the same code.
- Background location keeps tracking you with the phone locked (needs "Always" permission).
- Rejoins automatically if the app is closed or the network drops.

Host-adjustable rules (lobby): head start (default 2:00), ping interval (default 1:00), tag distance (default 15 m).

```
hide-and-seek/
├── server/   Node.js + Socket.IO game server (rooms, codes, roles, pings, tagging)
└── app/      Expo app (iOS + Android)
```

## 1. Run the server

```bash
cd server
npm install
npm start          # listens on :3000
npm test           # game logic + end-to-end socket tests
```

### Free hosting on Render
1. Sign up at **render.com** with your GitHub account (free, no card needed).
2. **New → Blueprint**, pick this repo, click **Apply**. It reads `render.yaml` and deploys `server/`.
3. Copy the URL it gives you (e.g. `https://hide-and-seek-server-xxxx.onrender.com`) and open `<url>/health` to check it says `"ok": true`.
4. Copy `app/.env.example` to `app/.env.local` and put that URL in it.

Free-plan limits: the server sleeps after ~15 minutes with nobody connected and takes up to a minute to wake on the
first connection (the app reconnects automatically). Games are kept in memory, so a sleep or redeploy clears them —
it only sleeps when nobody is connected, so games in progress are fine.

Prefer something else? Railway, Fly.io or any VPS work too; a `Dockerfile` is included.
Everything is kept in memory, so a single instance is enough for many simultaneous games.

## 2. Run the app

**Free, no Mac, no Apple fee — Expo Go:** install *Expo Go* from the App Store / Play Store, then run
`npx expo start --tunnel` in `app/` and scan the QR code. Everything works except tracking with the screen locked
(keep the app open while playing).

For locked-screen tracking you need a **development build**:

```bash
cd app
npm install
cp .env.example .env.local    # then edit it to point at your server
export GOOGLE_MAPS_API_KEY=your-android-maps-key                 # Android only; iOS uses Apple Maps
npx expo run:ios       # needs a Mac with Xcode
npx expo run:android   # needs Android Studio / SDK
```

Or build in the cloud with EAS (no Mac needed for iOS builds):

```bash
npm install -g eas-cli
eas build --profile preview --platform all
```

(Add `GOOGLE_MAPS_API_KEY` and `EXPO_PUBLIC_SERVER_URL` as EAS environment variables.)

### Google Maps API key (Android)
Google Cloud Console → enable **Maps SDK for Android** → create an API key (restrict it to your package name `com.example.hideandseekinfection` and signing SHA-1).
Change the bundle ID / package name in `app/app.config.js` before publishing.

## How it plays

1. Everyone opens the app. One person taps **Create a game** and shares the code.
2. Others enter the code and **Join**. The lobby shows players and how many hunters there'll be.
3. Host taps **Start**. Roles are revealed. Hiders run during the head start.
4. Hunters get pings with exact locations, go find people, get within range and tap **Tag**.
5. Tagged hiders choose: **Yes** to become a hunter, **No** to spectate. The game ends when no hiders are left.

## Notes / limits
- GPS is typically accurate to 5–15 m outdoors and worse indoors; tagging allows a little slack based on reported accuracy (capped at 15 m).
- The server trusts the phone's reported GPS, so it's built for playing with friends, not anti-cheat.
- iOS shows a blue location indicator and Android shows a notification while background tracking is on — required by the OS.
