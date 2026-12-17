# qpid 💌

*for the people you miss, but can't quite text first.*

Write a little letter to someone you've drifted from. They'll never see it. If
they ever write one to you too, qpid tells you both, and nothing else.

- `server/`: Go + Postgres matching service. It stores only keyed hashes of phone numbers.
- `app/`: Expo (iOS + Android). Letters are typed or doodled and stay encrypted on the phone.

## Run locally

```bash
docker compose up -d --build        # Postgres + API on http://localhost:8787
cd app && npm install
npx eas-cli build --profile development --platform android   # once, makes a dev build
npx expo start --dev-client
```

## The website

`docker compose up -d --build`, then open http://localhost:8090. Reports are at http://localhost:8090/admin
(any user name, password `qpid-local-admin`). To be two people, use a normal and a private window: one browser is one guest.

OTP codes are printed in the server log: `docker compose logs -f server`.

Two apps come from this code: **qpid lab** for testing and **qpid** for the Play Store. See `deploy/RELEASING.md`.

See `CLAUDE.md` for the design, the privacy model and the decisions made so far.
