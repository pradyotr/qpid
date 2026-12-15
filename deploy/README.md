# qpid on Google Cloud

qpid shares the e2-micro VM `ancient-replay-viewer` (us-west1-b) with the Ancient backend.

- Files on the VM: `~/qpid/docker-compose.yml` (a copy of the one here) and `~/qpid/.env`.
- `.env` holds `DB_PASSWORD`, `QPID_PEPPERS` and `PATH_SECRET`. It exists only on the VM.
  **If the pepper is lost, no stored phone hash can be matched again.**
- TLS: the Caddy container in `~/ancient` serves `qpid.8-231-143-10.sslip.io` (site block at the end of
  `~/ancient/Caddyfile`). It forwards only `/<PATH_SECRET>/*` to qpid. Everything else gets a 404.
  If you replace that Caddyfile from the Ancient repo, add the qpid block again.
- Server address for the app: `https://qpid.8-231-143-10.sslip.io/<PATH_SECRET>`.
- The server runs with `QPID_AUTH=open`. Anyone who has the full address can sign in as any number.
  This repo is public, so never commit the address or build it into the public CI artifacts.

## Update the server

1. Build: `docker build --platform linux/amd64 -t qpid-server:latest server`
2. Copy: `docker save qpid-server:latest | gzip | <ssh to the VM> 'gunzip | sudo docker load'`
3. On the VM: `cd ~/qpid && sudo docker compose up -d`
