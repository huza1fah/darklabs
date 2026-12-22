# eBay connector

## Configure a sandbox pilot

1. Plan separate web and worker processes against one dedicated PostgreSQL database. Set `DARKLABS_STAGE=staging` with `EBAY_ENV=sandbox` for this pilot. Complete configuration before launching. See [deployment instructions](../../OPERATIONS.md). Set `DATABASE_URL`, `BETTER_AUTH_URL` and the authentication secret as described in the project README. Use a stable HTTPS origin for the portal. The embedded demo never opens live consent. It imports sample orders instead, using `src/ebay/demo.ts`, which refuses to run anywhere else.
2. In [eBay application keys](https://developer.ebay.com/my/keys), choose one environment and create an OAuth redirect URL name (RuName). Configure the accepted and declined URLs as `https://YOUR-PORTAL/api/ebay/callback`. Put the generated RuName in `EBAY_RUNAME`. Keep session cookies on the registered portal host. Strip callback query strings from web server and analytics logs.
3. Enable the following [OAuth scopes](https://developer.ebay.com/develop/guides/sell/authorization) on that keyset. Use the corresponding sandbox credentials for the sandbox. The scopes have the same prefix in both environments.

| Scope suffix after `https://api.ebay.com/oauth/api_scope/` | Purpose |
| --- | --- |
| `commerce.identity.readonly` | Verify the immutable owner ID |
| `sell.fulfillment.readonly` | Read orders, order changes and refunds |
| `sell.inventory.readonly` | Read seller Inventory API stock |
| `sell.finances` | Signed ledger reads for reconciliation, optional in staging |
| `sell.analytics.readonly` | Optional owner consent for current and projected UK seller standards |
| `sell.inventory` | Optional owner consent for approved edits, replacing read-only inventory access |
| `commerce.feedback.readonly` | Application grant for a rolling 30 days of negative feedback |

4. Add the configuration below to the server and worker environment. Never expose any of these values through public Next.js variables. Generate the local token protection key once using `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Store it in a secret manager with a recovery copy. A lost key requires every affected owner to reconnect.

```dotenv
EBAY_ENV=sandbox
EBAY_CLIENT_ID=
EBAY_CLIENT_SECRET=
EBAY_RUNAME=
EBAY_TOKEN_KEY=
EBAY_DELETION_URL=https://YOUR-PORTAL/api/ebay/deletion
EBAY_DELETION_TOKEN=
EBAY_SIGNING_PRIVATE_KEY=
EBAY_SIGNING_KEY_JWE=
```

5. Set a random 32–80 character deletion token containing only letters, digits, underscores and hyphens. Register the exact same token and HTTPS URL in the eBay developer portal. Run its challenge and test notification. The [deletion endpoint](https://developer.ebay.com/develop/guides/sell/marketplace-user-account-deletion) verifies the signed request and removes the matching environment and seller's store via cascading foreign keys. It never stores buyer contact details. Keep a separate removal policy for backups, human-authored notes, report text, emails and files held outside these linked tables. An existing deletion service should stay in place until both paths have been verified.
6. For finance, obtain a keypair from eBay Key Management. Set the JWE and the base64 DER PKCS#8 private key, using Ed25519 or RSA. See [eBay digital signatures](https://developer.ebay.com/develop/guides/sell/digital-signatures-for-apis). The connector requests finance consent only if both keys are set. Reconnect after adding finance access. In staging you can omit both signing credentials. Orders and inventory will sync with incomplete finance coverage. The production launch check requires the signing pair.
7. Run `npm run worker` as a separate supervised process. Allow the database user to create and maintain the pg-boss schema. A poll every minute dispatches one exclusive job per store and feed. Confirm business details as a client owner and connect one test seller. Verify orders and refunds against Seller Hub before inviting more clients. Use a separate database, credential set and signing keys for production.

## Deployment and recovery

Apply the application migrations through `npm run db:setup -- --migrate-only` before upgrading the worker. Migration 003 adds private heartbeat and deletion receipt tables. Each worker uses two connection pools, each capped at `DB_POOL_MAX`. Budget for both alongside web replicas, cron jobs and deployment commands. The worker runs four seller jobs concurrently.

Each successful initial and scheduled dispatch updates `worker_heartbeat.last_seen` for the configured eBay environment. Alert when the row is missing or older than three minutes. The heartbeat only indicates the queue scan is working. Monitor per-store imports separately, including the oldest successful finance and order timestamps.

```sql
select environment, last_seen, now() - last_seen as dispatch_age
from worker_heartbeat;
```

Give the worker at least 30 seconds to shut down. A termination signal stops new work, interrupts outstanding eBay requests after ten seconds and gives pg-boss up to 20 seconds to drain. A 25-second watchdog bounds shutdown. An interrupted run records a retry when possible. After a crash the next sweep can replace an abandoned 30-minute lease. Each import checks the active lease and consent revision before writing, so old jobs cannot overwrite a new grant. Inventory replacement and completion commit together only after a consistent set of pages arrives.

The application uses one outstanding consent attempt per owner and target. Opening a second consent link for that target invalidates the first. Each callback checks the owner again. A refused refresh grant requests reconnection only if its credentials are still current. If a read still fails after token refresh, check scope access and signing keys in the affected environment.

The deletion endpoint checks the signature against the original request bytes. Keep the reverse proxy from transforming the body. Limit requests at ingress and allow test notifications through. Each process accepts bodies up to 64 KiB, caches eBay public keys for one hour, and caps uncached key lookups at four concurrent and 20 per minute. Lookup or database failures return 503 so eBay can retry. A successful event commits its receipt and cascading removal atomically. The receipt retains only a digest of the environment and notification ID plus the processing timestamp. Keep receipts for the deployment lifetime to prevent replays against later connections.

When restoring an old backup, stop imports and keep the portal offline until subsequent deletion requests have been reapplied through your verified removal process. The receipts intentionally contain no seller identity and cannot recover deletion targets. Restore receipt history consistently with seller data. Reconcile outstanding deletion requests, imports and published reports before serving restored data.

## Operational checks

- Initial order and finance history covers 89 days. The dashboard progress percentage tracks imported order pages. Connected means the order import completed. Inventory and finance have separate sync records. Date ranges before the initial import can have insufficient history.
- Target intervals are five minutes for changes to orders, 45 minutes for inventory, and one hour for finance. The exact time depends on worker load and the minute sweep. Nightly reconciliation runs on the first sweep after 02:00 UTC. Finance also runs reconciliation when its pages finish. The worker overlaps successful cursors, honours Retry-After, and replays pages safely using store-scoped keys.
- Inventory requests use the British English locale and advance the offset by the number of records returned. A complete snapshot is required before replacing stock.
- Finance is optional in managed setup. The scheduler skips finance while keys are absent. After keys are added, existing owners grant the additional scope by reconnecting. A `consent_required` record pauses finance for that grant without retrying or advancing the cursor. The other feeds continue normally.
- Monitor the most recent row for each store and feed. An interrupted job can resume after its 30-minute lease. Expired grants move the store to Reconnect. Never log encrypted connection values, callback query strings, authorisation headers, or raw eBay payloads.

```sql
select distinct on (store_id, kind)
  store_id, kind, status, started_at, finished_at, retry_at, error
from sync_history
order by store_id, kind, started_at desc;
```

- Imports accept GBP only. Unsupported currency, malformed amounts or a page limit above 100,000 records in a single window fail the affected feed. The cursor stays at the last successful import. Previously committed pages remain visible while waiting for retry.
- Stock uses the [Inventory API](https://developer.ebay.com/develop/api/sell/inventory_api/inventory_item/getInventoryItems). Listings created through other channels may be absent. The feed also imports titles, descriptions, condition and item specifics when supplied. Offer prices stay unavailable unless supplied separately. Ordered products still come from the Fulfillment API.
- Migrations 008–011 trigger one refresh of orders and fees within the existing 89-day import window and refresh the inventory projection. Older order lines may lack attribution. eBay campaign names are supplied separately through the Advertising form or CSV.
- The worker checks account health every three hours. A completed health job may contain a source that requires consent or is unavailable. Check Account health for each feed's last successful result. Only negative feedback references and dates are stored. Staff record return and dispute cases by reference.
- Existing connections keep their original access. Owners can select seller standards and publishing independently in **Stores → Reconnect eBay**. Verify the requested options each time. Staff publication requires an approved revision and confirmation. DarkLabs fetches the current item before replacement, preserves supported fields and blocks grouped products and changes to reviewed details. Review the result in eBay before retrying an interrupted publish.
- Profit is an order contribution measure. Matching gross sales, refunds and explicit transaction fees are checked against each order. Missing product costs or fees, unmatched totals, disputed orders and unclassified order postings keep profit incomplete. Reconciliation uses the latest cost for each SKU. Lines lacking a SKU can use a separately entered exact-title cost for that store. Recorded shipping, packaging and advertising are deducted at report time. Unattributed business overhead, VAT returns and historical cost lots are outside this calculation.
- Run `npx tsx --test src/ebay/ebay.test.ts` for local mocked-network tests using an in-memory PostgreSQL engine and the pg-boss adapter. Use real sandbox approval, refresh, revocation and deletion checks before enabling production. The tests never sign in to eBay.
- On a migrated disposable local PostgreSQL instance without seller connections, `node --import tsx --env-file=.env src/ebay/worker-smoke.ts` tests schedule registration, exclusive queue policy and the initial worker poll. It installs pg-boss, disables HTTP, removes its temporary queues, and stops. The test skips live environment heartbeats and has a 45-second timeout.
