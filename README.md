# WealthTrack

WealthTrack tracks household balances and monthly budgets in a self-hosted app. Each person has their own accounts and holdings.

![Docker](https://img.shields.io/badge/docker-ready-blue)
![License](https://img.shields.io/github/license/sasa-fajkovic/family-wealth-tracker)

## Preview

These six screens show the fictional household in the [local demo walkthrough](#try-the-fictional-household).

| Home | Budget plan |
|---|---|
| ![Fictional household home screen in light theme with the net worth chart across the page, this month's money in and out, next payments, costs and pockets](docs/demo/home.png) | ![December plan with income, costs, pockets and wealth lines and zero euros of income left](docs/demo/plan.png) |

| Pockets | Ledger |
|---|---|
| ![Six pockets with their balances, from the largest to the smallest](docs/demo/pockets.png) | ![December ledger listing every plan line and money move from and to](docs/demo/ledger.png) |

| Payment calendar | Projections by year |
|---|---|
| ![December payment calendar with income, costs and debt payments, and a list of lines without a day](docs/demo/payments.png) | ![Net worth forecast with a button for every coming year and what the household would own and owe in the chosen one](docs/demo/outlook.png) |

## Features

- 📊 Track net worth across categories (stocks, real estate, crypto, cash, liabilities, …)
- 📈 Net worth charts across the page, with a button for every year
- 🔮 Projections with configurable growth rates: what you would own and owe in any coming year
- 💸 Monthly budget that gives every euro a purpose: costs, savings pockets, investments and debt payments
- 📋 Copy the last month in one step, then change only what is different
- 🏦 See for each cost whether it is a direct debit or a payment you make yourself
- 🔁 Move money between pockets, investments and debts in one step, with a ledger and a payment calendar for every month
- 🧾 [Statement API](docs/review-contract.md) for importing N26 and Trade Republic CSV files and matching payments
- 🤖 [Connects to Claude, ChatGPT and other AI apps](#ai-apps-mcp) over MCP, to read or also to change your data
- 📱 Installs as an app on a phone or laptop, with its own icon and window. On a phone, a swipe goes from Home to Budget, Wealth and Household
- 🌙 Dark / light theme
- 🗃️ Data stored in plain YAML + CSV files — easy to back up and edit
- 🐳 Single Docker image, single port

## Quick Start (Docker)

```bash
# Pull and run
docker run -d \
  --name wealthtrack \
  --memory=512m --memory-swap=1024m \
  -p 127.0.0.1:8080:8080 \
  -e TZ=Europe/Berlin \
  -v "$(pwd)/data:/data" \
  ghcr.io/sasa-fajkovic/family-wealth-tracker:latest

# Open in browser and create your account
open http://localhost:8080
```

Or with Docker Compose:

```yaml
# docker-compose.yml
services:
  wealthtrack:
    image: ghcr.io/sasa-fajkovic/family-wealth-tracker:latest
    mem_limit: 512m
    memswap_limit: 1024m
    ports:
      - "127.0.0.1:8080:8080"
    environment:
      TZ: Europe/Berlin
    volumes:
      - ./data:/data
    restart: unless-stopped
```

```bash
docker compose up -d
```

These examples bind to localhost. For access from another device, put WealthTrack behind a household-controlled HTTPS reverse proxy so the password and session cookie never cross the network in plain text.

### Install as an app

- **iPhone and iPad**: open WealthTrack in Safari, then **Share › Add to Home Screen** (under **View More** on newer versions). Sign in once more inside the app.
- **Chrome, Edge or Brave on a laptop, and Android**: choose **Install** in the address bar or the browser menu. This needs HTTPS or `localhost`.

The installed app needs a connection to your server, just like the page in the browser.

### Sign-in

WealthTrack has one account. Every page and API route except `GET /api/v1/health` requires it (the app icons and the web app manifest are public too, because phones fetch them without the session): pages redirect to `/login`, and API calls get `401`. Writes from another origin get `403`.

The first visit asks you to create the account: a username and a password of at least 4 characters. Choose a long, unique password for a household with real financial data. Until then, the app serves only that page, and whoever reaches it first claims the instance, so create the account before exposing WealthTrack to other devices. The account is stored as a scrypt password hash in `auth.json` next to `database.yaml`.

Sessions last 30 days. After five failed attempts, sign-in is locked for one minute, doubling with each further failure up to 16 minutes. Restarting the container clears the lock.

Change the password in **Household › Settings**. It needs the current password and signs out your other devices. If you forget it, run `wealthtrack-set-password` inside the container (`docker exec -it wealthtrack wealthtrack-set-password`). It sets a new username and password and signs out every session. API keys and connected AI apps keep their access in both cases; stop them one by one in **Household › Settings**.

### REST API

Everything the app shows and changes is under `/api/v1`, in JSON.

| Method | Meaning | Answer |
|---|---|---|
| `GET` | Read a list or one record. Unknown query parameters are refused, and flags are `true` or `false`. | `200` |
| `POST` | Add a record, or run an action such as `/copy`, `/batch` or `/preview` | `201` with a `Location` header for a new record, otherwise `200` |
| `PATCH` | Change the given fields and leave the rest | `200` with the result |
| `PUT` | Replace a whole record: a money move or the password | `200` with the result, `204` for the password |
| `DELETE` | Remove a record | `204` |

Errors are `{ "error": … }` with a sentence for people.

- `400`: the request is not valid. `issues` lists every wrong field. An unknown person, category or item named in the body belongs here too.
- `404`: the address does not exist. `405`: it does, but not with this method; `Allow` lists the methods it knows.
- `409`: the request does not fit the current data, such as a stale `revision` or a name that is taken.

Answers are never cached.

### API keys

Scripts and automations use API keys instead of the password. Create one per client in **Household › Settings**. The key is shown once; WealthTrack stores only its SHA-256 hash. Send it in the `Authorization` header:

```bash
curl -H "Authorization: Bearer wt_…" http://localhost:8080/api/v1/summary
```

Each key gets one of three kinds of access:

- **Read only** keys may make `GET` and `HEAD` requests except full exports.
- **Custom** keys can read and also change the areas, or groups, you tick. A custom key with every group ticked still cannot import, call a route the table leaves out or use a group added later.
- **Full access** keys may call every `/api/v1` route except the account routes. Only they can replace the database or the data points by import.

| Group | REST routes | MCP tools |
|---|---|---|
| Read (every key) | `GET` and `HEAD` except the routes in the last row | `get_overview`, `list_assets`, `get_balance_checklist`, `list_balances`, `get_financial_history`, `get_projection`, `get_budget_month`, `get_budget_plan`, `get_month_review`, `find_review_sources` |
| Balances | `POST /api/v1/data-points`, `POST /api/v1/data-points/batch`, `PATCH` and `DELETE /api/v1/data-points/:id` | `record_balances`, `update_balance`, `delete_balance` |
| Setup | `POST`, `PATCH` and `DELETE` on `/api/v1/persons`, `/api/v1/categories` and `/api/v1/assets`. Deleting an asset with `force`, which deletes its balances too, also needs Balances. | `create_person`, `rename_person`, `delete_person`, `create_category`, `update_category`, `delete_category`, `create_asset`, `update_asset`, `delete_asset` (with `delete_balances` only when the key also has Balances) |
| Budget | `PATCH /api/v1/budget/months/:month`, `POST` on its `/copy` and `/clear`; `POST`, `PATCH` and `DELETE` on `/api/v1/budget/pockets`; `POST`, `PUT` and `DELETE` on `/api/v1/budget/movements`. Includes the income of the month. | `update_budget_month`, `copy_budget_month`, `clear_budget_month`, `save_pocket`, `delete_pocket`, `add_money_move`, `update_money_move`, `delete_money_move` |
| Review | `PATCH /api/v1/review`, `POST /api/v1/review/statements/preview`, `POST /api/v1/review/statements/apply` | `edit_review` |
| Full access only | `GET /api/v1/export/database`, `GET /api/v1/export/household`, `POST /api/v1/import/database`, `POST /api/v1/import/datapoints`, `POST /api/v1/import/household` | None |

- Any other request that is not a `GET` or `HEAD` needs full access.
- Keys created before groups existed keep their access: read keys stay read only and read and write keys become full access.
- `auth.json` stores full access as `scope: "write"` and every other key as `scope: "read"` with a `groups` list. A version without groups reads custom keys as read only, and drops their groups when it saves the file, so after a rollback and upgrade they stay read only until you replace them.
- No key can open pages, change the password or manage keys. An unknown or revoked key gets `401`. A request outside its access gets `403` with `{ "error": …, "required": [<group>, …] }`, listing the missing groups, or `full` for full-access routes.
- **Household › Settings** shows when each key was last used, to the hour. Revoking a key takes effect immediately.

### AI apps (MCP)

AI apps connect to the [Model Context Protocol](https://modelcontextprotocol.io) endpoint at `/mcp`. The app opens a page of your WealthTrack, you sign in there and choose **Read only** or **Read and change**, and the app never sees your password. **Household › Settings › AI apps** shows the address and these commands, lists the connected apps and disconnects them.

```bash
claude mcp add --scope user --transport http wealthtrack https://wealth.example.com/mcp
claude mcp login wealthtrack
codex mcp add wealthtrack --url https://wealth.example.com/mcp
```

Which apps can connect depends on where they reach WealthTrack. That part is up to you:

| WealthTrack is reachable | Works with |
|---|---|
| At `http://localhost:8080` | Apps on the same computer |
| Over HTTPS in your home network or VPN, for example with Tailscale | Apps on your computers, such as Claude Code and Codex |
| Over HTTPS from the internet | Also Claude and ChatGPT on the web and phone: add the address as a custom connector in their settings |
| Over plain HTTP from another computer | API keys only |

- A reverse proxy must pass on the `Host` and `X-Forwarded-Proto` headers. WealthTrack builds its address from them.
- Before you open WealthTrack to the internet, choose a long, unique password. The apps need only `/mcp`, `/oauth/*` and `/.well-known/oauth-*`; your browser also needs `/login` on that address to answer them.
- A connection lasts until you or the app ends it. The app's access tokens last 8 hours and it renews them itself. `auth.json` stores only what is needed to check them; a version from before AI apps drops the connections when it saves that file.
- WealthTrack supports OAuth 2.1 with PKCE, client ID metadata documents and dynamic client registration. The endpoint speaks Streamable HTTP, stateless, for protocol versions 2024-10-07 through 2026-07-28.

An app that cannot sign in can send an [API key](#api-keys) as the bearer token. A key can also limit changes to some areas:

```bash
export WEALTHTRACK_API_KEY=wt_…
claude mcp add --transport http wealthtrack http://localhost:8080/mcp --header "Authorization: Bearer $WEALTHTRACK_API_KEY"
codex mcp add wealthtrack --url http://localhost:8080/mcp --bearer-token-env-var WEALTHTRACK_API_KEY
```

`claude mcp add` stores the expanded key in its config; Codex reads the variable at start-up.

- An app sees only the tools its access allows, listed in the table under [API keys](#api-keys): 10 when it may only read and 31 when it may also change everything. The server instructions name what it can and cannot change, so it can ask for more access instead of calling a tool it lacks.
- Some REST routes have no MCP tool: statement import (Review group), pocket history and CSV export (any key), and full export and import (full access).
- Writes go through the same validation, snapshots and audit log as WealthTrack's own pages. Audit entries name the connection or key and whether it came through MCP or the REST API.
- Revisioned tools (`copy_budget_month`, `clear_budget_month`, `edit_review`) refuse a stale revision, and so does `update_budget_month` when it gets one. The app rereads and retries.
- Each connection or key may make 120 tool calls a minute; set `MCP_TOOL_CALLS_PER_MINUTE` to change that.
- The endpoint refuses requests from web pages: any request with an `Origin` header gets `403` unless that exact origin is listed in `MCP_ALLOWED_ORIGINS`. Listed origins also get CORS headers, so a browser client such as the MCP Inspector can connect. Command-line apps send no `Origin`.

Data is persisted in `./data/` on the host (created automatically on first run).

Docker examples and `make docker-run` cap RAM at 512 MiB. The combined RAM-plus-swap
budget is 1 GiB on hosts with swap-controller support; without it only the RAM cap
is enforced. For larger workloads, override both with
`make docker-run MEMORY=1g MEMORY_SWAP=2g` or adjust the Compose values. Keep the same
limits when recreating a container during a release or rollback.

### Try the fictional household

From this checkout, use Python 3.8+ and Docker to start a separate local instance. A regular install starts with an empty inventory and no household records. The demo initializer requires a **new directory** and creates data for the current month. An optional `--month 2024-02` lets you replay a past month.

```bash
python3 scripts/create-demo.py ../wealthtrack-demo
docker build -t wealthtrack-demo:local .
docker run -d --name wealthtrack-demo \
  --memory=512m --memory-swap=1024m \
  -p 127.0.0.1:8081:8080 \
  --mount "type=bind,src=$(cd ../wealthtrack-demo/data && pwd),dst=/data" \
  wealthtrack-demo:local
```

Open [the demo on localhost](http://127.0.0.1:8081) and create an account for the demo. Use the month printed by the initializer. All names, balances, transactions and documents in this household are invented.

1. In **Budget › Plan**, open **Food** and change **Groceries** from €620 to €600. **Income left** shows €20. Open the menu of **Holiday** and choose **Add the rest**, and it is back to zero. Both amounts are marked until you press **Save**.
2. Open **Memberships** and click **Cloudstep gym** to see its page. Press **Edit**, change **Day** from 12 to 13 and save. **Calendar** shows the new date.
3. Go to the next month in **Plan**. It is not filled yet and shows in grey what comes next. Choose **Copy** with the name of the demo month. Your monthly lines are there with your changes. The quarterly broadcast fee is due and paid from **Bills**, and the new dishwasher was planned just once. €45 is left because the school trip was a move, and moves are not copied. The month after that is already filled: the gym costs €35 and Lantern Works pays €3,320.
4. In **Household › Pockets**, open **Holiday**, choose **Spent** and enter €150. The balance goes down, **Ledger** lists the move and the plan stays the same.

The generated `samples` directory contains fictional N26 and Trade Republic statements for the [statement API](docs/review-contract.md).

Use `docker stop wealthtrack-demo` to stop this instance and `docker start wealthtrack-demo` to revisit it.

### Permissions

The container runs the app as the non-root `node` user (uid 1000). On startup, the entrypoint runs briefly as root to `chown` `/data` to that user, so most bind-mount setups work out of the box.

If you edit files inside the data volume manually (e.g. via SSH as root), they may end up owned by a uid the container can't read. If startup fails with `EACCES`, fix the ownership on the host:

```bash
chown -R 1000:1000 /path/to/data
```

## Development

For work on the `v2` branch, start with the [developer handoff](docs/v2-handoff.md). It maps the API contracts to their tests and explains how to reproduce a fictional household locally.

### Prerequisites

- Node.js 26 LTS recommended (supported: Node 22.22.2+, Node 24.15+, or Node 26+)
- npm

### Install dependencies

```bash
make install
```

TypeScript stays on 6.0 while [typescript-eslint requires TypeScript below 6.1](https://typescript-eslint.io/users/dependency-versions/).
PrimeVue 4, PrimeIcons 7, and `@primeuix/themes` 2 retain their existing permissive licenses; review the PrimeUI license before upgrading their next major versions.
Tailwind 4 needs a separate CSS migration to preserve the disabled preflight, `.p-dark` selector, and important utilities used by this UI.

### Start dev servers

```bash
make dev
```

This starts the Hono API server on **:3000** and the Vite dev server on **:5173**.  
Open [http://localhost:5173](http://localhost:5173) and create the account for the dev data directory, or set it with `make set-password`.

### Start a household

WealthTrack uses the Willow interface on desktop and mobile. Choose light or dark mode from the top bar or **Household › Settings**.

1. Create your account when you first open the app. Under **Household › People**, choose **Add person** for each member. Under **Household › Categories**, add the categories for your assets, debts, costs and income. The forms only offer categories that exist.
2. Add accounts, income sources or debts under **Household**. A debt with an expected end falls to zero by that month in the projections. To keep a loan, rent or a cost together with an asset, such as a home or a car, choose the asset under **Linked to**. Click an item to see its whole history and to add a value for any month. For the income of earlier years, open the income source and choose **Add income**: one amount fills every month from the first to the last one you choose.
3. Choose a month under **Budget › Plan**. Enter your income and give every euro a purpose: a cost, a pocket, an investment or a debt payment. New income and new costs count for this month only; for a salary or the rent, choose **Every month** under **Repeats**. Changed amounts and removed items are marked until you press **Save**, and **Discard** takes them back. **Save** is available once nothing is left over or missing. Click a name to open its page with every month, or a card's title, such as **Costs**, to see that part large with a chart of all months.
4. Start the next month with **Copy** and change what is different. Every month has its own amounts, so earlier months stay as they are. A bill or income that repeats every few months or years is added when it is due. A month that is not filled yet already shows all of this in grey. To leave a cost out of one month only, for example a course in the summer break, open its menu and choose **Skip** with the name of the month. When the month is already filled, it is under **Stop or remove…**. The cost comes back in the next month. When a monthly cost gets a new price or ends later in the year, open that month, choose the cost and **Edit**: the new amount counts from there on and earlier months keep the old one. **Stop or remove…** in the same place ends it. See [planned changes](docs/budget-contract.md#planned-changes) and [copy or clear one month](docs/budget-contract.md#copy-or-clear-one-month).
5. Under **Household › Pockets**, add the pockets that costs can be paid from and see what you have set aside. Click a pocket to see its history, move money and record what you spent. Choose an investment as the destination to buy: the pocket goes down and the investment goes up. Selling is the same move back. **Household › Ledger** lists the whole month. Click a line to change it or add a note.
6. Under **Wealth**, update balances, see your net worth over time and open projections. With **3Y**, **5Y** or **All**, click a year below the chart to see its months. Click a month there to see or correct its amounts.

Press **⌘ K** or **Ctrl K** for quick entry. In **Budget › Plan** and **Wealth › Update balances**, press **⌘ S** or **Ctrl S** to save changes.

### Verify changes locally

```bash
npm --prefix server test
npm --prefix server run typecheck
npm --prefix server run lint
npm --prefix web run typecheck
npm --prefix web run lint
npm --prefix web run test:harness
npm --prefix web run test:e2e
make build
```

The browser suite creates disposable local data and starts its own production
server. It performs writes: never point it at your real data. To test an
already-running local server with disposable data, set `BASE_URL` to its loopback
origin and `E2E_ALLOW_SYNTHETIC_DATA=1`. The suite creates the account on a fresh
instance; for an existing one, set its sign-in in `E2E_USERNAME` and `E2E_PASSWORD`.
Remote targets are rejected.

`npm --prefix web run test:visual` compares every page and dialog of the fictional
household with your local baseline and writes `web/.visual/report`. It is not part of CI.
Write the baseline from a checkout of the earlier version, then run the command again
without options: `VISUAL_APP=/path/to/checkout npm --prefix web run test:visual -- --update-snapshots`.
If that version cannot read the current household, set `VISUAL_HOUSEHOLD` to its own
`docs/demo/fictional-fixture/data` in both runs.

### Build for production

```bash
make build
```

### Build Docker image locally

```bash
make docker-build
```

### Run Docker image locally

```bash
make docker-run
```

Open [http://localhost:8080](http://localhost:8080). The Make target publishes the port on all host interfaces and defaults to the sibling `family-wealth-tracker-data` directory. For a loopback-only run use the Docker Quick Start above.

## Makefile reference

| Target | Description |
|---|---|
| `make install` | Install npm dependencies (server + web) |
| `make dev` | Start server and web in watch/dev mode |
| `make set-password` | Set the sign-in for the dev data directory |
| `make build` | TypeScript-compile server + Vite-build web |
| `make docker-build` | Build Docker image tagged `wealthtrack:latest` |
| `make docker-run` | Run the Docker image on port 8080 |
| `make docker-stop` | Stop and remove the running container |
| `make clean` | Remove build artefacts |

## Data directory

All persistent data lives in `/data` inside the container (mounted as a Docker volume):

| File | Description |
|---|---|
| `database.yaml` | People, assets, categories, monthly budgets, pockets, money moves, and review ledger |
| `datapoints.csv` | Granular data point entries |
| `auth.json` | Sign-in username, password hash, session key and hashes of API keys and AI app connections (mode 600) |
| `logs/` | Audit log of mutations |
| `snapshots/` | Prior file versions retained before writes |
| `database.yaml.transaction.json` | Temporary durable journal for paired YAML/CSV updates; recovered before serving requests |

A budget from an earlier version is [converted at startup](docs/budget-contract.md#older-data). Back up the data directory before you upgrade. An earlier version does not start with converted data or with [anything added since](docs/budget-contract.md#older-data), such as repeating items or notes on lines, so going back needs that backup.

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8080` | HTTP port |
| `HOST` | All interfaces | Bind address; browser tests use `127.0.0.1` to keep disposable test data on loopback. |
| `TZ` | UTC | Time zone of the household, such as `Europe/Berlin`. The server takes the current month from it. |
| `DATA_FILE` | `/data/database.yaml` | Path to the YAML database |
| `DATA_POINTS_FILE` | `/data/datapoints.csv` | Path to the CSV data points file |
| `AUTH_FILE` | `auth.json` beside `DATA_FILE` | Path to the sign-in file |
| `LOGS_DIR` | `/data/logs` | Directory for audit logs |
| `SNAPSHOTS_ENABLED` | `true` | Keeps a copy of a data file in `snapshots/` before each write. `false` turns it off. |
| `SNAPSHOT_RETENTION` | `1000` | Number of copies to keep per file |
| `WEB_DIST` | `/app/web/dist` | Path to built web assets |
| `AUDIT_LOG_RETENTION_MONTHS` | `24` | Number of monthly audit log files to retain. `0` disables pruning. |
| `MCP_TOOL_CALLS_PER_MINUTE` | `120` | MCP tool calls each connected app or API key may make per minute |
| `MCP_ALLOWED_ORIGINS` | None | Comma-separated browser origins, such as `http://localhost:6274`, allowed to call `/mcp` and to sign in to it |

## Schema

The server [validates household data](server/src/models/validation.ts) at startup and on writes. The browser and server share [typed requests and responses](contracts/). See [how the household data fits together](docs/v2-handoff.md#how-household-data-fits-together) for the read and write paths.

### `database.yaml`

```yaml
categories:
  - id: stocks                       # URL-safe slug, immutable after create
    name: Stocks
    projected_yearly_growth: 0.08    # decimal, e.g. 0.08 = 8% / yr
    color: '#6366f1'
    type: asset                      # 'asset' | 'liability' | 'cash-inflow' | 'expense'
    include_in_current_wealth: true
    include_in_projections: true
persons:
  - id: alice
    name: Alice
assets:
  - id: vanguard-vti
    name: Vanguard VTI
    category_id: stocks
    person_id: alice
    projected_yearly_growth: null    # null = inherit from category; 0 is a valid override
    include_in_current_wealth: null
    include_in_projections: null
    closed_at: null
    expected_end: null               # debts only: YYYY-MM in which it is paid off
    notes: ''                        # optional
    created_at: 2024-01-15T10:00:00Z
```

### `datapoints.csv`

`id,asset_id,year_month,value,notes,created_at,updated_at`

- `id` is a UUID v4 (one per data point).
- `year_month` is `YYYY-MM`. The frontend builds it from local-time integer
  parts via `toMonthKey(year, month)` — never `toISOString().slice(0,7)`,
  which UTC-shifts at local midnight for users in non-UTC timezones.
- `value` is the EUR amount as a float. Liability values must be ≤ 0.

### Invariants

- All writes go through `writeFileAtomic` (temp file + POSIX `rename(2)`).
- A single global mutex (`server/src/storage/mutex.ts`) serialises all
  reads and writes — concurrent requests are safe.
- Projection growth uses `(1+r)^(1/12) - 1` (compound monthly), not `r/12`.
- Projections use balances carried forward to the current month and start next
  month. Planned balances are used exactly; intermediate months interpolate
  linearly between known balances. Compound growth resumes after the last plan.
  Future-only assets remain zero until their first planned month.
  Future entries beyond the displayed horizon still define interpolation bounds,
  so overlapping forecast months stay identical when the horizon changes.
- A debt with an `expected_end` falls in a straight line from its last known
  balance, recorded or planned, to zero in that month and stays there, in every
  growth scenario. An `expected_end` that is not after the current month and the
  last planned balance is ignored.
- `asset.projected_yearly_growth !== null` overrides the category default.
  `0` is a valid override; do not check with truthiness.

## Wealth and projection inclusion

Categories have independent `include_in_current_wealth` and
`include_in_projections` settings. Missing category settings mean `true`.
Assets inherit each setting when its override is missing or `null`; explicit
`true` or `false` overrides the category independently.

| Current wealth | Projections | Behavior |
|---|---|---|
| Yes | Yes | Count recorded balances in wealth; project from the latest balance carried to the current month. |
| Yes | No | Count balances in wealth and historical charts; exclude future projections. |
| No | Yes | Exclude wealth estimates; projection starts at the first strictly future recorded value. |
| No | No | Keep the records without contributing to wealth or projections. |

Current-wealth inclusion classifies all recorded months, so changing it also
recalculates historical wealth charts, shares and period changes. Inventory
and Wealth › Update balances remain accessible, and the category filter of
Wealth › Overview still shows an excluded category on its own. The wealth chart's
planned timeline follows current-wealth membership too.

Projection-only assets ignore every past and current-month estimate. Their
contribution stays zero until the first future point, with no interpolation
before it. No future point means no projected contribution. Later planned values
interpolate normally, then compound growth resumes. Availability metadata keeps
these gaps distinct from an explicitly recorded zero. The same rules apply to
liabilities. Income remains outside net worth and projections, and these settings
do not change income history. Existing files need no migration.

"Future" is relative to the current month. Past and current-month entries on a
projection-only asset remain estimates. Once the holding is actually received,
include it in current wealth or record the received cash as appropriate; avoid
counting both representations. Planned entries do not automatically become
current wealth, and settings are never reclassified as time passes.

## Closing an item

`asset.closed_at` is an optional `YYYY-MM` closing month; missing or `null`
means open. An item stays active through its closing month and disappears from
current wealth breakdowns, active monthly entry and projection assumptions in
the next month. Its raw records and historical series remain available.
Inclusion settings stay unchanged, so closing a paid-off liability preserves its
historical debt instead of removing it from past wealth calculations.

Assets and liabilities require an explicitly recorded zero in the exact closing
month. A carried-forward zero does not qualify. Closing never creates a balance
or deletes observations. Income can close with nonzero final-month income;
selected-period totals and source breakdowns still include that historical income.
No item may have nonzero observations after closure, including planned values.

A future closing month is allowed with a recorded planned zero for assets or
liabilities. Forecasts run through that month and stop afterward. Reopen by
clearing `closed_at` before changing/removing a required closing zero or recording
later activity. These rules apply equally to edits, imports and startup checks.

## Observation and import behavior

Balances carry forward until the next recorded observation. Income does not:
missing months contribute no recorded income. The interface distinguishes missing
observations from explicitly entered zeroes. Income averages use observed months,
including recorded zero and negative amounts, and exclude future planned months.
Monthly completion covers the assets and debts visible in the selected month:
from the month of their first balance to the closing month, within the visibility
window. An item without any balance is visible in every month. Entering an earlier
balance, for example with **Add value** on the page of the item, moves its start.
Visibility windows do not remove historical balances from net worth.

Imports must pass validation before application. Preview shows counts and
conflicts without replacing data. Conflicting duplicate observations require
explicit repair. Omitting notes when updating a value preserves existing notes;
an explicit empty string clears them. Startup refuses malformed data rather than
reinitializing it, and reports existing duplicate keys and orphan observations.

### Household backup

**Download backup** exports household settings, people, items, budget, activity and observations in one readable JSON file. Keep this file private. Sign-in credentials and API keys stay on the server. **Restore** previews additions, changes and removals before replacing the household. Under **Individual files** you can still transfer just the YAML or CSV.

For scripts, download `GET /api/v1/export/household`. To restore, send the original file as the request body to `POST /api/v1/import/household?preview=true`. Inspect the response. To apply, send the identical bytes to `POST /api/v1/import/household` with the returned `revision` in double quotes in the `If-Match` header. Missing confirmation returns 428. If the file or household changed, the server returns 412 and requires a fresh preview. The server verifies a backup of the current household before replacing the two files.

### Full installation backup

Stop the container and back up the entire mounted data directory, including
`database.yaml`, `datapoints.csv` and any transaction journal.
Restore that directory to a new location while the app is stopped and mount it
when starting the restored instance. Household YAML and CSV exports contain metadata
and observations. An interrupted paired write
is recovered from its transaction journal before requests are served; a damaged
journal or unexpected file edits stop recovery for manual inspection. Preserve
the journal and both files when diagnosing recovery failures.

## License

[MIT](LICENSE)
