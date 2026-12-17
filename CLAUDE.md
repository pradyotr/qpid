# qpid

You write a private letter (typed or doodled) to someone you know but have
drifted from. If they ever write one to you too, while both wishes are active,
qpid tells you both: "you're thinking of each other". Letters stay private unless
their writer shares them. Matched people get a shared notebook. Anyone can also
throw a "message in a bottle" to a random user. There is no live chat.

## Product decisions (made 2026-12-14)
- **Phone numbers are the only identifier.** No Instagram, Facebook or X for now.
  Their APIs don't expose friend lists anyway.
- **Name-only people:** you can write to just a name (`phones: []`). Everything works except wishes and blocks, until
  you add a number (from contacts or typed). If that number already belongs to someone saved, the letters move to them.
- **Wish cap: 3 active at once.** A wish = an intent on the server. Refreshing an
  active wish doesn't count against the cap.
- **Match window:** 30 days by default. Each user can choose 7–90 days. Writing another
  note with "send a wish" on refreshes the window. A match needs both wishes active at the same time.
- **Diary-only mode:** a note can be saved without sending a wish.
- **Diary letters live on the device only**, in encrypted SQLCipher, until their writer shares one. **v1.1:** optional
  end-to-end encrypted backup (passphrase → Argon2 key). The server stores only ciphertext.
- Expired and withdrawn wishes are **kept** (for later features). Expiry is lazy, with no cron.
- Withdrawing a wish starts a 7-day cooldown before you can wish for that number again.
- "Never match me with X" blocks are by phone hash.
- Once a pair has matched, further wishes between them are refused (`already_matched`).
- Pushes never contain names or text. The app maps the match back to a name on the device.

## Notebooks (decided 2026-12-15)
- A letter is a list of pages (`Page`: body, strokes, stickers). Positions are divided by the page width.
- **Bottles:** the server picks a truly random reader. The two take turns in one notebook. Neither ever
  learns who the other is, so the API must never return anything that identifies them. Either one can let
  the bottle drift away, or report it. A report keeps the pair apart.
- **Match notebooks:** both can add at any time. "Share your letters" copies chosen diary letters into it.
- Each turn adds one entry: new pages, plus doodles and photos on older pages (`marks`). Old ink can't be changed.
- **End-to-end encrypted** (NaCl box, `app/src/lib/boxes.ts`). The server stores only boxes. Bottles and matches use
  different keys, so a match can't recognise you in a bottle. A reinstall makes new keys: older entries
  can't be opened again ("the sea got to this page").
- Pages from others are untrusted: `readPage` in `app/src/notes/pages.ts` allows only embedded `data:` images, never URLs.
- Photos are cut on the phone, and only the cut-out is kept. Deleting an account deletes its notebooks for both people.

## Privacy model (don't break these)
- The server never stores a raw phone number, name or readable letter. Identifiers are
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
- `app/`: Expo SDK 58, expo-router (`src/app`), react-native-svg + perfect-freehand
  for doodles, Gesture Handler v3 hooks (`usePanGesture`), Reanimated 4.
  - Note styles are data: `src/notes/styles.ts` (planned: fountain pen, sumi,
    sharpie, Kashmiri mashq, Kalam).
  - It needs a dev build (SQLCipher and push don't work in Expo Go): `npx eas-cli build --profile development`.

## Two apps, one codebase (decided 2026-12-17)
- **qpid lab** (`com.pradyotr.qpid.lab`, testing, every feature) and **qpid** (`com.pradyotr.qpid`, Play Store, approved
  features only). Never fork the code. Release steps and one-time setup: `deploy/RELEASING.md`.
- App: `EXPO_PUBLIC_VARIANT` = `lab` (default) or `store`. `app/app.config.js` holds the differences, `app.json` what they share.
  In code use `LAB` and the feature flags from `app/src/lib/variant.ts`. Unapproved screens are also cut out in `metro.config.js`.
- Server: `QPID_ENV` = `production` (default) or `lab`. Production refuses open sign-in, `QPID_SMS=log` and bottles.
- Work on a short branch and merge into `main` when `ci` passes. `main` builds lab. A tag like `v1.0.0` builds the store app.
- Deploy the server before the app, and keep it working with older app versions.

## Device testing (qpid lab)
- `QPID_AUTH=open` (set in docker-compose.yml, needs `QPID_ENV=lab`): sign in with only a phone number, no OTP.
  The app asks `GET /v1/auth/mode` and uses `POST /v1/auth/open`.
- Lab builds allow plain HTTP (`NSAllowsArbitraryLoads`, Android `usesCleartextTraffic`), and the
  server address can be edited on the welcome screen (default `EXPO_PUBLIC_API_URL`: the GitHub secret
  `QPID_API_URL` in CI, the gitignored `app/.env.local` here). Store builds have neither.
- iPhone: `.github/workflows/ios.yml` → `qpid-ipa` artifact (unsigned, push entitlement stripped) → AltStore.
  A free Apple ID has no push, so home refreshes when the app returns to the foreground.
  AltStore's 3-app limit is already full with Hisaab + Ancient: remove one to install qpid.
- Android: `.github/workflows/android.yml` → `qpid-apk` (signed with the debug key).

## Deployment
- The lab backend runs on the Ancient app's Google Cloud VM, behind its Caddy, under a secret URL path. See `deploy/README.md`.
- Production gets its own server, database and pepper: `deploy/production/`. Not deployed yet.
- CI artifacts are encrypted, because they contain the address. `bash scripts/get-builds.sh` downloads the newest
  builds and opens them into `builds/`. It reads `QPID_BUILD_PASSWORD` from the gitignored `.env.local`.
- The GitHub repo is public: never commit the full server address while `QPID_AUTH=open`.

## Commands
- Backend: `docker compose up -d --build` → API on http://localhost:8787.
- Go has no local toolchain. Use Docker:
  `MSYS_NO_PATHCONV=1 docker run --rm --network qpid_default -v "E:/personal/qpid/server:/src" -v qpid-gomod:/go/pkg/mod -w /src -e QPID_TEST_DATABASE_URL=postgres://qpid:qpid@db:5432/qpid_test?sslmode=disable golang:1.25 go test -p 1 ./...` (`-p 1`: the packages share one test database)
- App: `cd app && npx tsc --noEmit && npx expo-doctor`. Install packages with `npx expo install` (use `npm i --legacy-peer-deps` for plain JS libs).
- Expo APIs change every SDK. Check https://docs.expo.dev/versions/v58.0.0/ before you write native-API code (see app/AGENTS.md).

## Not done yet
- Moderation for bottles: the server can't read pages, so a report has no content. Decide this before a public launch.
- A real OTP provider (the production server refuses to start without one), Apple and Google store accounts, and an EAS project id (`npx eas-cli init`, needed for push).
- Recycled numbers: whoever verifies a number gets that account. Plan: start a fresh account if the old one has been inactive for 6 months or more.
- Production pepper in a KMS, hosting, TLS, App Attest / Play Integrity.
- Encrypted backup (v1.1).
