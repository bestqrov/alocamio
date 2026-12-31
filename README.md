# ALO CAMIO

A marketplace that connects customers with carriers in Morocco. It is a mobile-first PWA in Arabic (RTL) and French (LTR).
The product specification is in [ALO_CAMIO_SPEC.md](ALO_CAMIO_SPEC.md).
Where the project stands, production setup and next steps: [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md).

## Status

- **Phase 1 (Foundation)** is done: sign-up, sign-in, sessions, RBAC, audit log, the admin user-management endpoints, and the web shell in Arabic and French.
- **Phase 2 (Profiles & Vehicles)** is done:
  - Profile editing, and a carrier profile with a verified badge that only an admin can grant.
  - Companies with OWNER, MANAGER and DRIVER members. Invited people must accept before they see anything.
  - Vehicles with their capacity, owned either by one carrier or by one company.
  - Private vehicle documents, opened only through signed links that expire.
  - Admin review of carriers, companies, vehicles and documents. Every decision is audited.
- **Phase 3 (Cargo & Requests)** is done:
  - Customers build a transport request step by step: route by city (with an optional one-time location), date and time window, cargo lines with weight and size marked as estimated or confirmed, refrigeration, fragility and handling needs.
  - Drafts are kept on the device first, so nothing is lost offline. They are sent to the server when the connection comes back.
  - The form first asks what is being moved, then shows only the fields that matter for it.
  - A house or office move states its kind, size (by number of rooms), floors and lifts, helpers, packing and dismantling. The volume suggested from the size, and the weight worked out from it (`MOVING_SIZE_M3`, `MOVING_KG_PER_M3`), are indicative values to review with real movers. Moves reach only vehicles whose owner turned on the moving service; it is off by default, also for vehicles that existed before.
  - Each place can be set on a map, opened only on request. The pin decides the city: outside the chosen city's zone, the nearest listed city replaces it. Carriers see the distance, never the pin, until there is a booking; then both sides can open it in their maps app.
  - Map images come from OpenStreetMap's own server by default: light use only, no guarantee. Set `MAP_TILES_URL` and `MAP_ATTRIBUTION` on the web server to change supplier, without a new build.
  - Up to 8 photos and one 30-second video per request. Photos are re-encoded to WebP, which removes EXIF and GPS. Videos have their metadata boxes erased.
  - Publishing needs an explicit confirmation and a complete request. Restricted or dangerous goods cannot be published.
  - Every status change goes through one state service and is recorded with its actor, its old and new status and its reason. The straight-line distance is computed with PostGIS.
  - Verified carriers, and managers of verified companies, see only the requests that one of their verified vehicles can carry, with the reasons it fits. They never see the customer, the street address or the coordinates, and phone numbers are hidden in the notes.
- **Phase 4 (Trips & Offers)** is done:
  - Carriers and company managers announce trips, including return trips, with spare capacity and the cargo types they accept.
  - Offers carry a price in integer centimes (MAD), what it includes (loading, unloading, tolls, extras) and how long it is valid. A vehicle that cannot carry the load cannot be offered.
  - The customer compares offers, proposes another price or rejects one. Every step is a new offer event, so the negotiation history is never rewritten.
  - Accepting needs an explicit confirmation and books exactly one offer, even under concurrent requests. Three things guarantee it: a row lock on the request, conditional updates, and unique constraints on the booking. The other offers are closed and any trip capacity is reserved without ever going over.
  - Only after booking do the two parties see each other's phone number and the exact addresses. Payment is direct between them, and the platform never claims to have received money.
- **Phase 5 (Pricing & Matching)** is done:
  - The reference price comes from a rules engine set by an admin. Rules are versioned, append-only, and only one is active at a time. The estimate shows a range, a suggested price and every factor that went into it.
  - No market prices are invented. Without active rules, or when data is missing, the answer is "needs a carrier's offer", with the reason.
  - The estimate shown at publish time is stored with its rules version and inputs.
  - Return and trip matching is deterministic and uses PostGIS. The pickup and drop-off must both be within the detour the carrier accepts (`MATCH_CORRIDOR_KM` by default) of the trip's route and in its direction of travel. The dates, the remaining capacity, the accepted cargo and the vehicle must also fit.
  - A trip stops being offered once it has left, is over, is cancelled, or its last departure day has passed. Capacity is counted per stretch of road: a load dropped in Marrakech leaves room from Marrakech on.
  - Carriers can also announce a vehicle as available now, with or without a destination (24 hours by default, one per vehicle). Its position is given once, rounded to about 1 km, never shown to customers, and erased when the announcement ends.
  - A vehicle is only proposed for cargo it suits: weight, size, body type (no furniture in a tipper or a tanker), cold, and loading hours. Customers give the size of a piece when the load needs more than a motorcycle or is typically large; never for bags, loose goods or a house move. New vehicles state their cargo space, and trucks their body. Older vehicles keep working, but miss measured loads until they are completed, which does not send them back to review.
  - Owners are reminded in the app (and by push, if enabled) 30 days before a vehicle, carrier or company document ends, then once when it has ended. Nothing is suspended: what the law requires is still to be confirmed by a lawyer.
  - When a request is published, carriers whose trip or free vehicle suits it are notified once: in the app, and on their phone if they turned that on (Web Push, needs `VAPID_*` keys).
  - Carriers who announce nothing (motorcycles, city vans) choose work areas: a city, a distance from a fixed list, and whether they also want intercity loads. New requests starting there that suit one of their verified vehicles are notified, at most `MAX_AREA_ALERTS_PER_DAY` a day per person. Alerts can be paused; the requests stay in the list.
  - Every match is shown with its reasons. Off-route distances are rounded to 5 km, so a match never pinpoints an address. Carriers see the matching requests per trip, and customers see the verified carriers passing by.
  - Phase 7 will add an admin screen for pricing rules. Until then, rules are managed through `/api/v1/admin/pricing-rules`.
- **Phase 6 (Voice & WhatsApp)** is done:
  - Customers can describe a request, and carriers a trip, by voice or by typing, in Darija, Arabic or French. Typing is always available.
  - Audio is stored only after the user ticks a consent box, in private storage. The accepted formats are WebM, Ogg and M4A, up to 2 minutes and 3 MB. M4A metadata, where phones can store a location, is erased.
  - Speech-to-text is pluggable and off by default (`STT_PROVIDER=none`). `openai_compatible` sends audio to a Whisper-style endpoint set in `.env`. If it fails, the user types the text instead.
  - Cities, dates, weights, vehicle and cargo are extracted by deterministic rules (`packages/shared/src/voice.ts`), not by AI. Unclear values are never guessed: they are left empty and listed (no city, no clear direction, several dates, an unknown amount, "frigo"…). Uncertain values are marked for checking.
  - The user corrects the text and the summary, then confirms. Only then is a **draft** request (or the trip they reviewed) created. Publishing a request is still a separate step that needs confirmation.
  - Retention: raw audio is deleted on confirm or discard, or after `VOICE_AUDIO_RETENTION_HOURS` (24 by default). Unconfirmed notes are deleted after `VOICE_NOTE_RETENTION_DAYS` (30 by default). A sweep runs every 15 minutes.
  - WhatsApp uses official `wa.me` links only, opened by the user: a request summary with its link (no phone number), and a chat link to the other party once a booking exists. There is no automation and no bulk messaging.
- **Phase 7 (Booking & Admin)** is done:
  - **The full transport lifecycle** is tracked: BOOKED → PICKUP_PENDING → IN_TRANSIT → DELIVERED_PENDING_CONFIRMATION → COMPLETED.
    - The carrier side (or the company driver assigned to the vehicle) moves it forward. Steps cannot be skipped.
    - Only the customer's explicit receipt confirmation completes it.
    - Each step goes through the central state service and is written to the status history and the audit log.
  - **Cancellation after booking** is possible only before pickup, needs a reason, and gives the reserved weight back to the trip.
  - **Disputes:**
    - Either side can open one, with a reason, a description and evidence photos (re-encoded, metadata stripped). This freezes the transport.
    - Only an admin can resolve it, as completed or as cancelled (capacity is released), with a reason both sides see.
    - There is at most one open dispute per booking (partial unique index).
  - **Ratings:** each side rates the other once (1–5) after completion. Customers see a carrier's or company's average on its offers. Drivers do not rate on the company's behalf.
  - **Payment:** the carrier side declares how it was paid (`CASH_REPORTED`, or `PAID` for transfers). The interface states that the platform received nothing and does not verify the payment.
  - **In-platform notifications** cover offers, every booking step, disputes and ratings. They are written in the same transaction as the event and carry no phone numbers.
  - **Admin console** (`/admin`):
    - Pilot indicators: share of requests with an offer, time to the first offer, completions.
    - Verification queues, disputes, bookings, versioned pricing rules, user suspension with a reason, and the audit log.
    - Support staff can read. Decisions are admin-only, enforced by the API.
- **Messages and password recovery** are done:
  - A customer and a carrier can write to each other as soon as that carrier has made an offer; the offer is the conversation. Company managers answer for the company, and the assigned driver joins once there is a booking.
  - Before the booking, phone numbers and e-mails are removed before the message is stored, including a number cut into several messages. Numbers written out in words are not detected: that is what reports are for. Voice messages are possible only after the booking, because a number said aloud cannot be hidden.
  - One side cannot send more than `MAX_UNANSWERED_MESSAGES` without an answer before the booking. People get one notification per conversation until they read it, without its content.
  - Writing stops when the offer is closed, or `CHAT_OPEN_DAYS_AFTER_END` days after the transport ends. A conversation is deleted `CHAT_RETENTION_DAYS` (180 by default) after its last message, unless its transport, a dispute or a report is still open.
  - Staff can read a conversation only after one side reports it. Each reading is in the audit log.
  - Forgotten password: the user asks on the login page, an administrator contacts the number or e-mail on the account and gives a one-time code (8 digits, 30 minutes, 5 tries, stored hashed). All sessions end, and two-factor sign-in still applies. Staff accounts cannot be reset this way. No SMS or e-mail provider is connected.
- **Phase 8 (Hardening & Pilot)** is done:
  - **Two-factor sign-in (TOTP)** works with any authenticator app.
    - Secrets are encrypted at rest with AES-256-GCM (`MFA_ENCRYPTION_KEY`). Each code is accepted only once, and 8 single-use recovery codes are stored as hashes.
    - Turning it off needs both the password and a code.
    - With `ADMIN_MFA_REQUIRED` (on by default in production), the API refuses admin and support routes to any session that did not pass two-factor.
  - **S3-compatible private storage** (`STORAGE_DRIVER=s3`): requests are signed with SigV4, and no new dependency was added. Files are still served only through short signed links.
  - **Upload rate limit** of 30 per minute: one limit covers every multipart upload. Empty environment values count as unset.
  - **Deployment:**
    - Dockerfiles for the API (non-root, health check, separate `migrate` job) and for the web app (Next standalone).
    - `infra/docker-compose.prod.yml` for Coolify.
    - Backup and restore scripts with checksums.
  - **Docs:** [docs/OPERATIONS.md](docs/OPERATIONS.md) covers deployment, secrets, backups, the restore drill, monitoring, the dependency audit and CNDP. [docs/PILOT_CHECKLIST.md](docs/PILOT_CHECKLIST.md) is the launch gate and lists the pilot metrics. Docker is not installed on the development machine, so the images and the restore drill still need a first run on the server.

## Layout

| Path | What it is |
|---|---|
| `apps/api` | NestJS 11 REST API, Prisma 7 with PostgreSQL. Swagger runs at `/api/docs` outside production. |
| `apps/web` | Next.js 16 PWA. It proxies `/api/*` to the API, so the browser only talks to one origin. |
| `packages/shared` | Zod schemas, roles, phone normalisation and business rules (publish checklist, cargo fit), shared by the API and the web app. The browser imports only the Zod-free `constants`, `roles`, `rules` and `voice` entry points. |
| `infra` | Docker Compose for local PostgreSQL with PostGIS. |

## Requirements

You need Node 20.19 or later and npm 10. You also need one of these:
- **Docker:** `docker compose -f infra/docker-compose.yml up -d` (PostGIS included; required from Phase 3).
- **No Docker (Windows):** run `npm run dev:postgis` once to add PostGIS to the embedded PostgreSQL (run it again after reinstalling `node_modules`). Then `npm run dev:db` runs a local PostgreSQL in `.data/` on port 5433.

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
npm test                  # unit tests: shared package, API and web draft store, no database
npm run test:integration  # full HTTP stack against a real, throw-away PostgreSQL
npm run typecheck
```

By default, the integration tests start their own temporary PostgreSQL. To use a disposable database of your own instead, set `TEST_DATABASE_URL`. Its contents will be overwritten.

## Production

See [docs/OPERATIONS.md](docs/OPERATIONS.md) and, before opening the pilot, [docs/PILOT_CHECKLIST.md](docs/PILOT_CHECKLIST.md).

## Security model

- Passwords are hashed with Argon2id (19 MiB, t=2).
- Sessions use httpOnly cookies: a JWT access token that lasts 15 minutes, and an opaque refresh token that lasts 30 days. Only the SHA-256 hash of the refresh token is stored.
- Refresh tokens rotate each time they are used. If an old refresh token is presented again, every session in its family is revoked.
- CSRF uses the double-submit method: the `ac_csrf` cookie must match the `x-csrf-token` header on every POST, PUT, PATCH and DELETE.
- Roles are loaded from the database on every request, so granting a role, revoking a role or suspending an account takes effect immediately.
- Uploaded files are checked by their real content and extension (documents: PDF, JPEG, PNG, WebP up to 10 MB; request media: JPEG, PNG, WebP up to 10 MB, MP4/MOV up to 30 MB and 30 s) and stored under random names outside any public folder (`STORAGE_DIR`). They can only be downloaded through a signed link that expires after 5 minutes, and every link issued is audited.
- Users only see their own vehicles, requests, offers, trips and bookings, or those of companies they manage. Other ids return 404.
- Admin and support accounts use two-factor sign-in (TOTP). In production, staff routes require it.
- Sign-in and sign-up are rate-limited. Uploads have their own limit. Logs hide cookies and credentials. Helmet sets the security headers, and CORS only accepts the origins on the allow-list.
