# ALO CAMIO

A marketplace that connects customers with carriers in Morocco. It is a mobile-first PWA in Arabic (RTL) and French (LTR).
The product specification is in [ALO_CAMIO_SPEC.md](ALO_CAMIO_SPEC.md).

## Status

- **Phase 1 (Foundation)** is done: sign-up, sign-in, sessions, RBAC, audit log, the admin user-management endpoints, and the web shell in Arabic and French.
- **Phase 2 (Profiles & Vehicles)** is done:
  - Profile editing, and a carrier profile with a verified badge that only an admin can grant.
  - Companies with OWNER, MANAGER and DRIVER members. Invited people must accept before they see anything.
  - Vehicles with their capacity, owned either by one carrier or by one company.
  - Private vehicle documents, opened only through signed links that expire.
  - Admin review of carriers, companies, vehicles and documents. Every decision is audited.

## Layout

| Path | What it is |
|---|---|
| `apps/api` | NestJS 11 REST API, Prisma 7 with PostgreSQL. Swagger runs at `/api/docs` outside production. |
| `apps/web` | Next.js 16 PWA. It proxies `/api/*` to the API, so the browser only talks to one origin. |
| `packages/shared` | Zod schemas, roles and phone normalisation, shared by the API and the web app. |
| `infra` | Docker Compose for local PostgreSQL with PostGIS. |

## Requirements

You need Node 20.19 or later and npm 10. You also need one of these:
- **Docker:** `docker compose -f infra/docker-compose.yml up -d` (PostGIS included; required from Phase 3).
- **No Docker:** `npm run dev:db` runs a local PostgreSQL in `.data/` on port 5433, without PostGIS.

## First run

```bash
npm install
cp .env.example apps/api/.env        # then set DATABASE_URL and JWT_ACCESS_SECRET
npm run dev:db                        # or Docker, in another terminal
npm run db:migrate -w @alocamio/api   # applies the versioned migrations
ADMIN_PASSWORD='a-strong-password-here' npm run admin:create -w @alocamio/api -- --name "Admin" --email you@example.ma
npm run dev:api                       # http://localhost:4000/api/v1
npm run dev:web                       # http://localhost:3000
```

The public API cannot create admins. Use `admin:create` instead. It reads the password from `ADMIN_PASSWORD` so the password does not end up in your shell history.

## Tests

```bash
npm test                  # unit tests: shared package and API, no database
npm run test:integration  # full HTTP stack against a real, throw-away PostgreSQL
npm run typecheck
```

By default, the integration tests start their own temporary PostgreSQL. To use a disposable database of your own instead, set `TEST_DATABASE_URL`. Its contents will be overwritten.

## Security model

- Passwords are hashed with Argon2id (19 MiB, t=2).
- Sessions use httpOnly cookies: a JWT access token that lasts 15 minutes, and an opaque refresh token that lasts 30 days. Only the SHA-256 hash of the refresh token is stored.
- Refresh tokens rotate each time they are used. If an old refresh token is presented again, every session in its family is revoked.
- CSRF uses the double-submit method: the `ac_csrf` cookie must match the `x-csrf-token` header on every POST, PUT, PATCH and DELETE.
- Roles are loaded from the database on every request, so granting a role, revoking a role or suspending an account takes effect immediately.
- Uploaded files are checked by their real content and extension (PDF, JPEG, PNG, WebP; 10 MB max) and stored under random names outside any public folder (`STORAGE_DIR`). They can only be downloaded through a signed link that expires after 5 minutes, and every link issued is audited.
- Users only see their own vehicles, or those of companies they are an active member of. Other ids return 404.
- Sign-in and sign-up are rate-limited. Logs hide cookies and credentials. Helmet sets the security headers, and CORS only accepts the origins on the allow-list.
