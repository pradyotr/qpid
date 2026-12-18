# The test server on Google Cloud

It serves two things: the **website** at https://myqpid.com (and https://qpid.8-231-143-10.sslip.io), and the API of the **qpid lab** phone app under a secret
path. They share one database. For the real thing see `production/README.md`.

qpid shares the e2-micro VM `ancient-replay-viewer` (us-west1-b, 1 GB of memory) with the Ancient backend.

- Files on the VM: `~/qpid/docker-compose.yml` (a copy of the one here) and `~/qpid/.env`.
- `.env` holds `DB_PASSWORD`, `QPID_PEPPERS`, `PATH_SECRET`, `QPID_ADMIN_PASSWORD` and `QPID_RESEND_KEY`. It exists only on the VM.
  **If the pepper is lost, no account can be found again.**
- The Caddy container in `~/ancient` does HTTPS. The qpid block at the end of `~/ancient/Caddyfile` is `qpid.caddy` from here, with the
  real secret. If you replace that Caddyfile from the Ancient repo, add the block again.
- Address for the phone app: `https://qpid.8-231-143-10.sslip.io/<PATH_SECRET>` (never on myqpid.com). Anyone who has it can sign in as any number
  (`QPID_AUTH=open`). This repo is public, so never commit it or build it into the public CI artifacts.
- It is for testing: the bot check lets everyone in, and backups are not copied anywhere. Email codes go out through Resend
  from `hello@myqpid.com`. The legal pages name the operator and hosting (`OPERATOR`, `CONTACT_EMAIL`, `HOSTING` in the ignored
  `.env`, passed as build args), so they must stay true for this server: backups older than 14 days are deleted.

## Update it

1. Build: `docker build --platform linux/amd64 -t qpid-server:latest server` and
   `docker build --platform linux/amd64 -t qpid-web:latest -f app/web/Dockerfile --build-arg UPI_ID=... --build-arg UPI_NAME=... --build-arg OPERATOR=... --build-arg CONTACT_EMAIL=... --build-arg HOSTING=... app`
   (the values are in the ignored `.env`. Without them the tip card is hidden and the legal pages say "Draft")
2. Copy: `docker save qpid-server:latest qpid-web:latest | gzip | <ssh to the VM> 'gunzip | sudo docker load'`
3. If `docker-compose.yml` changed, copy it to `~/qpid/` too. It must contain `QPID_ENV: lab`.
4. On the VM, in `~/qpid`: back up with `sudo docker compose exec -T db pg_dump -U qpid qpid </dev/null | gzip > backup-$(date +%F-%H%M).sql.gz`,
   then `sudo docker compose up -d`
