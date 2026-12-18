# qpid

You write a private letter (typed or doodled) to someone you know but have
drifted from. If they ever write one to you too, while both wishes are active,
qpid tells you both: "you're thinking of each other". Letters stay private unless
their writer shares them. Matched people get a shared notebook. Anyone can also
throw a "message in a bottle" to a random user. There is no live chat.

## Product decisions (made 2026-12-14)
- **Phone numbers are the only identifier in the app.** The website has its own accounts, see "Website first".
- **Name-only people:** you can write to just a name (`phones: []`). Everything works except wishes and blocks, until
  you add a number (from contacts or typed). If that number already belongs to someone saved, the letters move to them.
- **Wish cap:** set by the account level, see "Website first". A wish = an intent on the server. Refreshing an
  active wish doesn't count against the cap.
- **Wishes stay** until their writer takes them back (decided 2026-12-18), for every level. `expires_at` is still set,
  to `account.Forever` days, so older apps and the lazy expiry keep working. A match needs both wishes active at the same time.
- **Diary-only mode:** a note can be saved without sending a wish.
- **Diary letters live on the device only**, in encrypted SQLCipher, until their writer shares one. **v1.1:** optional
  end-to-end encrypted backup (passphrase → Argon2 key). The server stores only ciphertext.
- Expired and withdrawn wishes are **kept** (for later features). Expiry is lazy, with no cron.
- Withdrawing a wish starts a 7-day cooldown before you can wish for that number again.
- **Block** (by phone hash or account hash): no match, no bottle, not in each other's search. A matched pair's notebook shows as
  ended for both until the block is removed. The other person never learns why.
- **Unmatch** deletes the match and its notebook for both. Two new wishes can match them again.
- Once a pair has matched, further wishes between them are refused (`already_matched`).
- Pushes never contain names or text. The app maps the match back to a name on the device.

## Website first (decided 2026-12-17, being built)
The website ships before the store app. It uses the same Expo code (react-native-web) and the same server.
- **Levels** (`server/internal/account`): guest = bottles only. Profile (username + password) = 1 wish.
  Verified (email on the website, phone in the app) = 3 wishes. Email is never required.
- A guest is an anonymous account. Making a profile upgrades the same account, so its bottles stay.
- **One account per browser:** all tabs (and all incognito windows together) share one cookie and storage. `POST /v1/auth/guest` returns the
  account that is already there, and `session.web.tsx` restarts the other tabs when the account changes. Never leave an account online that no tab can open.
- **One password** signs in and opens the letters. It never reaches the server: the browser makes a sign-in key and a
  vault key box from it (`0004_accounts.sql`). Losing both the password and the recovery code loses the letters for good.
- A browser gets its session as an HttpOnly cookie (`platform: "web"`). The apps use a bearer token.
- **Letters sync** (`server/internal/vault`, `app/src/lib/vault.web.ts`, `db.web.ts`): each person, letter and the notebook keys is one
  item, locked with the vault key. The last write wins. `db.web.ts` saves a change and its `pending` reminder in one transaction,
  so a letter written offline is sent later. Drafts stay in their browser. 100 MB per person.
- `secrets.web.ts` derives the keys: Argon2id (3 passes, 64 MB). **Changing any number there locks everyone out.**
- Pictures are in Postgres (`pictures`), encoded again by the server. Move them to R2 when they get big.
- Apps save a profile's `id`, not its username. A wish or block for a profile targets `Keys.User(account id)`; `account.Hashes`
  and `account.Blocked` compute it. Hiding a profile never changes what people who saved it see.
- Profiles are public by choice: everyone, exact username only, or hidden. Never store the link between a profile and
  its wish hash: with names in the database, a leak would show who wished for whom.
- **Profile links:** `/@username` (`app/src/app/[handle].tsx`, `lib/invite.ts`). Signed out, the page shows only what the address says and never
  asks the server: otherwise a blocked person could see that they are blocked, and anyone could collect profiles. Never show visits or counts.
  Sharing (`components/ShareLink.tsx`, `ShareNudge.web.tsx`): copy, and the share sheet with a message, and a nudge after a wish and on the desk. Its words
  ask for a bio or story, never a message to the person wished for. `app/src/app/how.tsx` explains qpid: keep it true like the legal pages.
- **Link previews:** the tags are in `app/public/index.html`, and Caddy's `templates` fills them in. `/@...` gets its own words, the same for every name.
- **Live** (`server/internal/live`, `app/src/lib/live.web.ts`): one SSE connection per tab and an in-memory hub. An event says
  only "look again", then the tab fetches. Bottles go first to people who are here, then to those seen in the last day, then to
  everyone else except guests (they rarely can come back). `peer_here` exists only for open bottles.
- The outbox is also the notification list (`read_at`). A bottle that its reader never opened disappears when its writer lets it go.
- `ref` of a match notification is the match id. Opening a match or a notebook reads its notification (`read` event).
- `/admin` shows reports, accounts and numbers. Never show wishes, matches or letters there.
- Notifications are only inside the site for now. Never hint at a wish that is not mutual.
- **Reports:** the reporter's browser sends the NaCl shared key for that pair, and `/admin` (`QPID_ADMIN_PASSWORD`) opens the stored
  boxes with it. Closing a report deletes the key. Bottles have no photos, except from a crown: `assemble` drops the others.
- **Bot check** (`server/internal/botcheck`, `app/src/components/BotCheck.tsx`): Cloudflare Turnstile for a new guest or profile, and at
  sign-in after 3 wrong passwords for a username or 10 from an address. Production needs real keys. If Cloudflare is down, people get in.
- **Bans:** `/admin` bans an account, and for a day no new guest can come from the networks it used (`banned_nets`). Profiles still can.
  Addresses are kept only as keyed hashes, for 30 days.
- **Email** (`auth/email.go`, `mailer`): a 6-digit code raises a profile to 3 wishes. Only a keyed hash of the address is
  stored, so qpid can't write to people later. In the lab the code is in the server log (`DEV EMAIL`). It can't reset a password.
- **Pictures from Safari:** it can't make WebP, so `webp.web.ts` does it. Always use `canvasToWebp`, never `toDataURL`, for stickers.
- **Badges** (`badges` table, `components/Badge.tsx` / `Badge.web.tsx`): only `/admin` gives them, and only to profiles.
  **Crown** (given by hand): any number of open bottles (busy crowns come after free readers), no daily throw cap, photos
  in bottles. The server marks each entry `photos` when its
  writer wears the crown, and `notebooks.ts` keeps photos only then. **Captain's hat**: thanks for a tip, no perks.
  Giving it adds a `captain` notification, and `CaptainThanks` says thank you once. The UPI note carries the username.
  Badges never appear in bottles.
- **Legal pages:** `app/src/app/terms.tsx` and `privacy.tsx`. They must stay true: change them when the server stores, logs or sends
  something new. No network address is stored, only `auth.NetKey`. They promise: an answer in 24 hours and a solution in 7 days,
  backups gone after 14 days, 30 days' notice before closing.
- **Money:** free, no ads. Tips: `components/Tips.tsx`, with the build args `UPI_ID`, `UPI_NAME` and `TIP_URL_WORLD`
  (Razorpay refuses social sites). Keep the UPI ID out of git. Planned: style packs, later a subscription. Never sell
  wishes or "who wrote to you".
- **Web code:** `*.web.ts(x)` files replace their neighbours. Both must have the same ending, or Metro picks the wrong one.
  Screens in `src/app/*.web.tsx`, `join.tsx`, `login.tsx` and `[handle].tsx` are only in builds with `QPID_WEB=1`. Screens take their width from `usePane`. In screens that the website uses, `Alert` comes from `lib/alert`.
- Order: accounts, live bottles, moderation, guest web UI, profiles, letters, search, sync, bot check, bans, email, terms and privacy policy, production setup (all done) → buy the domain and the server → launch. Instagram later, by a code in a DM.

## Notebooks (decided 2026-12-15)
- A letter is a list of pages (`Page`: body, strokes, stickers). Positions are divided by the page width.
- **Bottles:** the server picks a random reader who is free. Everyone has **one open bottle at a time**, thrown or
  found, and must let it drift away before the next one. The two take turns in one notebook. Neither ever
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
- The server never stores a raw phone number, a name you saved or a readable letter. The only names it has are the
  profiles that people publish themselves. Identifiers are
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
- Server: `QPID_ENV` = `production` (default) or `lab`. Production refuses open sign-in, codes in the log and test keys. Bottles need `QPID_BOTTLES=on`.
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
- The test server runs on the Ancient app's Google Cloud VM, behind its Caddy: the website at https://myqpid.com (also on qpid.8-231-143-10.sslip.io) and the
  lab app's API under a secret path. Phone sign-in must never be open on the public address. See `deploy/README.md`.
- Production gets its own server, database and pepper: `deploy/production/README.md`. One command deploys, and backs up first. Not deployed yet.
  `QPID_SMS=off` (no phone sign-in) and `QPID_BOTTLES=on` there.
- CI artifacts are encrypted, because they contain the address. `bash scripts/get-builds.sh` downloads the newest
  builds and opens them into `builds/`. It reads `QPID_BUILD_PASSWORD` from the gitignored `.env.local`.
- The GitHub repo is public: never commit the full server address while `QPID_AUTH=open`.

## Commands
- Everything: `docker compose up -d --build` → website on http://localhost:8090, API on http://localhost:8787.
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
