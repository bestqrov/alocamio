# ALO CAMIO: pilot launch checklist

The spec's Phase 8 acceptance is passing this checklist. Tick each item and write down who checked it and when. Setup and procedures are in [OPERATIONS.md](OPERATIONS.md).

## A. Scope of the pilot (spec §20)

- [ ] **One** corridor or region is chosen, for example Casablanca ⇄ Rabat or Casablanca ⇄ Marrakech. There is no national launch.
- [ ] Enough supply is lined up before any customer marketing: at least 10–15 **verified** carriers or companies whose vehicles fit the corridor's typical loads.
- [ ] Demand is lined up with partners in the same corridor (shops, movers, small traders).
- [ ] At least one active pricing rule covers the corridor's vehicle categories. Without one, the app shows "needs a carrier's offer", which is acceptable but should be known in advance.
- [ ] Marketing does not grow until supply and demand are both enough in the **same** areas.

## B. Legal and trust

- [ ] **CNDP:** the law 09-08 declaration(s) are filed and reviewed by a qualified adviser.
- [ ] The terms of use and the privacy notice are published in Arabic and French. They state:
  - the platform does not carry goods;
  - the platform receives **no money**: payment is direct, and `CASH_REPORTED` is only what the carrier side says;
  - how disputes are handled;
  - each retention period (voice audio 24 h, unconfirmed voice notes 30 days, documents, backups);
  - that GPS is never collected in the background;
  - how to ask for access or deletion.
- [ ] The restricted and dangerous goods list has been reviewed. Such goods cannot be published.
- [ ] A support channel is staffed (phone or WhatsApp Business, run by **people**, with no automation), with hours that are announced.

## C. Security

- [ ] Every production secret is set, random and unique. None is in Git: run `git log -p | grep -i secret` and look over the matches.
- [ ] `NODE_ENV=production`, `COOKIE_SECURE` is on (the default), Swagger is off, HTTPS only, and `TRUST_PROXY_HOPS` matches the proxy.
- [ ] `ADMIN_MFA_REQUIRED=true`. Every admin and support account has two-factor on, and its recovery codes are stored offline.
- [ ] There are as few admin accounts as possible. Support staff have `SUPPORT`, not `ADMIN`.
- [ ] Storage is private: the volume is outside any public folder, or the S3 bucket has no public access. Opening an old signed link fails once it has expired.
- [ ] Check the rate limits from outside: the 11th sign-in attempt within a minute returns 429.
- [ ] Check CORS: an origin that is not allowed is refused.
- [ ] `npm audit` was run again. The only remaining findings are the documented, CLI-only ones (OPERATIONS §8).
- [ ] A manual IDOR pass on staging: with two customers and two carriers, try one another's request, offer, booking, document, voice-note and dispute ids. Every attempt returns 404. The integration tests cover this; check it once by hand too.

## D. Reliability

- [ ] The nightly backup runs, and copies leave the server encrypted.
- [ ] **Restore drill done** on staging (OPERATIONS §6). RTO: ___ RPO: ___
- [ ] An uptime check is set on `/api/v1/health`, with alerts to a person.
- [ ] Every container restarts after a host reboot (`restart: unless-stopped`).
- [ ] Load is checked on staging. Aim for p95 under 500 ms for list and detail pages at 20 users at once. Uploads on a 3G-like connection must finish or fail cleanly.
- [ ] The offline draft works: start a request, switch to airplane mode, close the app, reopen it. The draft is still there and is sent when the connection comes back.

## E. Product flows (spec §19 tests, done by hand on staging, on a real phone, in AR and FR)

The automated suites cover these. Do each one end to end once by hand.

- [ ] 1. Furniture request with weight and photos.
- [ ] 2. Voice request in Darija, then correct the city.
- [ ] 3. Add a vehicle with its capacity.
- [ ] 4. A load over the vehicle's capacity is refused.
- [ ] 5. A return trip is announced and matched with a suitable request.
- [ ] 6. Several offers, only one accepted.
- [ ] 7. Two people accepting at once: only one booking is made.
- [ ] 8. Opening someone else's request is refused.
- [ ] 9. A file of the wrong type, or over the size limit, is refused.
- [ ] 10. The draft is kept while offline.
- [ ] 11. A cancellation is recorded with its reason.
- [ ] 12. Delivery is confirmed and rated.
- [ ] 13. Carrier documents are hidden from anyone not allowed to see them.
- [ ] 14. Admin permissions are enforced and their actions are audited.
- [ ] RTL layout and Arabic text checked on a small Android phone. Readable in sunlight (contrast).

## F. Pilot metrics (spec §20): review every week

The admin overview already shows the first three.

| Metric | Source |
|---|---|
| Share of published requests with at least one offer | Admin → Overview |
| Median time to the first offer | Admin → Overview |
| Completions | Admin → Overview |
| Offer acceptance rate (accepted ÷ offers sent) | Admin → Bookings + SQL |
| Share of bookings completed / cancelled / disputed | Admin → Bookings, Disputes |
| Repeat use (customers and carriers with 2+ bookings) | SQL |
| Share of return trips that got a load | SQL on `trips` / `bookings.trip_id` |

Decide in advance what happens if a threshold is missed. Example: under 50 % of requests get an offer within 24 h means recruit more carriers before adding customers.

## Sign-off

| Area | Owner | Date |
|---|---|---|
| Legal (B) | | |
| Security (C) | | |
| Reliability (D) | | |
| Product (E) | | |
