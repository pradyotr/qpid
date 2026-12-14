# qpid

You write a private letter (typed or doodled) to someone you know but have
drifted from. If they ever write one to you too, while both wishes are active,
qpid tells you both: "you're thinking of each other". Neither person ever sees
the letters. There is no chat. People take it from there on WhatsApp, a call and so on.

## Product decisions (made 2026-12-14)
- **Phone numbers are the only identifier.** No Instagram, Facebook or X for now.
  Their APIs don't expose friend lists anyway.
- **Wish cap: 3 active at once.** A wish = an intent on the server. Refreshing an
  active wish doesn't count against the cap.
- **Match window:** 30 days by default. Each user can choose 7–90 days. Writing another
  note with "send a wish" on refreshes the window. A match needs both wishes active at the same time.
- **Diary-only mode:** a note can be saved without sending a wish.
- **Notes live on the device only**, in encrypted SQLCipher. **v1.1:** optional
  end-to-end encrypted backup (passphrase → Argon2 key). The server stores only ciphertext.
- Expired and withdrawn wishes are **kept** (for later features). Expiry is lazy, with no cron.
- Withdrawing a wish starts a 7-day cooldown before you can wish for that number again.
- "Never match me with X" blocks are by phone hash.
- Once a pair has matched, further wishes between them are refused (`already_matched`).
- Pushes never contain names or text. The app maps the match back to a name on the device.

## Privacy model (don't break these)
- The server never stores a raw phone number, name or note. Identifiers are
  `HMAC-SHA256(pepper, "phone:<E.164>")`. The pepper is not in the DB (env now, KMS in prod).
  `key_version` columns exist for pepper rotation.
- The address book is never uploaded. People are merged on the device (union-find
  over shared numbers, see `app/src/lib/people.ts`). Only the numbers of the
  person you wish for are sent, and only so the server can hash them.
- `person_ref` is a random UUID per person, made on the device. The server returns
  *your own* ref in a match, so the server never needs names.
- Request logs record the method, route and status only, never bodies.

## Layout
- `server/`: Go 1.25 + Postgres (pgx). `internal/matching` is the core rule.
  - The mutual check runs in one transaction. It takes sorted `pg_advisory_xact_lock`s
    on every hash on both sides, so two people wishing at the same moment produce
    exactly one match (tested in `TestConcurrentMutualWishesMatchOnce`).
  - The outbox table + push worker (Expo push service) delivers notifications.
  - Rate limits live in Postgres (`rate_limits`). Move them to Redis under real load.
  - OTP: `QPID_SMS=log` prints codes to the server log. A real SMS or WhatsApp OTP provider is still TODO.
- `app/`: Expo SDK 58, expo-router (`src/app`), react-native-skia + perfect-freehand
  for doodles, Gesture Handler v3 hooks (`usePanGesture`), Reanimated 4.
  - Note styles are data: `src/notes/styles.ts` (planned: fountain pen, sumi,
    sharpie, Kashmiri mashq, Kalam).
  - It needs a dev build (SQLCipher and push don't work in Expo Go): `npx eas-cli build --profile development`.

## Device testing (current phase)
- `QPID_AUTH=open` (set in docker-compose.yml): sign in with only a phone number, no OTP.
  The app asks `GET /v1/auth/mode` and uses `POST /v1/auth/open`. **Set it back to `otp` before real users.**
- Test builds allow plain HTTP (`NSAllowsArbitraryLoads`, Android `usesCleartextTraffic`), and the
  server address can be edited on the welcome screen (default `http://172.20.10.4:8787`, this PC on the
  iPhone hotspot). Remove both before release.
- iPhone: `.github/workflows/ios.yml` → `qpid-ipa` artifact (unsigned, push entitlement stripped) → AltStore.
  A free Apple ID has no push, so home refreshes when the app returns to the foreground.
  AltStore's 3-app limit is already full with Hisaab + Ancient: remove one to install qpid.
- Android: `.github/workflows/android.yml` → `qpid-apk` (signed with the debug key).

## Commands
- Backend: `docker compose up -d --build` → API on http://localhost:8787.
- Go has no local toolchain. Use Docker:
  `MSYS_NO_PATHCONV=1 docker run --rm --network qpid_default -v "E:/personal/qpid/server:/src" -v qpid-gomod:/go/pkg/mod -w /src -e QPID_TEST_DATABASE_URL=postgres://qpid:qpid@db:5432/qpid_test?sslmode=disable golang:1.25 go test ./...`
- App: `cd app && npx tsc --noEmit && npx expo-doctor`. Install packages with `npx expo install` (use `npm i --legacy-peer-deps` for plain JS libs).
- Expo APIs change every SDK. Check https://docs.expo.dev/versions/v58.0.0/ before you write native-API code (see app/AGENTS.md).

## Not done yet
- A real OTP provider, Apple and Google store accounts, and an EAS project id (`npx eas-cli init`, needed for push).
- Recycled numbers: whoever verifies a number gets that account. Plan: start a fresh account if the old one has been inactive for 6 months or more.
- Production pepper in a KMS, hosting, TLS, App Attest / Play Integrity.
- Encrypted backup (v1.1).
