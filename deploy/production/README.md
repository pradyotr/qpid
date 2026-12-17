# The production server

One machine runs everything: the website and Caddy (HTTPS), the API, Postgres and daily backups.
You need Docker, Git Bash and an SSH key on your own computer. The server needs 4 GB of memory.

## First time

1. **Server:** Ubuntu 24.04. Then `ssh root@<server> 'bash -s' < deploy/production/setup-server.sh`
2. **DNS** (at your domain company): two `A` records, `@` and `www`, with the server's IP address.
3. **Secrets:** `bash deploy/production/make-env.sh <domain>`. Put `.env` and `backup-secret-key.txt` in a password manager.
4. **Accounts,** then fill in the empty lines of `.env`:
   - Cloudflare Turnstile: a "Managed" widget with your domain.
   - Resend: add the domain, copy its DNS records to your domain company, wait until it says "Verified".
   - Cloudflare R2: a bucket for backups, and an API token for it.
5. **Public details:** copy `website.env.example` to `website.env` and fill it in.
6. **Start it:** `bash deploy/production/deploy.sh root@<server>`
7. **Check:** make a profile, verify an email, throw a bottle from a second browser, open `/admin`, read `/terms` and `/privacy`
   (no "Draft" warning), and try the steps under "Backups" once.
8. **Watch it:** a free monitor, such as UptimeRobot, on `https://<domain>/healthz`.

## A new version

Merge to `main`, wait for `ci`, then run step 6 again. It makes a backup, switches over (a few seconds without service),
and goes back if the new version doesn't start. To go back later: change `QPID_VERSION` in `/opt/qpid/.env` on the server to an
older one (`docker images qpid-server`), then `docker compose up -d`. Database changes are not undone.

## Backups

A locked backup is made every day and before each new version. They stay for 14 days, as the privacy policy says.

- Look: `ssh root@<server> 'ls -lh /opt/qpid/backups; cd /opt/qpid && docker compose ps backup'` ("healthy" = made and copied to R2 within 26 hours)
- Restore, in `/opt/qpid` on the server (this replaces everything since that backup):
  ```bash
  docker compose stop server
  docker compose run --rm -T backup restore <file> < backup-secret-key.txt   # copy the key there for this, then delete it
  docker compose start server
  ```

## When something is wrong

In `/opt/qpid`: `docker compose ps`, `docker compose logs --tail 100 server`, `docker compose logs web`, `df -h`.
Change a setting: edit your local `.env`, then deploy again. **Never change `QPID_PEPPERS` or `DB_PASSWORD` by hand.**
