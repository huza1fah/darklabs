# DarkLabs

An agency workspace for managing eBay clients, built with Next.js, React, TypeScript, Tailwind, Radix and Motion. Better Auth and Drizzle manage identity. The reporting service, PostgreSQL row policies and pg-boss worker share one relational schema.

## Try it locally

Use Node.js 24 and npm. Run these commands in the project folder after extracting the source archive.

```sh
npm ci
npm run demo
```

Open [localhost:3000](http://localhost:3000). No external credentials are required. The demo uses embedded PostgreSQL through PGlite and synthetic transactions. The first request creates sample identities and orders. Closing the server clears the in-memory database. The demo binds to loopback and uses a built version when available. Use `npm run dev` for live code changes. Do not expose demo mode on a public host.

### A short walkthrough

1. **Overview** says how sales moved, then lists what is waiting on you. Choose a figure to put it on the chart, hover for a single day, switch between the total and each client, or open the same numbers as a table. The 30-day sample contains 1,500 orders. Choose 90 days to see how missing product costs leave profit incomplete.
2. Choose a client in the sidebar or the toolbar. The page takes on that client's colour, so it stays clear whose figures are on screen. **Clients** compares them side by side. Open **Orders** and choose **To dispatch** to inspect order details.
3. **Products → Import costs** lets staff download a store template, preview a CSV and confirm the changed rows. Use UTF-8 with headers `SKU,Unit cost GBP`, exact case-sensitive SKUs and decimal amounts like `12.35`. Use up to 500 rows and 30 KB per file. Leave out rows with unknown costs. A zero confirms a free product. A single cost can also be typed into its row. Each edit recalculates imported orders containing the SKU in the same transaction.
4. **Profit** follows sales down to what is left, by day, order, product and store. Staff record shipping, packaging and advertising for an order from its details. Leave out amounts already charged in eBay fees. **Break-even price** uses your own costs and fee assumptions.
5. **Tasks → Action centre** groups issues by store for agency staff. It flags sales down at least 25%, refunds of at least 10% of sales, stock of five or fewer, missing unit costs and reconciled losses. Sales drops require orders synced through the final day. Stock uses the latest inventory. Assign a private task to yourself or an authorised teammate. One open task can track a store issue across multiple periods. The sample data has one low-stock alert, at Orbit Supply.
6. **Reports** lets operators generate a draft for one client and date range, edit it, then explicitly publish or withdraw it. Published reports can be downloaded as text. An admin can also preview the preceding calendar week or month as a branded PDF under **Report PDFs**. On an installation with email the same button is called **PDFs and delivery** and sets up automated emails separately for each client. See [sender and delivery setup](OPERATIONS.md#email-delivery-and-reports).
7. **Assistant** uses four read-only computations and templates. It has no third-party model, general database access or ability to change eBay.
8. **Switch demo login** is in the account menu. Alex is the admin. Jamie sees two assigned clients. Sam owns Forma Studio. Ella can read its published reports only. Robin belongs to a separate agency. On a client's page, staff can also preview that client's portal without changing login.
9. The plus beside **Clients** creates a workspace and one-use private invitation. In demo mode, open the invitation in a separate private window to follow the steps a client sees: create a login with a fictitious email, confirm the business, connect eBay and watch the import. The demo skips eBay's sign-in page and saves sample orders in place of a real import. It never contacts eBay or a live seller.
10. **Team** manages invitations and membership revocation. **Brand and settings** manages the agency's identity, logo, favicon, support contact, legal URL, templates, assistant, weekly drafts and store limit. A new colour previews across the whole portal before you save it.

### Seller tools

Each of these is the second name in the heading of a page you already know.

- **Profit → Advertising** separates promoted, organic and unclassified sales, displays eBay advertising fees and shows which figures are incomplete. Staff can compare campaigns by entering daily totals or importing a UTF-8 CSV with headers `date,campaign,spend_gbp,promoted_sales_gbp`. Importing a campaign again for the same store and UTC day corrects its totals. Campaign entries are a separate breakdown and never add a second charge to an order.
- **Stores → Account health** combines dispatch deadlines, UK seller standards, negative feedback and a staff-maintained register of returns and disputes. The page shows availability separately for each eBay source. Refunds are distinct from return cases.
- **Products → Listings** scores available product details and suggests common item specifics to check. Sales comparisons flag incomplete SKU attribution. Staff can prepare titles and descriptions one by one or in batches and ask the client for approval. The owner compares both versions, then approves or asks for changes. Approved edits can be downloaded, or published to eBay one at a time when the seller has allowed it. The demo uses local copy suggestions only.
- **Tasks → Automations** lets admins preview and save rules for one store. Choose stock, margin, sales decline, refunds, overdue dispatch, feedback or a monthly sales target. Actions create private tasks, in-app notifications or unpublished reports. Rules start paused unless explicitly enabled. Use **Check now** in the demo.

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
| Agency admin | All clients in one agency, team, branding, automations and report delivery |
| Operator | Assigned clients, tasks, notes, costs, listing edits and reports |
| Client owner | Their workspace, business confirmation, eBay access, listing approval, shared tasks and updates, financial reports |
| Client viewer | Published reports for their assigned workspace |

The browser sends filters. The server derives access from the signed-in session and applies it again in PostgreSQL. Member and worker transactions use non-owner roles. Operations that need owner privileges are isolated in server code. Use a dedicated database login and keep all credentials server-side.

The reporting day is UTC. Dashboard comparisons use the preceding period of equal length. Calendar reports compare the previous complete week or month against the one before it. Currency is GBP. Sales exclude unpaid and cancelled orders. Profit deducts refunds, known fees, product costs and recorded expenses from sales in the original order period. Order-wide proceeds are allocated by item sales, falling back to units when all lines are free. Unreconciled orders keep profit incomplete. The coverage count distinguishes unentered expenses from explicit zeroes. Unallocated overhead and taxes are excluded. SKU costs apply to historical and future orders. Keep old reports for comparison if historical cost lots matter.

Order changes target five-minute intervals. Inventory runs every 45 minutes, finance hourly, and reconciliation nightly. The initial history covers 89 days. Sales history outside the imported window can be incomplete. Inventory API listings exclude some listings made through other channels. The store page shows order freshness and separate operator feed history. A successful sync indicates the feed completed, not that all possible historical records exist.

Optional weekly drafts run at 07:00 UTC on Mondays for the previous Monday through Sunday. The worker verifies an active administrator, a fully connected client, enabled assistant and opt-in. It skips weeks with existing reports and never publishes automatically.

## Dashboard controls

- Use **Ctrl+K** or **⌘K** to find a page, client, task or report, or to start something: add a client, write a report, invite someone, change the dates. Use the arrow keys to move, then Enter to open. Escape dismisses search. The palette reads only the active workspace response and offers only what the current role allows.
- Choose 7, 30 or 90 days in the toolbar, or **Custom** for presets, the calendar and typed dates. The comparison covers the preceding equal-length period in UTC. The line under the chart says when each store last synced.
- Drag a task between columns, or focus it, press Space and use the arrow keys.
- The sun or moon in the toolbar changes the theme. Until someone chooses, the portal follows the device. The setting stays in the current browser. Motion follows the device's reduced motion setting, and Windows' contrast themes are supported.

### How the interface is built

Three materials carry the design. [glass.css](src/app/glass.css) defines them.

| Material | Use |
| --- | --- |
| Room | The light behind everything, drawn by [room-engine.ts](src/components/glass/room-engine.ts). It shows the agency's colours, or one client's inside that client |
| Sheet | Matte panels for reading |
| Glass | Controls that float above content: sidebar, toolbar, dock, menus and dialogs |

- Colours come from one stored brand colour per agency and client. [color.ts](src/lib/color.ts) derives light and dark variants that keep text readable, so an agency can choose any colour.
- Chromium bends what passes behind the edges of glass. Other browsers show the same glass with a plain blur. A device that can't scroll smoothly with refraction drops it automatically.
- Don't put glass on glass. Don't fade, filter or mask an element that contains glass, because browsers then stop blurring what is behind it.
- [signed-in.tsx](src/components/signed-in.tsx) holds everything behind the login. It loads apart from the sign-in page, so an invitation opens quickly on a phone.

### Component credits

- [Radix](https://www.radix-ui.com/), [Motion](https://motion.dev/), [NumberFlow](https://number-flow.barvian.me/), [dnd kit](https://dndkit.com/), [Sonner](https://sonner.emilkowal.ski/), [React DayPicker](https://daypicker.dev/) and [Lucide](https://lucide.dev/) supply behaviour and icons. The glass, light, charts and import progress are written for this project.
- Text is set in [Instrument Sans](https://fonts.google.com/specimen/Instrument+Sans), served from this app under the SIL Open Font License.
- The search dialog adapts [Ashish Sharma's Command Palette on 21st.dev](https://21st.dev/@sarmaasis/components/command-palette) from the [Caliper UI registry](https://caliperui.site/r/command-palette.json). Its MIT notice is in [command-palette.tsx](src/components/dialogs/command-palette.tsx).
- The independent date picker follows Sean Hello's [Range Calendar With Presets on 21st.dev](https://preview.21st.dev/%40sean0205/components/c-calendar-16) and [ReUI example](https://reui.io/components/calendar/c-calendar-16?base=radix). It uses the server's reporting period function.

## Verification and cutover

```sh
npm run typecheck
npm test
npm run build
```

The default test suite uses isolated in-memory databases and mocked eBay network responses. It covers role boundaries, cross-agency reads and writes, store isolation, authentication, invitations, private drafts, weekly scheduling logic, cost reconciliation, refunds, protected CSV output, OAuth replay, job deduplication, deletion and verified entry routing. The tests run serially to limit concurrent WebAssembly compilation on Windows.

The [release workflow](.github/workflows/ci.yml) also exercises a real PostgreSQL instance, repeated migrations and queue dispatch. The PostgreSQL test creates temporary fixtures inside a rolled-back transaction. Run it only on a disposable test database.

Before switching from existing tools, pilot one seller in the eBay sandbox. Compare totals, fees, refunds, stock and costs with the source for identical UTC periods. Exercise consent rejection, renewal, a late refund, rate limits and a deletion notification. Retain the existing operation until a supervised production pilot matches the old reports. Add the remaining clients separately. This project has no automatic import of previous tooling and no public deployment. Its only write to eBay is the title and description of a listing, one at a time, after the owner has allowed publishing and approved that edit.
