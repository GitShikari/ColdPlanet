# ColdPlanet

ColdPlanet is an unofficial Expo and React Native client for “The Monopoly streaming service of India”. The project grew out of an experiment to see whether the service’s three-hour free viewing allowance could be used to watch throughout a month via its web API. The service determines playback availability.

You can sign in with your own phone number. ColdPlanet includes browsing and search, HLS playback, Android Widevine DASH playback, and device-local Continue Watching with saved playback settings.

## Run locally

Prerequisites include Node.js 22 LTS (22.13 or later) and npm. Use an Android device for Widevine playback.

```sh
npm ci
cp .env.example .env
```

Set `EXPO_PUBLIC_API_DOMAIN` in your local `.env` to the base domain of the backend you use, then run `npm start`. You can also set the domain from the app’s settings.

## Verify and build

```sh
npm run test:verify
npx tsc --noEmit
```

The default verification suite uses synthetic sessions. The optional `npm run test:verify -- --captures` suite also uses private local response captures and a loopback HTTP server.

With the Android SDK installed, run `npm run android` to generate and run a local development build. The native project is generated from the Expo configuration. Keep release signing keys and built packages in your local build environment.
