# DarkLabs deployment and recovery

This release runs on one Linux Docker host. Caddy handles TLS, Next.js serves the portal, PostgreSQL 17 stores business records and jobs, and a separate pg-boss process imports seller data. Only the proxy publishes ports. The host and its database volume are single points of failure. For higher availability use the managed PostgreSQL path below and independent web and worker supervisors.

## Before launch

Use separate hosts, databases, mail settings and eBay keysets for staging and production. Test with a sandbox seller first. Leave any existing reports, import jobs and deletion processing in place until the corresponding production checks pass.

- Install Node.js 24, Docker Engine and Docker Compose with `--wait` and `run --env-from-file` support. Use a supported Linux host with room for the build, PostgreSQL growth and at least one complete restore. Choose a maintenance window for upgrades.
- Point a dedicated portal hostname at the host. Allow public HTTP and HTTPS on ports 80 and 443 for Caddy. Keep PostgreSQL, Node and the worker off the public network. This configuration assumes Caddy receives the client connection directly. If adding an upstream load balancer, configure its trusted IP ranges and forwarded headers first. Check rate limits from two independent addresses.
- Register the [eBay callbacks and deletion endpoint](src/ebay/README.md) on that same origin. Obtain seller consent, finance signing credentials and a real sender account. Check domain verification, SPF, DKIM and DMARC with the mail provider.
- Protect host access, container inspection, backups and secret files. Compose injects secrets at runtime. A host administrator can read them. Keep a separate encrypted recovery copy of the eBay token key, auth secret, signing keys and database credentials. Do not paste configuration into a ticket, chat, CI output or image layer.

## Portal deployment without seller connections

For a new agency awaiting eBay credentials, use the following commands instead of the full release instructions below. This keeps production login, PostgreSQL and HTTPS checks enabled. Set neither demo mode nor any `EBAY_*` variables. The portal accepts a complete SMTP pair but can start without it. Without mail, admins can create private client workspaces. Email recovery, invitations and new client logins remain unavailable. Use **Account menu → Account settings → Change password** to change a signed-in user's password. This requires the current password and signs out other sessions.

```sh
npm run config:init -- portal.example.org production --portal-only
docker compose --env-file .env.deploy build web
docker compose --env-file .env.deploy up -d --no-build --wait web
# Run only the bootstrap command from "Bootstrap one agency" below.
# On a dedicated host, start the bundled Caddy proxy.
docker compose --env-file .env.deploy up -d --no-build --wait proxy
```

On a host with an existing proxy, omit the last command. Create the external network with `docker network create darklabs-edge`, attach the proxy to it in its own deployment, and include `-f compose.yaml -f deploy/compose.edge.yaml` before each Compose subcommand above. Route the public HTTPS origin to `darklabs-web:3000` using the protections in [deploy/Caddyfile](deploy/Caddyfile). Keep its admin endpoint private. Only accept visitor IP headers from known proxy networks. No DarkLabs port needs to be published on the host.

Monitor `/api/health/ready` and `/api/health/live`. Leave the worker stopped. Its health endpoint returns 503 by design. Seller sync and weekly scheduling remain unavailable. To enable them later, preserve the existing database and auth secrets, add the full marketplace and mail configuration below, unset `DARKLABS_PORTAL_ONLY`, verify configuration and start both `web` and `worker`. Check all three health probes. Avoid switching an existing installation with active sellers to portal-only mode because it would interrupt imports and deletion processing.

## Optional in-app eBay setup for a new production portal

For an installation that starts without eBay or mail credentials, you can let one designated administrator register the production app from **Stores → Set up eBay** or **Brand and settings → Set up eBay**. Individual seller permissions still require each signed-in business owner to approve access on eBay. This option is for a new deployment with no existing seller keys. Never mix it with an existing `EBAY_*` environment or generate a new key for an existing file.

1. Start with the portal configuration above and provision the administrator. Leave `DARKLABS_PORTAL_ONLY=1` in the environment. The managed worker waits until setup succeeds, then the app switches to live imports. Mail remains independent.
2. Set `DARKLABS_EBAY_ADMIN_ID` and `DARKLABS_EBAY_AGENCY_ID` to the exact user and agency UUIDs with the installation's admin membership. Set `DARKLABS_EBAY_KEY` to a separate, random 32-byte value encoded as standard base64. Set `DARKLABS_EBAY_MOUNT` to a dedicated absolute path on a local filesystem supporting hard links. Create the directory with UID 1000 and permissions 0700, outside the source tree. Limit access to the parent directory to the deployment account.
3. Append `-f deploy/compose.ebay.yaml` to the Compose file arguments after the base and optional edge files. Build the web image and use `up -d --no-build --wait web worker`. Only the web container can write the credential directory. A waiting worker passes its local database check. The public worker probe requires a real dispatch heartbeat.
4. Open **Stores → Set up eBay**, register the OAuth callback and [account deletion notifications](https://developer.ebay.com/develop/guides/sell/marketplace-user-account-deletion), and use the exact RuName generated by eBay. Enter the production App ID and Cert ID, and include the signing pair now if fee imports are required. The server verifies the app with eBay. The RuName and seller permissions are exercised during seller approval. Without finance signing credentials, fees and net profit remain incomplete.
5. Saving the app is a one-time host-wide operation. If the signing pair was omitted, the designated administrator can add it once under **Stores → Set up fee imports**. Enter the private key and corresponding JWE issued by [eBay Key Management](https://developer.ebay.com/api-docs/developer/key-management/static/overview.html) and confirm with the current DarkLabs password. Each owner must then use **Reconnect eBay** to approve finance access. Orders and inventory keep their original grants. A new consent starts finance automatically.
   Protect and back up the encrypted `credentials.v1` and the separate server key in independent recovery locations. Both are needed to recover existing seller grants. Replacing an existing app or signing pair requires a controlled server migration preserving the original token encryption key. Never delete the credential file to restart setup. If signing setup is interrupted before the atomic rename, stop all writers and validate the original file before clearing a leftover `.credentials.v1.finance-pending` staging file.
6. Connect only your own business, or ask each client owner to sign in and approve their store. An agency administrator must explicitly enroll as the owner of their own business before approval. A workspace already assigned to somebody else cannot be claimed this way. Monitor the worker heartbeat, imports and coverage as described below.

## Listings and store rules

For optional OpenAI drafts, set `OPENAI_API_KEY` and `OPENAI_MODEL` in the private Compose environment and recreate the web service. Choose a model supporting Structured Outputs on the Responses API. Leave both unset for local suggestions only. The worker does not need these settings. Agency staff can request up to 60 AI generations per hour. Only the product title and selected product facts are submitted on an explicit request. The server validates the returned phrase choices against that listing. Review every suggestion before sending it to the owner.

In **Stores**, the seller can add optional analytics or inventory publishing access by reconnecting. Check [seller consent and feed coverage](src/ebay/README.md). No automatic listing changes occur. Confirm a published item on eBay after a network interruption before retrying.

The worker checks for due automations every five minutes and evaluates enabled rules about every 15 minutes. Rolling comparisons use complete UTC days. Monthly sales include the current day. Unknown profit blocks margin actions. Unchanged matches do not repeat, and there can be only one open task per rule. Rules pause if the creating administrator or assigned staff member loses access. Reassign or edit the rule before enabling it again. The bell shows in-app notifications. Report drafts are private until a staff member publishes them.

## Email delivery and reports

The managed installation can use **Brand and settings → Set up email**. Generate a separate 32-byte random key using `openssl rand -base64 32` and store it as `DARKLABS_MAIL_KEY` in the private deployment environment. Restart web and worker with the managed overlay. Leave both SMTP environment fields unset. The same designated installation admin can enter a verified sender address, choose a supported provider and verify the SMTP login with their current DarkLabs password. Login verification sends no message. The encrypted file `sender.v1` shares the private credentials directory. Back up this file and protect its independent key separately. Replacing the sender affects every agency on this installation.

For other providers configure `SMTP_URL` and `SMTP_FROM` in the server environment. These take precedence and disable sender changes from the browser. A verified SMTP login alone does not establish inbox delivery. Confirm sender authorisation and delivery with a controlled mailbox before scheduling client emails.

In **Team**, send or resend one-use invitations. A resend invalidates the previous link. New members verify mailbox ownership by accepting the emailed invitation. Existing users can request a ten-minute code from **Your account** in the account menu. Manual demo invitations do not verify an address.

In **Reports**, open **PDFs and delivery**, choose a client and preview a PDF. The delivery settings are in the same place. Schedules start disabled. Select verified external owners or viewers and enable weekly delivery on Monday or monthly delivery on day one at 08:00 UTC. Each receives a separate email covering the previous complete period. The worker checks every five minutes. Reports include rule-based commentary, completed client-visible task counts and suggested objectives. Private task details, private notes and unpublished drafts stay out of emails.

Review delivery history for retries and rejected mail. An uncertain SMTP handoff requires checking the provider logs before resending. Turning delivery off, changing the schedule or revoking a selected membership invalidates its queued work. After any database restore, inspect schedules and delivery history before starting the worker.

## Stage the release

Run the following from the extracted project directory on the staging host. Substitute the actual hostname.

```sh
npm run config:init -- staging.example.org staging
```

The generator creates `.env.deploy` with independent secrets and refuses to overwrite it. Limit file access to the deployment account. Complete these values in a private editor or secret manager.

| Setting | Value |
| --- | --- |
| `APP_HOST`, `BETTER_AUTH_URL` | Exact hostname and its HTTPS origin without a trailing slash |
| `DARKLABS_STAGE`, `EBAY_ENV` | Use `staging` with `sandbox`, or `production` with `production` |
| `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, `EBAY_RUNAME` | Application keys and registered redirect name for this environment |
| `EBAY_DELETION_URL`, `EBAY_DELETION_TOKEN` | Exact registered HTTPS notification URL and matching private verification token |
| `EBAY_SIGNING_KEY_JWE`, `EBAY_SIGNING_PRIVATE_KEY` | Key Management JWE and base64 PKCS#8 DER private key, both required by the production check |
| `SMTP_URL`, `SMTP_FROM` | Authenticated SMTP URL and sender address. Use `smtps://user:password@mail.example.org:465` or SMTP with STARTTLS on port 587. Percent-encode the username and password. No query parameters. |
| `DB_POOL_MAX` | Default 10 per pool. Allow one pool per web replica and two per worker, plus room for startup, health checks and backups. |
| `DARKLABS_IMAGE` | Optional immutable release tag such as `darklabs:2026-12-21.1`. Retain the previous image and matching source for recovery. |

Use the generated URL-safe database passwords with Compose. Keep secrets containing literal dollar signs single-quoted in environment files. Preserve the original keys across upgrades. Changing the environment file alone does not rotate PostgreSQL passwords or re-encrypt stored connections.

Staging can omit both finance keys or both mail fields. Missing finance coverage keeps profit incomplete. Missing mail removes recovery and allows manual invitations only in staging or demo. Test the full setup before proceeding.

```sh
docker compose --env-file .env.deploy config --quiet
docker compose --env-file .env.deploy build web
docker compose --env-file .env.deploy run --rm --no-deps --entrypoint node web --import tsx src/ops/check.ts --smtp
docker compose --env-file .env.deploy up -d --wait db
docker compose --env-file .env.deploy run --rm --no-deps migrate
```

The mail check connects and verifies the transport without sending mail. Omit `--smtp` only for a staging environment without a mailbox. The first database start provisions a non-superuser owner and two restricted roles. A separate migration runs before serving requests. Review [migration history and role grants](src/db/README.md) when upgrading an existing database.

## Bootstrap one agency

Create a temporary, mode-600 file named `.env.bootstrap` with `AGENCY_NAME`, `ADMIN_NAME`, `ADMIN_EMAIL` and a unique, randomly generated `ADMIN_PASSWORD`. Use the email of the person taking responsibility for the agency. Keep this file out of the app environment. Run once.

```sh
docker compose --env-file .env.deploy run --rm --no-deps --entrypoint node --env-from-file .env.bootstrap migrate --import tsx src/db/setup.ts
docker compose --env-file .env.deploy up -d --no-build --wait
docker compose --env-file .env.deploy ps -a
```

Remove the bootstrap file after successful setup. Transfer the initial login privately and have the owner set a fresh password in Account settings. Reusing an existing admin email or agency name is rejected. Run the bootstrap command alone with a new email and name for another agency. No new deployment is needed.

## Verify the rollout

1. Check all three URLs below. The migration service should exit successfully. Database, web and worker should become healthy. Check HTTPS in a normal browser. No demo accounts should appear.
2. Request a password reset, follow the link once, and verify that prior sessions expire. A reset link is valid for 15 minutes. Test invitation acceptance and replacement with separate test mailboxes. Production invitations expire in seven days. The admin sees delivery status only.
3. Verify operator scope, client owner access and report-only viewer access with separate browser profiles. Try an unassigned workspace and a withdrawn report. Confirm access disappears on revocation. Do not use seeded test identities in production.
4. Exercise consent, refusal, renewal, revocation, an interrupted import, a late refund and a signed test deletion in the sandbox. Inspect per-feed freshness, incomplete profit, inventory coverage and CSV results. Check eBay notification challenge and delivery using the exact registered URL.
5. Run a backup and restore drill. Configure alerts, secure off-host storage, recovery ownership, retention and who handles privacy requests.
6. On a **separate production host** run `npm run config:init -- portal.example.org production`, fill the live settings, repeat deployment and verify the live callback and notification registration. Pilot one seller and reconcile totals against Seller Hub for identical UTC dates. Record approval before adding the other sellers.

```sh
curl -fsS https://portal.example.org/api/health/live
curl -fsS https://portal.example.org/api/health/ready
curl -fsS https://portal.example.org/api/health/worker
```

## Monitoring and maintenance

| Signal | Response |
| --- | --- |
| `live` fails | Check DNS, certificate, reverse proxy, memory and web process. |
| `ready` fails | Check PostgreSQL connectivity, primary status, disk capacity, pool exhaustion and migration checksums. |
| `worker` returns 503 | The last completed dispatch is missing or older than three minutes. Inspect the worker and pg-boss, then check per-store lag. The portal stays available. |
| A single feed is late | Inspect [feed status and retry windows](src/ebay/README.md). Follow reconnect instructions or check permissions. A successful poll alone says nothing about the success of each feed. |
| Mail delivery fails | Verify the provider and sender, inspect the redacted error event and reissue the invitation in Team. The previous link is invalidated. |

Set up external monitoring for the URLs, certificate expiry, storage capacity, backup age, application errors and per-store freshness. A Docker health check alone does not page anyone. Restart policies apply to exited processes. Review `docker compose --env-file .env.deploy logs --since 30m web worker` on a trusted host. Do not enable access logs containing query strings, reset links, authorization headers, cookies or seller payloads.

Schedule expired authentication data cleanup under the deployment account. The [maintenance SQL](deploy/maintenance.sql) processes at most 5,000 expired records per table per run. Review the grace periods before enabling it. It preserves audit records and deletion receipts.

```sh
docker compose --env-file .env.deploy exec -T db psql -X -v ON_ERROR_STOP=1 -U darklabs_owner -d darklabs < deploy/maintenance.sql
```

## Backups and recovery

The Compose backup command writes a PostgreSQL custom archive to `backups/` or the directory in `BACKUP_DIR`. Use a protected encrypted filesystem, schedule backups to meet your loss tolerance and copy them to encrypted off-host storage. The archive contains sensitive data, including authentication records. Back up application secrets separately. The command neither encrypts nor uploads an archive. Monitor failures and protect any partial files.

```sh
npm run backup
npm run backup:verify -- backups/CHOOSE-THE-CREATED-FILE.dump
```

Verification creates a randomly named, separate database on the same PostgreSQL instance. It restores the archive in a single transaction, checks migration records, admin membership and unscoped row isolation, then drops only the database it created. Use trusted archives and allow sufficient storage. Rehearse disaster recovery on a separate host as well.

For a real recovery, stop traffic and job dispatch. Preserve the current database. Provision a new isolated stack with a new Compose project name, an empty database, the matching release and the original application secrets. Start only its `db` service. Restore to the fresh database with no cleanup or overwrite option.

```sh
docker compose -p darklabsrecovery --env-file .env.deploy up -d --wait db
docker compose -p darklabsrecovery --env-file .env.deploy exec -T db pg_restore -U postgres --role=darklabs_owner --no-owner --exit-on-error --single-transaction --dbname=darklabs < backups/CHOOSE-THE-CREATED-FILE.dump
```

Before reconnecting, invalidate restored sessions, outstanding reset tokens and pending authorization attempts. Reconcile access changes, private invitation links, eBay account deletions and the receipt ledger that postdate the backup. Review queued jobs for stale work and check seller grants. Verify row isolation and financial totals, then re-enable one worker and route traffic only after approval. Never run two active stacks against restored copies of the same seller data.

## Upgrades and alternative hosting

Record the previous release and create a verified backup. Drain the proxy, web and worker. Build and tag the new image, run the migration and start the new processes. Allow 40 seconds for shutdown. The migration lock and checksums reject reordered or edited files. An incompatible committed migration requires a matching database and application rollback. Preserve the database volumes during ordinary upgrades.

For managed hosting, use [.env.example](.env.example) and the [database guide](src/db/README.md). Use a dedicated non-superuser owner and server-verified TLS for remote PostgreSQL. Supply `sslmode=verify-full`. Keep runtime secrets in the host’s secret manager. Run `npm ci`, `npm run typecheck`, `npm test`, and `npm run build` in the build environment. Run `npm run db:setup -- --migrate-only` separately, or `npm run db:setup` with bootstrap variables for a first installation. Remove the bootstrap variables and run `npm run check:config -- --smtp` before launch. Supervise `npm start` on loopback behind a trusted HTTPS proxy and `npm run worker` separately. Adapt the proxy, backups and restore procedures to the host. The application role used for trusted services owns its tables. Keep that login entirely server-side.

### Implementation references

The release uses [Next.js nonce-based content security](https://nextjs.org/docs/app/guides/content-security-policy) with dynamic document rendering. Inline styles support the chart and component libraries. Password recovery follows the [Better Auth email and password flow](https://better-auth.com/docs/authentication/email-password) and the [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html). Mail is sent through [Nodemailer SMTP](https://nodemailer.com/smtp). Backups use the [PostgreSQL logical dump and restore tools](https://www.postgresql.org/docs/current/backup-dump.html).
