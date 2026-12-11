# ShopPulse Admin: a data-driven customisation of Mazer

This is a fork of [Mazer](https://github.com/zuramai/mazer) (a free Bootstrap 5 admin template, MIT licence), turned into **ShopPulse**, an admin dashboard for an electronics store. Every number, chart and table on the three ShopPulse pages comes from a JSON dataset. They read it through one API client, which can either answer from the bundled `data.json` file or call real HTTP endpoints. A small mock server that implements those endpoints is included.

**Live demo:** https://surya0925.github.io/mazer/ (deployed by GitHub Actions on every push to `main`)

> Front-end skill assessment (Task 3). The original Mazer README is kept as [`README_MAZER.md`](README_MAZER.md).

![Dashboard, light theme](docs/screenshots/dashboard-light.png)

| Dark mode | Order detail + status update | Mobile (stacked table) |
|---|---|---|
| ![](docs/screenshots/dashboard-dark.png) | ![](docs/screenshots/order-detail.png) | ![](docs/screenshots/orders-mobile.png) |

---

## Quick start

Requirements: Node 18 or newer, and Yarn 1. The repo ships `yarn.lock`. With npm, `npm install --legacy-peer-deps` also works, because Mazer pins Vite 5 against an older plugin peer range.

```bash
git clone https://github.com/surya0925/mazer.git
cd mazer
yarn install

yarn dev            # http://localhost:5173: dashboard reads data.json
```

To run against HTTP endpoints instead of the local file:

```bash
yarn mock-api       # terminal 1: REST API on http://localhost:4000/api
yarn dev            # terminal 2
# open http://localhost:5173/?api=http://localhost:4000
```

Other scripts:

| Command | What it does |
|---|---|
| `yarn build` / `yarn preview` | Production build into `dist/`, then serve it |
| `yarn test` | Unit tests for the data layer (`node:test`, no extra dependencies) |
| `yarn generate-data` | Regenerates `data.json` from a seeded PRNG (`--seed N` for different data) |
| `PORT=5000 DELAY=800 yarn mock-api` | Mock API on another port, with a slower simulated latency |

---

## What changed

### 1. Theme and branding (UI/UX)
- **`src/assets/scss/_brand.scss` (new)** is the single source of brand tokens: deep teal primary `#0b7a6e` (5.2:1 contrast with white text), a teal-tinted ink colour for headings and the sidebar, a light page surface and a 4-colour chart palette.
- **`_variables.scss` / `themes/dark/_variables-dark.scss`** now build `$primary`, body background, sidebar link and hover colours, alert colours, link colours, the auth-page gradient and other values from those tokens, replacing Mazer's hard-coded blues (`#435ebe`, `#25396f`, `#187de4`). Changing one token re-skins the light **and** dark builds.
- New logo (inline SVG in the sidebar, so it follows dark mode), favicon, `logo.svg` for the auth and horizontal layouts, footer, and the site title in `vite.config.js`.

### 2. Layout and navigation
- **`sidebar-items.json`**: a new *ShopPulse* section (Dashboard, Orders, Inventory) sits at the top. The original demo pages are kept underneath, under *Template Reference*. The sidebar template is still driven by this JSON file, so no template logic changed.

### 3. New components (`src/assets/scss/components/_shoppulse.scss`)
KPI cards with tone-coloured icons and up/down change pills, a page header with actions, sortable table headers (Bootstrap Icons arrows plus `aria-sort`), a **stacked table** that turns each row into a labelled card below the `md` breakpoint, initials avatars, status pills, ranked lists with progress bars, product cards, and empty/error states. Colours come from Bootstrap 5.3 CSS variables (`--bs-emphasis-color`, `--bs-*-bg-subtle`, …), so every component follows Mazer's dark-mode toggle without separate dark CSS.

### 4. Pages

| Page | Data source | Features |
|---|---|---|
| **`index.html`**: Dashboard (rewritten) | `GET /summary`, `GET /sales?months=N` | 4 KPI cards · revenue-and-orders combo chart with a 3M/6M/12M toggle (re-fetches only that card) · monthly target radial gauge · revenue-by-channel donut · top-5 products · inventory alerts · recent orders · refresh button |
| **`orders.html`** (new) | `GET /orders`, `GET /orders/:id`, `PATCH /orders/:id` | Status filter pills with live counts · debounced search (ID, customer, email, city, product) · channel and page-size filters · sortable columns (mouse and keyboard) · compact pagination · **state synced to the URL** (bookmarkable; `?open=SP-10435` opens an order) · detail modal with line items and totals · **status update** with a spinner and toast · **CSV export** of every page of the current filter |
| **`inventory.html`** (new) | `GET /products` | Product cards with stock bars against the reorder level, ratings, units sold · search, category and stock filters · `?stock=low` deep link from the dashboard alerts card |

Every data-bound area shows Bootstrap `placeholder-glow` skeletons while loading, plus an error message with a **Try again** button if a request fails. Try `?api=http://localhost:9` to see it.

---

## How the data flows

```
data.json ──► core/queries.js  (pure functions: filter / sort / paginate / aggregate)
                 ▲          ▲
                 │          └── mock-server/server.mjs   (Node http, zero deps)  ◄── HTTP ──┐
                 │                                                                         │
        api.js · LocalSource  (fetch data.json once, answer in-browser)      api.js · RemoteSource
                 └──────────────────────────── api.* ──────────────────────────────────────┘
                                                 ▲
                         pages/dashboard.js · pages/orders.js · pages/inventory.js  (render with ui.js)
```

- **`src/assets/static/data/data.json`** holds the raw entities only: `meta`, `salesHistory` (12 months), `products`, `customers`, `orders` (140 orders with line items). KPIs, channel split, best sellers and stock alerts are **derived**, not stored, so they always agree with each other.
- **`js/shoppulse/core/queries.js`** contains the business logic as pure ES modules with no DOM. The browser (local mode) and the Node mock server both import this one file, so the two modes return identical results, and it can be unit-tested directly (`tests/queries.test.mjs`).
- **`js/shoppulse/api.js`** is the only module the pages talk to. It picks a source in this order: the `?api=` query string, then `window.SHOPPULSE_CONFIG.apiBaseUrl`, then local. In local mode it adds a ~300 ms artificial delay so the loading states get exercised, and it **keeps status edits in `localStorage`** (wrapped in try/catch) so they survive a reload. The Orders page has a *Reset local edits* button. Errors come back as a typed `ApiError` carrying an HTTP status.
- **`js/shoppulse/ui.js`** has the shared helpers: `Intl` number, currency, date and relative-time formatting (locale and currency come from `data.meta`, here `en-IN` / INR), an `html` tagged template that **escapes every interpolated value** (data can't inject markup), status badges, skeletons, error states, toasts, and an ApexCharts base theme. A `MutationObserver` on `data-bs-theme` rebuilds the charts when the dark-mode toggle is flipped.

**One modelling decision worth calling out:** the latest month is month-to-date (10 December). Comparing it with all of November would show a fake 60% drop. Each KPI therefore compares against **November pro-rated to the same number of days**, and the chart labels the bar "Dec 26 (MTD)".

### API contract

All endpoints are relative to `{baseUrl}/api` and return JSON. Errors look like `{ "error": "message" }` with a 4xx status.

| Method & path | Query / body | Response |
|---|---|---|
| `GET /summary` | – | `{ meta, kpis[], target, channels[], topProducts[], lowStock[], statusCounts, recentOrders[] }` |
| `GET /sales` | `months` (1–12) | `{ data: [{ month, revenue, orders, visitors, refunds }] }` |
| `GET /orders` | `search, status, channel, sort (id\|customer\|placedAt\|channel\|status\|total), dir (asc\|desc), page, pageSize ≤ 100` | `{ data[], total, page, pages, pageSize, sort, dir, revenue }`. Orders come back with `customer` and `items[].product` already joined |
| `GET /orders/:id` | – | `{ data: order }`, or 404 |
| `PATCH /orders/:id` | `{ "status": "Shipped" }` | `{ data: order }`, or 404 / 422 for an unknown status |
| `GET /products` | `search, category, stock (low\|out)` | `{ data[], categories[] }` |

To plug in a real backend, implement these routes, enable CORS, and set `window.SHOPPULSE_CONFIG = { apiBaseUrl: 'https://api.example.com' }` before the page scripts load (or pass `?api=`).

---

## Project structure (new and changed files)

```
mock-server/server.mjs                  zero-dependency REST mock (CORS, latency, validation)
scripts/generate-data.mjs               seeded generator for data.json
tests/queries.test.mjs                  node:test unit tests for the data layer
docs/screenshots/                       images used in this README
src/
├── index.html                          dashboard (rewritten)
├── orders.html                         new
├── inventory.html                      new
├── sidebar-items.json                  ShopPulse menu section
├── layouts/sidebar.html                inline brand logo
├── partials/footer.html
└── assets/
    ├── scss/_brand.scss                brand tokens (new)
    ├── scss/_variables.scss            tokens wired in
    ├── scss/themes/dark/_variables-dark.scss
    ├── scss/components/_shoppulse.scss custom components (new)
    └── static/
        ├── data/data.json              sample dataset (new)
        ├── images/logo/                logo.svg, favicon.svg
        └── js/shoppulse/
            ├── api.js                  data-source abstraction
            ├── ui.js                   formatting, escaping, UI helpers
            ├── core/queries.js         shared query logic
            └── pages/{dashboard,orders,inventory}.js
```

## Deployment
`.github/workflows/deploy-pages.yml` runs the tests, builds with Vite and publishes `dist/` to GitHub Pages on every push to `main`. One-time setup: **Settings → Pages → Source: GitHub Actions**. The build uses relative asset paths (`base: './'`), so it works under `/mazer/` with no extra configuration. GitHub Pages is static, so the live site runs in local-JSON mode. Point it at a hosted API with `?api=https://…`.

## Verification
- `yarn test`: 6 tests covering summary shape, the pro-rated KPI maths, filter/search/sort/pagination, page clamping, status validation and stock filters.
- `yarn build` finishes cleanly. The production build bundles the page modules through Vite.
- Checked in headless Chromium at 1440 px and 390 px, in light and dark mode, in local and `?api=` modes, plus the unreachable-API case. No console errors.

## Credits
Built on [Mazer](https://github.com/zuramai/mazer) by Ahmad Saugi (MIT). Libraries already in the template: Bootstrap 5.3, Bootstrap Icons, ApexCharts, Toastify. No new runtime dependencies were added.
