# ALO CAMIO: operations

How to deploy, back up, restore and watch the production stack. The launch gate is in [PILOT_CHECKLIST.md](PILOT_CHECKLIST.md).

## 1. Stack

| Service | Image | Exposed | Notes |
|---|---|---|---|
| `postgres` | `postgis/postgis:17-3.5` | no | Volume `pgdata`. PostGIS goes in schema `gis` (created by the migrations). |
| `migrate` | `apps/api/Dockerfile`, target `migrate` | no | One-shot `prisma migrate deploy`. The API starts only after it succeeds. |
| `api` | `apps/api/Dockerfile`, target `runtime` | no | NestJS on :4000, non-root user. Volume `uploads` (local storage driver only). |
| `web` | `apps/web/Dockerfile` | `127.0.0.1:3000` | Next.js standalone. Proxies `/api/*` to `http://api:4000`, so cookies stay first-party. |

The file is `infra/docker-compose.prod.yml`. On Coolify, create a **Docker Compose** resource that points at this repository and this file. Put a domain on `web` only. Coolify's Traefik terminates TLS, so keep `TRUST_PROXY_HOPS=1`.

### Using a database managed by Coolify

Use `infra/docker-compose.coolify.yml` instead. It is the same stack without the `postgres` service.

1. Set `DATABASE_URL` in the resource's secrets to the database's **internal** URL (`postgres://…@<internal-host>:5432/…`). Never put it in Git.
2. Turn on **Connect to Predefined Network** on the compose resource, so the API can resolve the database's internal host.
3. **PostGIS is required.** The first migration runs `CREATE EXTENSION postgis`. Coolify's default `postgres` image does not include it. Before the first deployment, check in the database terminal:
   `SELECT name FROM pg_available_extensions WHERE name = 'postgis';`
   If that returns no row, change the database image to `postgis/postgis:17-3.5` in Coolify, then restart it.
4. Backups: turn on Coolify's scheduled database backups (to S3) instead of the `pg_dump` step of `backup.sh`. Keep backing up the `uploads` volume, or use `STORAGE_DRIVER=s3`.

### Using two Coolify Applications (build pack: Dockerfile)

| | API application | Web application |
|---|---|---|
| Base directory | `/` | `/` |
| Dockerfile location | `/apps/api/Dockerfile` | `/apps/web/Dockerfile` |
| Docker build stage target | `runtime` | (empty) |
| Ports exposes | `4000` | `3000` |
| Domain | none (internal only) | `https://<your domain>` |
| Persistent storage | volume mounted at `/data/uploads` | — |
| Network alias | `alocamio-api` (General → Internal access → Edit Networking) | — |
| Variables | `DATABASE_URL`, `JWT_ACCESS_SECRET`, `STORAGE_SIGNING_SECRET`, `MFA_ENCRYPTION_KEY`, `CORS_ORIGINS=https://<your domain>`, `TRUST_PROXY_HOPS=1` | `API_INTERNAL_URL=http://alocamio-api:4000`, marked as a **build** variable |

- The API container applies pending migrations when it starts (`docker-entrypoint.sh`), so leave the pre- and post-deployment commands empty.
- Put both applications in the same project and environment as the database. Coolify then lets the containers reach each other by name.
- Coolify names containers `<uuid>-<timestamp>`, so the bare UUID does not resolve. Give the API a network alias (`alocamio-api`) and use it in `API_INTERNAL_URL`. Both applications must be on the `coolify` network.
- First admin: open the API application's **Terminal** in Coolify and run
  `cd /app/apps/api && bash -c 'read -rsp "Password: " ADMIN_PASSWORD; export ADMIN_PASSWORD; node dist/cli/create-admin.js --name "Admin" --phone 06XXXXXXXX'`

## 2. Secrets

Set these as Coolify secrets, or in `infra/.env.production` on the host. That file is git-ignored: never commit it.

| Variable | How |
|---|---|
| `POSTGRES_PASSWORD` | random, 32+ characters |
| `JWT_ACCESS_SECRET`, `STORAGE_SIGNING_SECRET`, `MFA_ENCRYPTION_KEY` | three **different** values: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `PUBLIC_ORIGIN` | `https://<your domain>`: the CORS allow-list |
| `STORAGE_DRIVER` | `local` (volume) or `s3` (+ `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`) |
| `STT_PROVIDER` | `none` by default; `openai_compatible` needs `STT_URL`, `STT_API_KEY`, `STT_MODEL` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | optional, for phone notifications: `npx web-push generate-vapid-keys`. Keep the same pair: new keys disconnect every phone already registered. The API must be able to reach the browsers' push services over HTTPS |

The API refuses to start when a secret is missing, too short or reused, when MFA has no key in production, or when the S3 settings are incomplete.

- **`MFA_ENCRYPTION_KEY` cannot be rotated in place.** Every enrolled user would have to set up two-factor again. Keep it with the database backups, but store it separately from them.
- **S3 bucket:** keep it private, with no public ACL or policy. Files are served only through the API's signed links, which expire after 5 minutes. Turn on versioning at the provider: it is the backup for objects.

## 3. First deployment

1. Create the stack with the secrets above, then deploy. `migrate` runs and exits 0, then `api` turns healthy, then `web` starts.
2. Create the first admin. The public API cannot create admins, so run the script in the `migrate` image, which has the build tools. It reads the password from `ADMIN_PASSWORD`, so the password stays out of shell history:
   ```sh
   set -a; . infra/.env.production; set +a   # or export the same values from Coolify
   read -rs ADMIN_PASSWORD && export ADMIN_PASSWORD
   docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.production run --rm \
     -e ADMIN_PASSWORD -e JWT_ACCESS_SECRET -e STORAGE_SIGNING_SECRET \
     migrate npm run admin:create -- --name "Admin" --phone 06XXXXXXXX
   unset ADMIN_PASSWORD
   ```
3. Sign in as the admin. `/fr/account` → **Security** → set up two-factor. Admin and support screens refuse access until it is on (`ADMIN_MFA_REQUIRED=true`).
4. Under **Admin → Pricing**, create and activate the first pricing rule. Until you do, estimates say "needs a carrier's offer". That is intended: no invented market prices.

## 4. Releases

- Push to `main`, then redeploy in Coolify. Migrations are applied by `migrate` before the new API starts. They only move forward, so take a backup before any release that includes a migration.
- Check after each release: `GET /api/v1/health` returns 200, you can sign in, and the admin overview loads.

## 5. Backups

`infra/backup/backup.sh` writes three files to `BACKUP_DIR`:
- a `pg_dump -Fc` of the database;
- a tar of the uploads volume;
- a `SHA256SUMS` file.

It keeps `KEEP_DAYS` days of backups (14 by default).

```cron
# host crontab: every night at 02:30 UTC
30 2 * * * BACKUP_DIR=/srv/backups/alocamio /srv/alocamio/infra/backup/backup.sh >> /var/log/alocamio-backup.log 2>&1
```

- Copy `BACKUP_DIR` off the server every day, encrypted (restic, rclone crypt or similar). A backup kept on the same disk is not a backup.
- Backups contain personal data (phones, addresses, carrier documents). Store them encrypted, restrict who can access them, and delete them on schedule (law 09-08).
- With `STORAGE_DRIVER=s3`, the tar step archives an empty folder. Rely on bucket versioning and replication instead.

## 6. Restore drill (at least once before the pilot, then quarterly)

1. Start a **staging** copy of the stack, with different secrets except `MFA_ENCRYPTION_KEY`, which must match the backup.
2. `infra/backup/restore.sh /srv/backups/alocamio <STAMP>`: it checks the checksums, asks you to type `RESTORE`, stops `api` and `web`, restores the database and uploads, then restarts.
3. Check:
   - an admin can sign in with two-factor;
   - a known request shows its photos through signed links;
   - the bookings and the audit log match the backup time.
4. Record how long the restore took (RTO) and how old the backup was (RPO) in the pilot log.

## 7. Monitoring and logs

- **Health:** each container has a Docker `HEALTHCHECK`. Add an external uptime check on `https://<domain>/api/v1/health`.
- **Logs:** pino JSON on stdout. Cookies, `authorization` headers and credentials are redacted. Never raise `LOG_LEVEL` to `debug` in production for longer than an investigation.
- **Rate limits** (per client IP; 429 when exceeded):

  | Limit | Applies to | Setting |
  |---|---|---|
  | 120 per minute | all routes | — |
  | 10 per minute | sign-in, sign-up, refresh and two-factor changes | `AUTH_RATE_LIMIT_PER_MINUTE` |
  | 30 per minute | any upload (documents, photos, video, audio, evidence) | `UPLOAD_RATE_LIMIT_PER_MINUTE` |

- **Audit log:** Admin → Audit. Look over these events each week:
  - `auth.mfa.failure`
  - `auth.mfa.recovery_used`
  - `auth.login.failure` spikes
  - admin decisions

## 8. Dependency audit

`npm audit --omit=dev` reports four high findings:
- `mysql2` and `effect` are pulled in by the Prisma CLI, which `@prisma/client` declares as a peer.
- They are used only by `prisma migrate` and its config loader, on the database we control. The API process does not load them: it connects through `@prisma/adapter-pg`.
- Forcing patched versions with npm `overrides` removed them from the tree, which breaks the Prisma CLI.
- The only fix npm offers (`audit fix --force`) is a downgrade to Prisma 6.
- **Action:** upgrade Prisma once a release ships patched versions. Run `npm audit` again at every release.
- Moderate findings (`glob`, `minimatch`) are in dev tooling only (jest, the Nest CLI).

## 9. Data protection (Morocco)

- Law 09-08: before the pilot, file the processing declaration(s) with the **CNDP** and review them with a qualified adviser. The data involved:
  - accounts and phones;
  - addresses;
  - carrier and vehicle documents;
  - voice notes, which are kept only with consent and deleted after 24 h for audio and 30 days for unconfirmed notes;
  - messages between customer and carrier, with their recordings, deleted 180 days after the last one (`CHAT_RETENTION_DAYS`) once the transport is over, and read by staff only after a report;
  - one-time locations.
- The privacy notice must list:
  - each retention period;
  - that GPS is never collected in the background;
  - that the platform receives no money;
  - how to ask for access or deletion.
- Copy the voice retention values in `.env` into the notice. If you change either value, update the notice.
