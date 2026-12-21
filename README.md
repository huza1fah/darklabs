# DarkLabs

An agency workspace for managing eBay clients, built with Next.js, React, TypeScript, Tailwind and shadcn/ui. Better Auth and Drizzle manage identity. The reporting service, PostgreSQL row policies and pg-boss worker share one relational schema.

## Try it locally

Use Node.js 24 and npm. Run these commands in the project folder after extracting the source archive.

```sh
npm ci
npm run demo
```

Open [localhost:3000](http://localhost:3000). No external credentials are required. The demo uses embedded PostgreSQL through PGlite and synthetic transactions. The first request creates sample identities and orders. Closing the server clears the in-memory database. The demo binds to loopback and uses a built version when available. Use `npm run dev` for live code changes. Do not expose demo mode on a public host.

### A short walkthrough

1. **Overview** shows three clients. Select a date range, hover the sales chart, toggle the previous period and download a CSV. The 30-day sample contains 1,500 orders. Select 90 days to see how partial cost data affects profit.
2. **Clients** opens the list of workspaces. Select a client for store status, performance, reports, tasks and private notes. Open **Orders** and select **Needs attention** to inspect order details.
3. **Products → Import costs** lets staff download a store template, preview a CSV and confirm changed rows. Use UTF-8 with headers `SKU,Unit cost GBP`, exact case-sensitive SKUs and decimal amounts like `12.35`. Use up to 500 rows and 30 KB per file. Leave out rows with unknown costs. A zero confirms a free product. Each edit recalculates imported orders containing the SKU in the same transaction.
4. **Reports** lets operators generate a draft for one client and date range, edit it, then explicitly publish or withdraw it. Published reports can be downloaded as text. The assistant uses four read-only computations and templates. It has no third-party model, general database access or ability to change eBay.
5. **Demo workspace** opens the account switcher. Alex is the admin. Jamie sees two assigned clients. Sam owns Forma Studio. Ella can read its published reports only. Robin belongs to a separate agency.
6. **Add client** creates a workspace and one-use private invitation. In demo mode, copy the invitation into a separate private window, create a login with a fictitious email and confirm the business. The eBay button explains the remaining configuration. Demo mode cannot authorize a live seller.
7. **Team** manages invitations and membership revocation. **Settings** manages the agency's identity, logo, favicon, support contact, legal URL, templates, assistant, weekly drafts and store limit.
8. **Profit** compares daily profit and margins and breaks them down by order, product and store. Staff can record shipping, packaging and advertising expenses against each order. Exclude amounts already charged in eBay fees. The break-even calculator uses your own costs and fee assumptions.
9. **Action centre** groups issues by store for agency staff. It flags sales down at least 25%, refunds of at least 10% of sales, stock of five or fewer, missing unit costs and reconciled losses. Sales drops require orders synced through the final day. Stock uses the latest inventory. Assign a private task to yourself or an authorised teammate. One open task can track a store issue across multiple periods.
10. In **Reports** an admin can preview the preceding calendar week or month as a branded PDF. **Delivery settings** controls automated emails independently for each client. See [sender and delivery setup](OPERATIONS.md#email-delivery-and-reports).

### Seller tools

- **Advertising** separates promoted, organic and unclassified sales, displays eBay advertising fees and shows which figures are incomplete. Staff can compare campaigns by entering daily totals or importing a UTF-8 CSV with headers `date,campaign,spend_gbp,promoted_sales_gbp`. Reimporting a campaign for the same store and UTC day corrects its totals. Campaign entries are a separate breakdown and never add a second charge to an order.
- **Account health** combines dispatch deadlines, UK seller standards, negative feedback and a staff-maintained register of returns and disputes. The screen shows availability separately for each eBay source. Refunds are distinct from return cases.
- **Listings** scores available product details and suggests common item specifics to check. Sales comparisons flag incomplete SKU attribution. Staff can prepare titles and descriptions in batches and submit them for client review. An owner can approve or request changes. Approved edits can be exported or published individually with explicit seller permission. The demo uses local copy suggestions only.
- **Automations** lets admins preview and save rules for one store. Choose stock, margin, sales decline, refunds, overdue dispatch, feedback or a monthly sales target. Actions create private tasks, in-app notifications or unpublished reports. Rules start paused unless explicitly enabled. Use **Run now** in the demo.

## Production and staging

Start with [the deployment and recovery guide](OPERATIONS.md). The Compose release includes HTTPS ingress, the Next.js web server, an isolated PostgreSQL 17 database, a migration step and the pg-boss worker. Start on a separate staging host with an eBay sandbox keyset. Keep real seller data out of staging.

The Docker and npm launch commands validate configuration before serving. Production requires a canonical HTTPS origin, independent secrets, authenticated eBay access, working finance signing credentials, deletion notification configuration and SMTP. Stage-specific settings are in [.env.example](.env.example). The deployment generator writes its own private `.env.deploy` for Compose. It refuses to replace an existing file.

The [database guide](src/db/README.md) covers managed PostgreSQL, migration history, roles, audit records and session controls. The [connector guide](src/ebay/README.md) covers seller consent, refresh, deletion, matching and feed limitations. Production sends invitations privately to the recipient's mailbox. A failed delivery can be retried from Team. **Forgot password?** sends a one-use link valid for 15 minutes. Successful resets revoke prior sessions.

### Custom agency entry domains

The default deployment uses one approved portal host. A verified alias can route customers to the correct agency's branded sign-in on that host. Auth cookies, credentials and eBay callbacks remain on the central origin. The alias does not host a second authenticated session.

Run `npm run domain:verify -- AGENCY_ID portal.partner.example` on the configured server. The first run prints a TXT challenge for the domain. Publish that record and repeat the command. A successful DNS lookup records the verified alias. Configure DNS and TLS on your ingress and route only `GET /` on that hostname to the app's `GET /api/portal`, preserving the incoming Host header. The application redirects to the configured central URL, never a user-entered destination. Remove the mapping and clear the verified domain in the database before releasing ownership of an alias.

For order lines without an eBay SKU, use **Products** to assign costs by exact title or download a separate `Title,Unit cost GBP` CSV. Title costs only affect SKU-less lines in the selected store. This includes past and future orders. Only match by title when all variations sharing that exact title have the same unit cost. Lines with a SKU always use their SKU cost.

## Data and permissions

| Role | Access |
| --- | --- |
| Agency admin | All clients in one agency, team and branding |
| Operator | Assigned clients, tasks, notes, costs and reports |
| Client owner | Their workspace, business confirmation, eBay access, shared tasks and updates, financial reports |
| Client viewer | Published reports for their assigned workspace |

The browser sends filters. The server derives access from the signed-in session and applies it again in PostgreSQL. Member and worker transactions use non-owner roles. Operations that need owner privileges are isolated in server code. Use a dedicated database login and keep all credentials server-side.

The reporting day is UTC. Dashboard comparisons use the preceding period of equal length. Calendar reports compare the previous complete week or month against the one before it. Currency is GBP. Sales exclude unpaid and cancelled orders. Profit deducts refunds, known fees, product costs and recorded expenses from sales in the original order period. Order-wide proceeds are allocated by item sales, falling back to units when all lines are free. Unreconciled orders keep profit incomplete. The coverage count distinguishes unentered expenses from explicit zeroes. Unallocated overhead and taxes are excluded. SKU costs apply to historical and future orders. Keep old reports for comparison if historical cost lots matter.

Order changes target five-minute intervals. Inventory runs every 45 minutes, finance hourly, and reconciliation nightly. The initial history covers 89 days. Sales history outside the imported window can be incomplete. Inventory API listings exclude some listings made through other channels. The store page shows order freshness and separate operator feed history. A successful sync indicates the feed completed, not that all possible historical records exist.

Optional weekly drafts run at 07:00 UTC on Mondays for the previous Monday through Sunday. The worker verifies an active administrator, a fully connected client, enabled assistant and opt-in. It skips weeks with existing reports and never publishes automatically.

## Dashboard controls

- Use **Ctrl+K** or **⌘K** to find a page, client, task or report. Choose a category to narrow results, use the arrow keys to move, then Enter to open. Escape dismisses search. The palette reads only the active workspace response.
- Open the date filter and choose **Custom dates**. Pick a preset, use the calendar, or edit both dates. The comparison covers the preceding equal-length period in UTC. Select a percentage under any overview metric to see both amounts.
- The half-filled circle next to search changes the theme. The setting stays in the current browser. Motion follows the device's reduced motion setting.

### Component credits

The application uses local shadcn/ui components built on Radix and Tailwind. The following adaptations are included in the source.

- [Skiper UI](https://skiper-ui.com/components) by Gurvinder Singh supplies the [theme toggle](https://skiper-ui.com/v1/skiper26), inspired by rudrodip, and the [curved tooltip pointer](https://skiper-ui.com/v1/skiper101). The theme transition starts at the clicked control. It works without View Transition support.
- [Fancy Components](https://www.fancycomponents.dev/) by Daniel Petho supplies the [number ticker](https://www.fancycomponents.dev/docs/components/text/basic-number-ticker) and [animated SVG gradient](https://www.fancycomponents.dev/docs/components/background/animated-gradient-svg). See [MIT license](src/components/fancy/LICENSE.txt). Currency values animate as integer pence. Changing clients, stores or agencies resets the ticker.
- The search dialog adapts [Ashish Sharma's Command Palette on 21st.dev](https://21st.dev/@sarmaasis/components/command-palette) from the [Caliper UI registry](https://caliperui.site/r/command-palette.json). Its MIT notice is in [command-palette.tsx](src/components/command-palette.tsx).
- The independent date picker follows Sean Hello's [Range Calendar With Presets on 21st.dev](https://preview.21st.dev/%40sean0205/components/c-calendar-16) and [ReUI example](https://reui.io/components/calendar/c-calendar-16?base=radix). It uses React DayPicker and the server's reporting period function.

## Verification and cutover

```sh
npm run typecheck
npm test
npm run build
```

The default test suite uses isolated in-memory databases and mocked eBay network responses. It covers role boundaries, cross-agency reads and writes, store isolation, authentication, invitations, private drafts, weekly scheduling logic, cost reconciliation, refunds, protected CSV output, OAuth replay, job deduplication, deletion and verified entry routing. The tests run serially to limit concurrent WebAssembly compilation on Windows.

The [release workflow](.github/workflows/ci.yml) also exercises a real PostgreSQL instance, repeated migrations and queue dispatch. The PostgreSQL test creates temporary fixtures inside a rolled-back transaction. Run it only on a disposable test database.

Before switching from existing tools, pilot one seller in the eBay sandbox. Compare totals, fees, refunds, stock and costs with the source for identical UTC periods. Exercise consent rejection, renewal, a late refund, rate limits and a deletion notification. Retain the existing operation until a supervised production pilot matches the old reports. Add the remaining clients separately. This project has no automatic import of previous tooling, no marketplace write operations and no public deployment.
