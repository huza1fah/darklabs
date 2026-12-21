# Database and identity

The application and the queue worker share a PostgreSQL 15+ database. For local development without a database URL, the web process runs an isolated [PGlite](https://pglite.dev/docs/api) instance in memory. This uses the same SQL migrations and row policies as the server. Demo records disappear on restart. To retain local data between runs, specify a private `PGLITE_DIR` path outside the web root and use a single process. Keep demo mode off on public hosts.

## Initial setup

1. Create a dedicated database and a non-superuser login that owns it. Use a private connection with server certificate verification for a remote database.
2. Give the owner permission to assume two restricted roles. A DBA can run the following once, replacing `darklabs_owner` with the chosen login. On a fresh dedicated cluster, the initial migration can also create both roles if the login temporarily has `CREATEROLE`.

   ```sql
   CREATE ROLE darklabs_member NOLOGIN NOINHERIT;
   CREATE ROLE darklabs_worker NOLOGIN NOINHERIT;
   GRANT darklabs_member, darklabs_worker TO darklabs_owner;
   ```

3. Set `DATABASE_URL`, `BETTER_AUTH_URL` and an independent random `BETTER_AUTH_SECRET` of at least 32 characters. Use the canonical HTTPS origin without a trailing slash. For a remote database, supply `sslmode=verify-full` and trust the database CA. Restrict access to the application origin to your trusted reverse proxy. Have it replace any incoming `X-Forwarded-For` with exactly one verified client IP so [Better Auth rate limits](https://better-auth.com/docs/concepts/rate-limit) use the correct address.
4. Provide `ADMIN_EMAIL`, `ADMIN_NAME`, a fresh `ADMIN_PASSWORD` of 10–128 characters and optionally `AGENCY_NAME` (default DarkLabs). Run `npm run db:setup` from the project root. Clear the bootstrap password from the runtime environment. Use a distinct agency name and a new administrator email for each additional agency.
5. Remove the temporary `CREATEROLE` privilege after migration, if granted. Do not deploy using a superuser. On upgrades run `npm run db:setup -- --migrate-only` before starting the web and worker processes.

## Release and recovery

Back up the database and test restoring it into a separate, private instance before rollout. Drain the current web and worker processes before applying schema changes. The setup command takes an exclusive [transaction advisory lock](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS) and applies pending migrations in one transaction. Runtime startup uses a shared lock to verify history and role restrictions. It refuses a missing, modified, older or newer schema history. Only embedded development databases auto-migrate.

The first upgrade backfills the checksums for the original two unversioned SQL files using the release manifest. It cannot verify historical manual changes. Review any local schema modifications before upgrading. Migration 003 keeps the newest pending invitation for each workspace and email, revoking older duplicate links. If a migration fails, check grants and locks, correct the cause, then rerun the same command. For a committed incompatible upgrade, restore the matching database backup and application version together. Keep the previous database protected while investigating.

Never edit a released migration. Add a new numbered SQL file and append its filename and digest to `src/db/migrations.ts`. Compute the SHA-256 of the UTF-8 SQL with LF line endings. Commit the manifest and SQL together. The migration role requires ownership of the original application tables. The embedded role tests run the same SQL and check this manifest.

The server uses a [node-postgres pool](https://node-postgres.com/apis/pool) per process. `DB_POOL_MAX` defaults to 10 and accepts 1–100. Reserve additional connections for pg-boss, monitoring and maintenance. Normal queries have a 30-second statement timeout, a 5-second lock timeout and a 60-second idle transaction timeout. The migration process uses one connection, a 5-minute statement timeout and a 60-second lock timeout. Drain requests before stopping a server. Worker and CLI shutdown handlers call `closeDb()` to drain the pool. The operation is safe to call more than once.

## Access boundaries

The [Better Auth Drizzle adapter](https://better-auth.com/docs/adapters/drizzle) handles sessions and password sign-in. Public signup is disabled. Invite acceptance creates the Better Auth credential, membership and invitation receipt in one transaction. The agency and client grants live in a single application membership table so the database policies and the API consult the same assignments. An admin grant covers an agency, while operators have one row for every assigned client. A viewer sees the metadata needed to select their workspace and its published reports. Client owners also get operational data and shared tasks and updates.

Use `withUser` for API reads and changes, taking the identity only from the server session. Pass `{ snapshot: true }` as the third argument to keep a multipart report within one read-only database snapshot. Use `withStore` for individual worker jobs. Both helpers switch to a non-owner role with transaction-local scope before running queries. The [PostgreSQL row policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) are the second line of defense after API checks. Every composite foreign key checks the entire parent scope. Removing a store cascades to its orders, lines, tokens, attempts, sync history, inventory, costs and ledger.

The database login owns the tables and can bypass these policies. Keep it server-side. Reserve `withAdmin` for privileged bootstrap, invitation, OAuth, dispatch and deletion code with separate checks. Never accept SQL fragments from users or provide a query console to a client or assistant. Scoped dashboard code cannot retrieve invitation hashes or directly issue membership grants. The synchronization role can rotate credentials for an authorized connection, but cannot create connections, replace a seller ID or delete orders.

## Authentication and operations

Sign-in permits ten requests per minute per IP. When both `SMTP_URL` and `SMTP_FROM` are present, the PostgreSQL deployment supports [password recovery](https://better-auth.com/docs/authentication/email-password) with four requests and ten reset attempts per five minutes per IP. Better Auth stores [hashed verification identifiers](https://better-auth.com/docs/reference/options#verification). Reset tokens expire after 15 minutes. A successful reset consumes the token and revokes existing sessions. Rate limits use the database across app processes. Demo mode disables mail delivery and rate limiting.

`audit_log` records changes to agencies, clients, invitations, memberships, reports and store connection status. It records timestamps, internal IDs and operations only. Background or privileged actions can have a null actor. An actor identifies the database permission scope, which can also be used by a scheduled job. Application roles have no access to this history. Database owners can modify it. For tamper-resistant retention, export the records to separately protected storage. Treat even opaque IDs as sensitive.

Retention is operator-managed. Set a written audit-retention period before onboarding users, limit access to authorized administrators, and prune older entries under that policy. Monitor table sizes and schedule cleanup of expired sessions, unused OAuth attempts, expired pending invitations and stale rate-limit entries. Preserve the hashed `ebay_deletion_receipts` ledger to recognize signed event replays. The `worker_heartbeat` table keeps one current timestamp per environment.

## Testing

Run `node --import tsx --test src/db/rls.test.ts` to exercise migration checks, user and worker boundaries, secret isolation, audit records, revocation, transactional account creation and a complete password reset. Tests always use a fresh in-memory PostgreSQL instance and capture the reset token locally without sending mail.
