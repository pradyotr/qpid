# Two apps, and how to release

| | qpid lab | qpid |
|---|---|---|
| Package | `com.pradyotr.qpid.lab` | `com.pradyotr.qpid` |
| Built by | `android.yml`, `ios.yml` on each app change on `main` | `release.yml` on a `v*` tag |
| Build setting | `EXPO_PUBLIC_VARIANT=lab` (default) | `EXPO_PUBLIC_VARIANT=store` |
| Features | all | approved only: `app/src/lib/variant.ts` |
| Server | `deploy/docker-compose.yml`, `QPID_ENV=lab` | `deploy/production/`, `QPID_ENV=production` |

To approve a feature for the published app, change it in three places: `app/src/lib/variant.ts`,
the `blockList` in `app/metro.config.js`, and the server (`NoBottles` in `server/cmd/qpid/main.go`).
Also update `app/scripts/check-store-bundle.sh`.

## Release

1. Merge the feature branch into `main` after `ci` passes. Test the lab build on a phone.
2. Deploy the server first. People update slowly, so it must keep working with older app versions:
   add fields and routes, don't rename or remove them. The server refuses JSON fields that it doesn't know,
   so it must know a new field before an app sends it.
3. Tag the tested commit and push the tag: `git tag v1.0.0 && git push origin v1.0.0`.
   The tag sets the version and the Play version code (`v1.2.3` → `10203`), so never reuse one.
4. `release.yml` runs the tests again, builds the signed `.aab`, and waits. Approve the `play-store` step in GitHub Actions.
5. The build arrives in Play Console as a draft on the internal testing track. Roll it out there.

**Urgent fix:** `git switch -c fix/1.0.1 v1.0.0`, fix it, push the branch so that `ci` runs, tag `v1.0.1`,
then merge the branch back into `main`.

## Deploy the production server

On the server, in `~/qpid`: `docker-compose.yml` from `deploy/production/`, and `.env` made from `.env.example`.

1. Build from the tag: `docker build --platform linux/amd64 -t qpid-server:v1.0.0 server`
2. Copy: `docker save qpid-server:v1.0.0 | gzip | <ssh to the server> 'gunzip | sudo docker load'`
3. Back up: `sudo docker compose exec -T db pg_dump -U qpid qpid </dev/null | gzip > backup-$(date +%F).sql.gz`
4. Set `QPID_VERSION` in `.env`, then `sudo docker compose up -d`.

## One-time setup

- [ ] **OTP provider**, added to `server/cmd/qpid/main.go`. Until then the production server refuses to start.
- [ ] **Production server** with a domain that points to it, and ports 80 and 443 open.
- [ ] **Server address:** `gh variable set STORE_API_URL --env store-build --body https://<domain>`
- [ ] **Upload key.** Keep `upload.p12` and its password in a password manager, not in the repo (`*.p12` is ignored).
  ```bash
  keytool -genkeypair -storetype PKCS12 -keystore upload.p12 -alias upload -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=qpid"
  base64 -w0 upload.p12 | gh secret set UPLOAD_KEYSTORE_BASE64 --env store-build
  gh secret set UPLOAD_KEYSTORE_PASSWORD --env store-build
  ```
- [ ] **Play Console:** create the app and upload the first `.aab` by hand (the `qpid-aab` artifact of the release run).
  The API can't add the first build of a new app.
- [ ] **Play API access:** a Google Cloud service account, invited in Play Console with permission to release to testing tracks.
  `gh secret set PLAY_SERVICE_ACCOUNT_JSON --env play-store < key.json`
- [ ] **Push:** an EAS project id (`npx eas-cli init`) and Firebase apps for both package names.
- [ ] **Play listing:** privacy policy, data safety form, and a web page where people can ask to delete their account.
