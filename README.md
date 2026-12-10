# Green Leaf Pacific Ecommerce

[Westpac review and Windcave readiness](docs/07-quality/westpac-windcave-readiness.md) covers the bank checklist, public checks, outstanding decisions and payment acceptance tests. The current rollout accepts quotation requests only.

Modern B2B storefront and integration foundation for Green Leaf Pacific.

## Development Workflow

Install dependencies and run the complete repository verification:

```bash
npm ci
npm run verify
```

`verify` checks the repository contract and secret policy, runs the foundation
tests, typechecks the frontend, tests account authentication and the Windcave
adapter, and creates a production build.

Runtime checks are separate because they require a running stack:

```bash
SMOKE_BASE_URL=http://localhost:8080 npm run smoke
VISUAL_BASE_URL=http://localhost:8080 npm run visual:smoke
```

Before changing behavior, read [AGENTS.md](AGENTS.md), the
[current scope](docs/00-project/current-scope.md), and the relevant process,
architecture, quality, and operations documents from the
[documentation index](docs/README.md).

Testing automation is `configured`. `npm run check:release` validates all
backup/deploy/restore/runtime probes and isolated evidence contracts.

## Local Docker

```bash
docker compose up --build -d
```

Storefront:

```text
http://localhost:8080
```

Storefront routes:

- `/catalog`
- `/catalog/:item-group-slug`
- `/products/:encoded-sku`
- `/account`

Integration API health:

```text
http://localhost:8080/health
```

Smoke test after the Docker stack is running:

```bash
npm run smoke
```

ERPNext readiness checks and fixture application:

```bash
npm run erpnext:validate:docker
npm run erpnext:apply-fixtures:docker
npm run erpnext:migrate-website
```

Useful API endpoints:

- `GET /api/catalog/summary`
- `GET /api/catalog/search?q=&category=`
- `GET /api/catalog/products?page=1&pageSize=24&q=&category=`
- `GET /api/catalog/product?sku=`
- `GET /api/catalog/related?sku=&limit=4`
- `GET /api/catalog/products/:sku`
- `GET /api/account/quotes?limit=20`
- `POST /api/account/login`
- `GET /api/account/session`
- `GET /api/account/orders/:name`
- `GET /api/account/invoices/:name`
- `GET /api/catalog/item-groups`
- `GET /api/catalog/facets`
- `GET /api/files/:filename`
- `POST /api/quote-requests`
- `GET /api/sync/status`
- `GET /api/sync/legacy-rules`
- `GET /api/admin/catalog-diagnostics`
- `GET /api/admin/recent-quotes`
- `GET /api/admin/metrics`
- `POST /api/payments/session`
- `POST /api/payments/notification`

`POST /api/quote-requests` validates SKU lines against ERPNext and creates a draft ERPNext `Quotation` when REST credentials are configured.

## Services

- `web`: production Vite build served by Nginx.
- `api`: Node integration API connected to local ERPNext for catalog, quote requests, diagnostics, and sync metadata.
- `monitor`: periodic runtime checks with structured logs and optional webhook alerts.

## Current Storefront State

- The catalog reads live ERPNext items, selling units, stock-derived availability and product images. The storefront, quote basket and draft quotation receipts show quantities and packaging. Sales issues pricing in ERP.
- Quote basket persists in `localStorage` and creates draft ERPNext `Quotation` documents through the integration user.
- ERPNext custom fields are defined under `erpnext/fixtures` and can store website quote id, source, customer email, and payload.
- ERPNext Item Group and Item fields now control storefront category visibility, stock display, image requirements, and product overrides. ERP selling conditions determine which units customers can request.
- Advanced catalog filters read ERPNext item groups and display storefront rules such as excluded showroom warehouses.
- Diagnostics show ERPNext catalog quality counters and recent website-created quotations.
- The customer account reads linked ERPNext quotations, sales orders, and sales invoices after email/password authentication.
- Account sessions use a signed `HttpOnly` cookie; customer document access is resolved from ERPNext Contact/Customer links.

## Customer Account Login

Customer login uses a separate website password, created after email verification or assigned through the protected administrator API. Existing administrator-provisioned access remains valid. Only a `scrypt` password hash is stored; registration and recovery do not change the ERP password or roles.

```text
ACCOUNT_LOGIN_ENABLED=true
ACCOUNT_SESSION_SECRET=<unique random value of at least 32 characters>
```

Assign or replace a password with `POST /api/admin/customer-access/password` using the admin API token. The request body accepts `customer`, `email`, `password`, `firstName`, and `lastName`.

Self-registration verifies email through a single-use link before the customer chooses a password. Existing staff-provisioned accounts still sign in directly. Password recovery also uses a single-use email link. Set `ACCOUNT_SELF_SERVICE_ENABLED=true`, a protected `SENDGRID_API_KEY`, and `ACCOUNT_EMAIL_FROM` only after migration003 and delivery validation. See [the user guide](docs/user-manual.md). Quote submission requires a signed-in account and creates a draft Quotation without online payment.

Seed the synthetic testing account and draft documents by passing a temporary password for one command:

```bash
ACCOUNT_TEST_PASSWORD='<temporary-password>' npm run erpnext:seed-test-account
```

## Current Discovered Sources

- Old OpenCart/PHP copy: `/Users/bc/woocommerce/greenleafpacific-local`
- ERPNext v14 local copy: `/Users/bc/woocommerce/erp-greenleafpacific-local`
- Ignored legacy attempt: `gl-wp-*`

## Next Milestones

1. Request a preliminary website review after owner approval and verify the quotation handoff before cutover.
2. Confirm Sales Invoice/outstanding-total and Payment Entry account mappings.
3. Complete customer payment and return screens, then test Windcave HPP and 3DS in UAT, including duplicate notifications. Keep live charges disabled pending sign-off.
4. Configure the external alert webhook and on-call recipient.
5. Run and record a controlled restore drill.
